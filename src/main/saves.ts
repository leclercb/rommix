import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { tmpdir } from 'node:os'
import type { SaveProgress } from '@shared/api'
import { localize } from '@shared/i18n'
import {
  changedAt,
  mayBeSentUnasked,
  AUTOSAVE_SLOT,
  DEFAULT_CHANNEL,
  ROMMIX_CHANNEL
} from '@shared/saveassets'
import { SAVE_CONVENTIONS, emulatorById } from '@config/emulators'
import type { SaveContext, SaveLocation, SavePaths } from '@config/emulators'
import type {
  EmulatorState,
  PendingSave,
  RommDevice,
  RommRom,
  RommChannel,
  RommRomFile,
  RommSave,
  RommState,
  SaveAsset,
  SaveDeleteScope,
  SavePushPreview,
  SaveSyncResult,
  SaveSyncState
} from '@shared/types'
import { partialPathOf, refusedUs, verify } from './romm/index.ts'
import { safeJoin } from './safepath.ts'
import type { RommClient } from './romm/index.ts'
import type { Store } from './store.ts'
import { i18n, t } from './i18n.ts'
import { realHome } from './xdg.ts'
import { log } from './log.ts'
import { fileSystemEnvironment } from './saveenv.ts'
import {
  keepBackup,
  localTag,
  primarySave,
  romStemOf,
  sameContent,
  sizeOf,
  stampMtime,
  stemMatches,
  syncStateOf,
  walk,
  SYNC_TOLERANCE_MS,
  timesAgree
} from './savefiles.ts'
import {
  ARCHIVE_SUFFIX,
  byChannel,
  contentHashOf,
  deviceNamer,
  folderCopyOf,
  heldByThisDevice,
  acceptsCopy,
  isFolderArchive,
  originIdOf,
  pairsOnName,
  pairsOnChannel,
  channelOf,
  inChannels,
  type ChannelledSave,
  normalChannel,
  channelToSend,
  stateNameOf
} from './savepairing.ts'
import { progressRun, type SaveRun } from './saveprogress.ts'
import { extractZip, zipDirectory, zipEntryNames, zipFolders } from './zip.ts'

/**
 * Two-way save and save-state sync between RomM and the local emulator tree.
 *
 * Where those files are is not decided here. The emulator's descriptor answers
 * that per game — see `src/config/emulators/savepaths.ts` — because the answer
 * depends on which core RetroArch loaded, which of RetroDECK's bundled
 * emulators ES-DE chose, and which Switch profile owns a title. This file's job
 * is everything that is the same whatever the answer turned out to be: what to
 * upload, what to bring down, and in which order. Which files belong to the
 * game, which end of a pair is ahead, and whose emulator's files they are, are
 * decided in `savefiles.ts`, and which copy on the server answers to which
 * file here in `savepairing.ts`.
 *
 * Four shapes of save exist and each is handled differently:
 *
 *  - `rom-stem`   files named after the ROM. Matched on the stem, uploaded
 *                 individually, which is what keeps a libretro `.srm` readable
 *                 by RomM's own web player.
 *  - `directory`  a folder keyed by title id — Eden and the other Switch
 *                 emulators. Carried as one zip, because the files inside carry
 *                 no name that ties them to a game.
 *  - `prefix`     the folders of one game among every game's, as PPSSPP keeps
 *                 them. Carried as one zip of those folders by name, in the
 *                 shared channel, which is where other clients look for it.
 *  - `shared`     a memory card or NAND every game writes to. Skipped, with a
 *                 reason the buttons can show, rather than uploading one game's
 *                 card under another game's id.
 *
 * RomM records which emulator produced each save, and both directions use the
 * same answer for what this device is — `localTag` — so a RetroArch `.srm` is
 * not pulled down into an emulator that would not understand it, and a save a
 * frontend wrote is not rejected by the frontend that wrote it.
 *
 * Conflict policy is deliberately conservative: a remote asset only overwrites
 * a local one when it is strictly newer, and the local file is copied aside
 * first — into the RomMix folder, a few deep, see `keepBackup`. Losing a save
 * file is far worse than an extra sync round-trip.
 *
 * Which end is ahead is decided here rather than at `/api/sync/negotiate`, and
 * that is a decision rather than an omission. Negotiate reconciles the saves a
 * client declares it already holds: told of none it plans nothing, whatever the
 * server is holding. So it cannot answer the question a launch actually asks —
 * what is up there for a game this device has just downloaded and has no save
 * for — and the listing it would be layered over is the same one that answers
 * it. What it rules on, it rules on the channel, the timestamps and the content
 * hash, which is what `compare` is given. It would be a round trip and a sync
 * session per launch to be told what this file already knows.
 */

const SAVE_EXTENSIONS = new Set(SAVE_CONVENTIONS.saveExtensions)
const { statePattern: STATE_PATTERN } = SAVE_CONVENTIONS

/**
 * How many save states one pull brings down.
 *
 * Battery saves are one small file per game and all of them are worth having.
 * States are neither: libretro alone keeps ten numbered slots plus an auto
 * slot, each a full machine snapshot with a screenshot attached, and a game
 * played across three devices can have thirty of them on the server. Pulling
 * the lot before a launch spends minutes moving snapshots of moments nobody
 * asked to return to.
 *
 * The newest few are what "carry on where I left off" actually means; the rest
 * stay on the server and are still listed on the game screen.
 */
const STATE_PULL_LIMIT = 5

/**
 * The channel this location's save is filed under.
 *
 * A folder goes up as RomMix's own archive, into RomMix's channel; everything
 * else is into the one the ecosystem shares. See `ROMMIX_CHANNEL`.
 */
function channelFor(location: SaveLocation | null | undefined): string {
  return location?.match === 'directory' ? ROMMIX_CHANNEL : DEFAULT_CHANNEL
}

/**
 * Is this server copy an archive to unpack, rather than a file to write?
 *
 * RomMix's own are known by `isFolderArchive`. For a `prefix` location any zip
 * is one: the location holds folders and nothing else, and the name is not
 * RomMix's to rely on — another client picks its own, and RomM stamps the time
 * into that of every copy it files into a channel.
 */
function carriesArchive(location: SaveLocation, item: RommSave | RommState): boolean {
  if (location.match === 'directory') return isFolderArchive(item)
  if (item.file_name.endsWith(ARCHIVE_SUFFIX)) return true
  return location.match === 'prefix' && item.file_name.toLowerCase().endsWith('.zip')
}

/**
 * Can this location take this server copy at all?
 *
 * A location of files takes no archive: the only folder to unpack it into is
 * the one every game writes to. A `prefix` location takes nothing but one, a
 * file among its folders standing where some game's folder belongs. A
 * `directory` location takes no zip but RomMix's: any other is one somebody set
 * aside, and neither unpacking it over the save nor leaving it inside is a pull.
 */
function fitsLocation(location: SaveLocation, item: RommSave | RommState): boolean {
  const archive = carriesArchive(location, item)
  if (location.match === 'rom-stem') return !archive
  if (location.match === 'prefix') return archive
  return archive || !item.file_name.toLowerCase().endsWith('.zip')
}

/**
 * Is this folder, directly under a `prefix` location, one of this game's?
 *
 * Matched with its case: an entry spelled otherwise is a second folder beside
 * the real one on one disk, and the real one, uncopied, on another.
 */
function ownsFolder(location: SaveLocation, name: string): boolean {
  return (location.prefixes ?? []).some((prefix) => prefix !== '' && name.startsWith(prefix))
}

/**
 * Where an asset's files are: the folder itself, or the folders under it that
 * are this game's where it is one of a `prefix` location's.
 */
function rootsOf(asset: LocalAsset): string[] {
  return asset.folders ? asset.folders.map((folder) => join(asset.path, folder)) : [asset.path]
}

/** How big an asset is, counting only the folders that are this game's. See `rootsOf`. */
async function sizeOfAsset(asset: LocalAsset): Promise<number> {
  let total = 0
  for (const root of rootsOf(asset)) total += await sizeOf(root, asset.isDirectory === true)
  return total
}

/** What one push moved, and what it could not move without a decision. */
interface PushCount {
  saves: number
  states: number
  failed: number
  /** Saves RomM kept as a branch because another device had pushed first. */
  branched: number
}

/** Everything needed to ask a descriptor where this game's saves are. */
export interface SaveTarget {
  rom: RommRom
  emulator: EmulatorState
  system: string
  /** The file handed to the emulator, not the game directory. */
  romPath: string
  /** The launch variant in force, where the emulator offers several. */
  variant?: string
}

/**
 * What a pull did, and what it had to choose from.
 *
 * `offered` is every asset the server holds for this game of that kind, before
 * any of the reasons one might be left: the wrong emulator wrote it, or the
 * copy here is already the same file. A count of what was written is otherwise
 * a zero with three possible meanings and no way to tell which.
 */
interface PullCount {
  written: number
  offered: number
  /**
   * How many were meant to arrive and did not.
   *
   * One asset failing does not stop a pull — a launch is waiting on it — but
   * without this a pull that lost every file reports the same zero as a pull
   * with nothing to do, and the screen says "nothing newer on RomM". The push
   * side already counts this way.
   */
  failed: number
}

interface LocalAsset {
  path: string
  fileName: string
  mtimeMs: number
  /** True when `path` is a directory to be archived rather than a file. */
  isDirectory?: boolean
  /**
   * For a `prefix` location, the folders under `path` that are this game's —
   * the only part of `path` that is this asset's. See `rootsOf`.
   */
  folders?: readonly string[]
}

/** One kind's files, ready to go, with what sending them needs. */
interface UploadBatch {
  kind: 'save' | 'state'
  assets: LocalAsset[]
  tag: string
  primary: string | null
  /** The channel `primary` is filed under — see `channelFor`. */
  channel: string
}

/**
 * The ROM file a save belongs to: the one handed to the emulator, else the
 * first. A channel is keyed by file rather than by game, so two files under one
 * ROM entry never share saves.
 */
function fileOf(target: SaveTarget): RommRomFile | null {
  const files = target.rom.files
  const launched = basename(target.romPath).toLowerCase()
  return files.find((file) => file.file_name.toLowerCase() === launched) ?? files[0] ?? null
}

/** Is this channel the one a save is filed under, `AUTOSAVE_SLOT` and `DEFAULT_CHANNEL` being one? */
function channelNamed(channel: RommChannel, label: string): boolean {
  return normalChannel(channel.label) === label
}

export class SaveSync {
  private readonly env = fileSystemEnvironment()

  /**
   * One sync at a time per game, whoever asked for it.
   *
   * A pull renames the server's copy over the file the emulator opens while a
   * push reads the same file to send it, so the two overlapping is how the copy
   * that was just replaced goes up as this device's newest — and from there a
   * third device pulls it. Nothing else prevents the overlap: the drain
   * `catchUp` runs on a reconnection guards only against a running emulator, and
   * the screen's own busy flag cannot see into the main process, so pressing
   * "Pull saves" as the connection returns is enough.
   *
   * Keyed on the ROM, because two games have nothing to contend over.
   */
  private readonly inFlight = new Map<number, Promise<unknown>>()

  private oneAtATime<T>(romId: number, work: () => Promise<T>): Promise<T> {
    const previous = this.inFlight.get(romId) ?? Promise.resolve()
    // `then(work, work)`: a sync that failed is finished, and must not leave the
    // next one waiting on it forever.
    const mine = previous.then(work, work)
    const settled = mine.then(
      () => undefined,
      () => undefined
    )
    this.inFlight.set(romId, settled)
    void settled.then(() => {
      // Only where nothing queued behind this one, or the map grows by a game
      // every time one is played.
      if (this.inFlight.get(romId) === settled) this.inFlight.delete(romId)
    })
    return mine
  }

  constructor(
    private readonly store: Store,
    private readonly client: RommClient,
    /** Where the saves a pull displaces are kept, one folder per game. */
    private readonly backups: string
  ) {}

  // -- where a game's saves are, and how the two ends compare --------------

  /**
   * The folder holding the copies of one game's saves.
   *
   * Keyed by the RomM id rather than the game's name, which is what identifies
   * a game everywhere else RomMix writes something down — see `OfflineCache` —
   * and is the only key two systems cannot collide on.
   */
  private backupDir(romId: number): string {
    return join(this.backups, String(romId))
  }

  /**
   * Ask the emulator's descriptor where this game's saves live.
   *
   * Returns empty locations rather than throwing when the emulator is not
   * installed or its descriptor has gone: a game whose emulator was uninstalled
   * still has assets on the server worth listing.
   */
  private locate(target: SaveTarget): SavePaths {
    const descriptor = emulatorById(target.emulator.id)
    if (!descriptor) return { saves: null, states: null }

    const romPath = target.romPath
    const context: SaveContext = {
      paths: target.emulator.paths,
      system: target.system,
      romPath,
      romDir: join(romPath, '..'),
      romStem: romStemOf(target.rom, romPath),
      home: realHome(),
      configDir: target.emulator.configDir,
      dataDir: target.emulator.dataDir,
      installDir: target.emulator.install?.location ?? null,
      variant: target.variant,
      env: this.env
    }

    try {
      const paths = descriptor.saves(context)
      // Where the descriptor decided this game's files are. Half of every save
      // sync question is "which folder did it look in", and it is a folder
      // nothing else in the log names.
      log.debug('saves', 'located', {
        romId: target.rom.id,
        emulator: target.emulator.id,
        system: target.system,
        variant: target.variant ?? null,
        saves: paths.saves?.dir ?? null,
        savesMatch: paths.saves?.match ?? null,
        states: paths.states?.dir ?? null,
        statesMatch: paths.states?.match ?? null,
        tag: paths.emulator ?? null,
        unsyncableReason: localize(paths.unsyncableReason, i18n())
      })
      return paths
    } catch (cause) {
      // A descriptor that fails to resolve a path is a bug, but not one worth
      // turning into a failed launch: the game still runs, unsynced.
      log.error('saves', 'the emulator descriptor could not say where saves live', cause, {
        romId: target.rom.id,
        emulator: target.emulator.id,
        system: target.system
      })
      return { saves: null, states: null }
    }
  }

  /** The folders under a `prefix` location that are this game's. See `ownsFolder`. */
  private ownFolders(location: SaveLocation): string[] {
    return this.env
      .dirs(location.dir)
      .filter((name) => ownsFolder(location, name))
      .sort()
  }

  /**
   * How new a folder save is: the newest file anywhere in it, a directory's own
   * mtime saying nothing about the saves inside. For a `prefix` location, in
   * this game's folders alone, or a game played yesterday makes every other
   * one read as up to date.
   */
  private newestOf(location: SaveLocation): number {
    if (location.match !== 'prefix') return this.env.newest(location.dir)
    let newest = 0
    for (const folder of this.ownFolders(location)) {
      newest = Math.max(newest, this.env.newest(join(location.dir, folder)))
    }
    return newest
  }

  private locationFor(paths: SavePaths, kind: 'save' | 'state'): SaveLocation | null {
    const location = kind === 'save' ? paths.saves : paths.states
    return location && location.match !== 'shared' ? location : null
  }

  /**
   * Where a pull or a push moves this kind, or null where it is not moved.
   *
   * Separate from `locationFor`, which the save list and deletion also use: a
   * kind switched off in Settings is still on this disk and still the user's to
   * see and remove. It is only left out of transfers — every pull and push,
   * automatic or asked for, and the preview that has to describe them.
   */
  private transferLocation(paths: SavePaths, kind: 'save' | 'state'): SaveLocation | null {
    const { syncSaves, syncStates } = this.store.settings
    if (!(kind === 'save' ? syncSaves : syncStates)) return null
    return this.locationFor(paths, kind)
  }

  /**
   * Does the emulator tag decide whether this location's assets may be pulled?
   *
   * The only place that answers it, because two answers is exactly how a screen
   * comes to promise a fetch that `pullKind` will not perform — the Saves tab
   * marks a row by asking this, and the pull leaves that row by asking it too.
   *
   * False for a battery save, which is taken whatever wrote it. True for a
   * state and for a save carried as an archive; `pullKind` says why.
   */
  private tagDecides(kind: 'save' | 'state', location: SaveLocation): boolean {
    return !(kind === 'save' && location.match === 'rom-stem')
  }

  /** The tag this device uploads under — see `localTag` in `savefiles.ts`. */
  private tagFor(paths: SavePaths, target: SaveTarget): string {
    return localTag(paths, target.emulator.id)
  }

  /**
   * The ids a save uploaded from here can carry, so a row can say it came
   * from this machine.
   *
   * Two of them. RomM's own id is what an upload names now — see
   * `RommClient.deviceId` — and the identifier RomMix chose for itself is what
   * sits on saves a server took under that name instead, which is a row that
   * would otherwise read as another device's for good.
   *
   * Read off the store rather than asked for, which is both cheaper and more
   * correct here. A row can only carry the registered id if this machine
   * uploaded it, and uploading is what put that id in the store, so nothing is
   * missed by not registering one now — while asking would put a request on a
   * path whose whole job is to list what is on the disk when the server cannot
   * be reached.
   */
  private thisDevice(): Set<string> {
    const ids = new Set([this.store.settings.deviceId])
    const registered = this.store.credentials.deviceId
    if (registered) ids.add(registered)
    return ids
  }

  /**
   * Find local save/state data belonging to a ROM.
   *
   * `since` restricts the result to data modified after a timestamp, which is
   * how we detect "what did this play session actually write".
   */
  private async findLocal(
    location: SaveLocation,
    rom: RommRom,
    romPath: string,
    kind: 'save' | 'state',
    since = 0
  ): Promise<LocalAsset[]> {
    const stem = location.stem ?? romStemOf(rom, romPath)

    // A directory save is one asset: the folder itself, named after the game so
    // the server has something readable to show. A `prefix` save is the same,
    // made of this game's folders alone, and named as other clients name it in
    // the shared channel: a plain zip of the game. See `primaryOf`.
    if (location.match === 'directory' || location.match === 'prefix') {
      const newest = this.newestOf(location)
      if (newest === 0 || newest <= since) return []
      return [
        {
          path: location.dir,
          fileName: location.match === 'prefix' ? `${stem}.zip` : `${stem}${ARCHIVE_SUFFIX}`,
          mtimeMs: newest,
          isDirectory: true,
          ...(location.match === 'prefix' ? { folders: this.ownFolders(location) } : {})
        }
      ]
    }

    const roots = [location.dir, ...(location.search ?? [])]
    const results: LocalAsset[] = []
    const seen = new Set<string>()

    for (const root of roots) {
      for (const path of await walk(root)) {
        if (seen.has(path)) continue
        const name = basename(path)
        const ext = extname(name).toLowerCase()

        const matchesKind = kind === 'state' ? STATE_PATTERN.test(name) : SAVE_EXTENSIONS.has(ext)
        if (!matchesKind) continue

        // Emulators name the save after the ROM file, sometimes with a suffix.
        //
        // A state's suffix is not an extension: `Game.state1` is the ROM's own
        // name with the channel appended, so taking an extension off afterwards
        // eats into any name that has a dot in it — `Super Mario Bros. 3
        // (USA).state1` becomes `Super Mario Bros`, which matches no game, and
        // the state is invisible to every direction of the sync. A battery save
        // does carry a real extension and keeps losing it.
        const fileStem =
          kind === 'state' ? name.replace(STATE_PATTERN, '') : name.replace(/\.[^.]+$/, '')
        if (!stemMatches(fileStem, stem, ext)) continue

        let info
        try {
          info = await stat(path)
        } catch {
          continue
        }
        if (info.mtimeMs <= since) continue

        seen.add(path)
        results.push({ path, fileName: name, mtimeMs: info.mtimeMs })
      }
    }
    return results
  }

  /**
   * How the two copies of one file compare, asking the bytes where it matters.
   *
   * `syncStateOf` weighs a local mtime against a stamp another machine wrote,
   * which is the best two ends can do about *when* — and on the machines RomMix
   * runs on it is regularly wrong. A handheld with no battery-backed clock
   * stamps a save it wrote today with a date in 1970, and every screen then
   * offers to pull the copy on the server over it.
   *
   * So where the timestamps disagree, the hashes are asked, and identical bytes
   * settle it whatever the clocks say. Only where they disagree: the answer
   * cannot change when they already agree, and the common case is worth leaving
   * free of reading every save off the disk.
   *
   * A folder save is left alone. What the server holds for one is an archive
   * built at upload time, and nothing on this disk hashes to it.
   *
   * `synced` is asked too, unless the two stamps actually agree. `syncStateOf`
   * also reaches that answer by inference — a server copy that is newer and
   * came from here is read as this file after its own upload — and on a server
   * whose clock runs ahead of the device's, every save the emulator writes in
   * the minutes after a push lands *behind* the stamp that push recorded. The
   * inference then covers a real change, the push dialog files it under
   * "already up to date", and the drain clears the unsent record. It is the one
   * branch that overrides a timestamp disagreement rather than confirming one,
   * so it is the one that has to read the bytes.
   *
   * Where the server holds no hash the inference has to stand: there is nothing
   * to overturn it with, and turning every such pair into a conflict would
   * report one on every save on a server that records no `content_hash`.
   */
  private async compare(
    local: LocalAsset | undefined,
    item: RommSave | RommState,
    fromThisDevice: boolean | null
  ): Promise<SaveSyncState> {
    const state = syncStateOf(local?.mtimeMs ?? null, item.updated_at, fromThisDevice)
    if (!local || local.isDirectory) return state

    const hash = contentHashOf(item)
    if (state === 'synced' && (hash === null || timesAgree(local.mtimeMs, item.updated_at))) {
      return state
    }
    if (hash !== null && (await sameContent(local.path, hash))) return 'synced'

    // Different bytes, so the inference does not hold. Asked again without it,
    // which leaves the clocks — and they say the copy on the server is the
    // newer one. The recoverable direction as well as the honest one: a pull
    // puts the file here aside with `keepBackup`, where a push would write over
    // a copy nothing keeps a backup of.
    return state === 'synced' ? syncStateOf(local.mtimeMs, item.updated_at, null) : state
  }

  /**
   * The file this game's shared channel belongs to — see `primarySave`.
   *
   * The one place the question is answered, because three callers ask it and a
   * channel two of them disagree about pairs a save against the wrong copy.
   *
   * A folder save is it too, but under RomMix's channel — see `channelFor`. What
   * goes up for one is a zip RomMix builds and names itself, which no other
   * client can read as a save, so the channel the ecosystem shares is not the
   * place for it. RomMix's channel still keeps the history, and the archive is
   * known there by any zip name — see `isFolderArchive` — since RomM stamps the
   * time into the name of every copy it files into one.
   *
   * A `prefix` save is the shared channel's: its archive is the game's folders by
   * name, which other clients send and read too. Out of the channel, it is a save
   * the clients that sync only the channel never see, Argosy among them.
   */
  private primaryOf(
    kind: 'save' | 'state',
    local: readonly LocalAsset[],
    target: SaveTarget
  ): string | null {
    if (kind === 'state') return null
    const folders = local.find((asset) => asset.isDirectory)
    if (folders) return folders.fileName
    return primarySave(
      local.filter((asset) => !asset.isDirectory).map((asset) => asset.fileName),
      romStemOf(target.rom, target.romPath)
    )
  }

  // -- what the launch and the game screen ask for -------------------------

  /**
   * Pull newer saves and states from RomM before the game starts.
   *
   * Reports what the server had as well as what was taken, because a pull that
   * writes nothing is three different situations — the server holds none, it
   * holds some and none could be used, it holds some and none were newer — and
   * whoever is reading the log is trying to tell them apart.
   */
  async pull(target: SaveTarget): Promise<PullCount> {
    return this.oneAtATime(target.rom.id, async () => {
      if (!this.store.settings.syncSavesDown) {
        log.debug('saves', 'automatic pull is switched off', { romId: target.rom.id })
        return { written: 0, offered: 0, failed: 0 }
      }
      const paths = this.locate(target)

      const saves = await this.pullKind(target, paths, 'save')
      const states = await this.pullKind(target, paths, 'state')
      return {
        written: saves.written + states.written,
        offered: saves.offered + states.offered,
        failed: saves.failed + states.failed
      }
    })
  }

  /**
   * Every save and state this game has, on the server and on this device, as
   * one list of file names with a sync state each.
   *
   * Both ends, because the interesting rows are the ones only one side has: a
   * save on disk that was never uploaded is invisible in a list of what RomM
   * holds, and it is exactly the row a person is looking for when they open
   * this screen after playing.
   *
   * `local` is absent for a game that is not downloaded — there is no save tree
   * to look in — and every asset is then simply not on this device.
   */
  async listAssets(romId: number, local?: SaveTarget): Promise<SaveAsset[]> {
    const remote = await this.remoteEnds(romId)
    const saves = remote?.saves ?? []
    const states = remote?.states ?? []
    const nameOf = deviceNamer(remote?.devices ?? [])

    /**
     * What this device has, by kind and name.
     *
     * `findLocal` matches on the ROM's stem, which is how a save is recognised
     * as belonging to this game at all. The name then lines it up with the
     * server's copy wherever that is all there is to go on — a state, or a save
     * from before channels — while the save holding the shared channel is paired on
     * the channel instead, the other end having named it for its own emulator.
     */
    const localAssets = new Map<string, LocalAsset>()
    /** The local save this device would send under the shared channel, if any. */
    let primary: string | null = null
    let primaryKey: string | null = null
    let tag: string | null = null
    let alsoAccepts: readonly string[] = []
    /**
     * The kinds a pull judges by the tag — see `tagDecides`.
     *
     * Both false where the game is not downloaded, there being no emulator to
     * judge against, and false again for a kind with no location at all: a row
     * nothing can be done with for a reason of its own, which
     * `unsyncableReason` is already giving.
     */
    const byTag = { save: false, state: false }
    /** Where each kind lands on this device, for what `fitsLocation` refuses. */
    const landsIn: { save?: SaveLocation; state?: SaveLocation } = {}
    const cannotLand = (kind: 'save' | 'state', item: RommSave | RommState): boolean => {
      const location = landsIn[kind]
      return location !== undefined && !fitsLocation(location, item)
    }
    if (local) {
      const paths = this.locate(local)
      tag = this.tagFor(paths, local)
      alsoAccepts = paths.alsoAccepts ?? []
      for (const kind of ['save', 'state'] as const) {
        const location = this.locationFor(paths, kind)
        if (!location) continue
        byTag[kind] = this.tagDecides(kind, location)
        landsIn[kind] = location
        const found = await this.findLocal(location, local.rom, local.romPath, kind)
        for (const file of found) {
          localAssets.set(`${kind}:${file.fileName.toLowerCase()}`, file)
        }
        const holder = this.primaryOf(kind, found, local)
        if (holder !== null) {
          primary = holder
          primaryKey = `save:${holder.toLowerCase()}`
        }
      }
    }

    const saveChannel = channelFor(landsIn.save)
    const thisDevice = this.thisDevice()

    const assets: SaveAsset[] = []
    const matched = new Set<string>()
    const rows: {
      kind: 'save' | 'state'
      item: RommSave | RommState
      channel: string | null
      localFile: LocalAsset | undefined
    }[] = []

    /**
     * The saves, paired on the channel first and on the name only after.
     *
     * Which is the order that matters: the client that wrote the copy up there
     * named it whatever its own emulator names saves, so insisting the two names
     * agree leaves a save made on a phone sitting here as a second row nothing can
     * line up with. A channel pairs them whatever they
     * are called; a name is what is left for the saves that carry no channel.
     */
    const { channels, loose } = byChannel(saves)
    const held = primaryKey === null ? undefined : localAssets.get(primaryKey)
    // A folder is paired by `folderCopyOf` alone, and that copy gets its row
    // even where the newest in the channel is another emulator's.
    const folderSave = landsIn.save?.match === 'directory'
    const folderCopy = folderSave && tag !== null ? folderCopyOf(saves, tag, alsoAccepts) : null
    const filed: [string, RommSave | RommState][] = [...channels]
    const copyChannel = folderCopy && channelOf(folderCopy)
    if (folderCopy && copyChannel && channels.get(copyChannel) !== folderCopy) {
      filed.push([copyChannel, folderCopy])
    }
    for (const [channel, item] of filed) {
      const pairs = folderSave
        ? item === folderCopy
        : held !== undefined && pairsOnChannel(held.fileName, primary, item, channel, saveChannel)
      const localFile = pairs ? held : undefined
      if (localFile && primaryKey) matched.add(primaryKey)
      rows.push({ kind: 'save', item, channel, localFile })
    }
    for (const item of loose) {
      const key = `save:${item.file_name.toLowerCase()}`
      // Skipped where the channel above already claimed it: the same file, sent
      // under its name before there was a channel to send it under.
      const named = matched.has(key) ? undefined : localAssets.get(key)
      const localFile = !folderSave ? named : item === folderCopy ? held : undefined
      if (localFile) matched.add(folderSave && primaryKey ? primaryKey : key)
      rows.push({ kind: 'save', item, channel: null, localFile })
    }

    // States pair on the name alone, RomM keeping no channel for them. Newest
    // first, so that of several copies under one name the file here pairs with
    // the one a pull would bring down — see `toPull`.
    const newestStates = [...states].sort(
      (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)
    )
    for (const item of newestStates) {
      const key = `state:${stateNameOf(item.file_name).toLowerCase()}`
      const localFile = matched.has(key) ? undefined : localAssets.get(key)
      if (localFile) matched.add(key)
      rows.push({ kind: 'state', item, channel: null, localFile })
    }

    for (const { kind, item, channel, localFile } of rows) {
      const originId = originIdOf(item)
      const fromThisDevice =
        heldByThisDevice(item, thisDevice) ?? (originId ? thisDevice.has(originId) : null)

      assets.push({
        id: item.id,
        kind,
        /**
         * The file this row is about, named as the person looking has it.
         *
         * The two ends need not agree on that, and under a channel they routinely
         * do not: RomM stamps each copy it files into one with the time it
         * arrived, so the server's name for a save pushed from here is this
         * game's name with a date inside it. Printing that against a row the
         * screen calls in sync reads as some other file. Where this device has
         * no copy there is only the server's name, and it is the honest one.
         */
        fileName: localFile?.fileName ?? item.file_name,
        channel,
        sizeBytes: item.file_size_bytes,
        emulator: item.emulator,
        forAnotherEmulator:
          (byTag[kind] && tag !== null && !acceptsCopy(tag, item, alsoAccepts)) ||
          cannotLand(kind, item),
        localPath: localFile?.path ?? null,
        localModifiedAt: localFile ? new Date(localFile.mtimeMs).toISOString() : null,
        fromThisDevice,
        originName: nameOf(originId),
        updatedAt: item.updated_at,
        sync: await this.compare(localFile, item, fromThisDevice)
      })
    }

    // Whatever is on disk and was not claimed by a row above: this game's
    // saves that RomM has never been given.
    for (const [key, file] of localAssets) {
      if (matched.has(key)) continue
      assets.push({
        id: null,
        kind: key.startsWith('save:') ? 'save' : 'state',
        fileName: file.fileName,
        // The channel it *would* go up into, for the same reason the tag below is
        // the one it would carry: this row is about a push that has not
        // happened, and blanking either would blank exactly the rows a person
        // opened this screen to send.
        channel: key === primaryKey ? saveChannel : null,
        sizeBytes: await sizeOfAsset(file),
        // The tag it *would* carry, which is what makes the row readable: the
        // emulator column would otherwise be blank on exactly the rows that
        // have not been anywhere yet.
        emulator: tag,
        // This device's own file, so there is no other emulator's claim on it.
        forAnotherEmulator: false,
        localPath: file.path,
        localModifiedAt: new Date(file.mtimeMs).toISOString(),
        fromThisDevice: null,
        originName: null,
        updatedAt: null,
        // What is known, and no more. With the server unasked, "only on this
        // device" is a claim about a end nobody looked at — see `unchecked`.
        sync: remote ? 'local-only' : 'unchecked'
      })
    }

    // Newest first, by the end that is ahead: the reason to look at this list
    // is almost always "did my last session get uploaded".
    //
    // Parsed rather than compared as text, because the two ends are stamped by
    // different clocks and need not write an instant the same way: RomM sends
    // `updated_at` in whatever offset it keeps, and this device writes `Z`, so
    // as text `14:00+02:00` sorts after the `13:00Z` that came after it. A
    // stamp that will not parse sorts last rather than anywhere.
    const at = (asset: SaveAsset): number => Date.parse(changedAt(asset) ?? '') || 0
    return assets.sort((a, b) => at(b) - at(a))
  }

  /**
   * The game's saves as the server holds them: one per channel on a server that
   * keeps channels, every upload as it came on one that does not.
   *
   * Every reader of the list goes through here, so the listing, the push
   * preview and the pull pair against the same copies — see `inChannels`.
   */
  private async remoteSaves(romId: number): Promise<ChannelledSave[]> {
    const saves = await this.client.saves(romId)
    if (!(await this.client.supportsChannels())) return saves
    const rom = await this.client.rom(romId)
    return inChannels(saves, await this.client.channels(rom.files.map((file) => file.id)))
  }

  /**
   * Both of RomM's lists for this game, and the devices that named them — or
   * null when the server could not be asked at all.
   *
   * Null rather than empty, because the two mean opposite things to the list
   * above: an empty answer is "RomM has none of this game's saves", which makes
   * every local file a push candidate, and no answer is "nobody knows", which
   * makes none of them anything yet. Conflating them is what would put a Push
   * badge on a row whose server copy might be newer than the one here.
   *
   * A refusal is still a failure. RomM turning this request down — a token
   * without `assets.read`, most likely — is the one thing wrong on the screen,
   * and drawing a list of local files with no mention of it hides it.
   */
  private async remoteEnds(
    romId: number
  ): Promise<{ saves: RommSave[]; states: RommState[]; devices: RommDevice[] } | null> {
    try {
      const [saves, states, devices] = await Promise.all([
        this.remoteSaves(romId),
        this.client.states(romId),
        // Alongside, not before: it is cached and usually free, and a row would
        // rather be a moment late than named nothing at all.
        this.client.devices()
      ])
      return { saves, states, devices }
    } catch (cause) {
      if (refusedUs(cause)) throw cause
      log.info('saves', 'the server could not be asked, listing what is on this device', {
        romId,
        reason: (cause as Error).message
      })
      return null
    }
  }

  /**
   * Pull on demand, from the button on the game screen.
   *
   * The `syncSavesDown` preference is deliberately ignored: it governs what
   * happens automatically around a launch, and someone who has just pressed
   * "Pull saves" has said what they want more plainly than a setting can. The
   * newer-wins rule and the copy `keepBackup` puts aside still apply, so this
   * can never lose a local save.
   */
  async pullNow(
    target: SaveTarget,
    onProgress?: (progress: SaveProgress) => void
  ): Promise<SaveSyncResult> {
    return this.oneAtATime(target.rom.id, async () => {
      const paths = this.locate(target)
      const run = progressRun(target.rom.id, 'pull', null, onProgress)
      const saves = await this.pullKind(target, paths, 'save', run)
      const states = await this.pullKind(target, paths, 'state', run)
      const failed = saves.failed + states.failed
      const result = {
        saves: saves.written,
        states: states.written,
        failed,
        // A pull that lost files has something to say whatever else it did, and
        // the renderer's own `failed > 0` branch is what says it.
        skippedReason: failed > 0 ? null : this.reasonFor(paths, saves.written + states.written)
      }
      // `offered` here and not in the result: what the server held explains the
      // counts above to whoever is reading the log, and says nothing to the
      // screen, which is showing both ends of the list anyway.
      log.info('saves', 'pulled on request', {
        romId: target.rom.id,
        ...result,
        offered: saves.offered + states.offered
      })
      return result
    })
  }

  /**
   * Push on demand.
   *
   * `since` is 0 rather than a launch time: an explicit push means "send what
   * is on this machine", including saves written before RomMix was installed,
   * which the post-session push deliberately excludes.
   */
  async pushNow(
    target: SaveTarget,
    onProgress?: (progress: SaveProgress) => void
  ): Promise<SaveSyncResult> {
    return this.oneAtATime(target.rom.id, async () => {
      const paths = this.locate(target)
      const pushed = await this.upload(target, paths, 0, onProgress)
      const result = {
        ...pushed,
        skippedReason: this.reasonFor(paths, pushed.saves + pushed.states)
      }
      log.info('saves', 'pushed on request', { romId: target.rom.id, ...result })
      return result
    })
  }

  /**
   * What a push would send, without sending it.
   *
   * Deliberately the same three calls the upload itself makes — `locate`, then
   * `locationFor` and `findLocal` per kind, with the same `since` — so the list
   * shown cannot describe a different push from the one that follows. What is
   * added is only what the dialog needs and the upload does not: the size of a
   * directory save, which is not stat-able in one call, and the asset already on
   * the server under each name.
   *
   * `since` is what makes this answer for both callers: 0 for the button, which
   * means everything on disk, and the launch time for the automatic push, which
   * means only what the session wrote.
   *
   * A file RomM already holds the same copy of is left out and counted in
   * `inSync` instead: sending it would upload it over itself, so it is not a
   * decision worth putting in front of anyone, and the count is what lets
   * "everything here is already up there" be told apart from "there is nothing
   * here".
   *
   * One case can still differ: a save folder that turns out to hold no files is
   * listed here and skipped by the upload, because knowing that means zipping
   * it. It costs an over-count of one on a folder the emulator created and
   * never wrote to, which is not worth a redundant archive to rule out.
   */
  async previewPush(target: SaveTarget, since = 0): Promise<SavePushPreview> {
    const paths = this.locate(target)
    const tag = this.tagFor(paths, target)
    const files: PendingSave[] = []
    let inSync = 0

    for (const kind of ['save', 'state'] as const) {
      const location = this.transferLocation(paths, kind)
      if (!location) continue

      // Unfiltered, then narrowed — see `uploadKind`, which the list here has
      // to describe exactly.
      const all = await this.findLocal(location, target.rom, target.romPath, kind)
      const local = all.filter((asset) => asset.mtimeMs > since)
      if (local.length === 0) continue
      const primary = this.primaryOf(kind, all, target)

      // Only asked for once there is something to compare it against: a game
      // with no local saves should not cost a round-trip to the server.
      //
      // Not caught. A refused listing read as an empty one puts "New on RomM"
      // against every file in the dialog, when what the push would actually do
      // is overwrite. Failing the preview is the honest answer.
      const remote =
        kind === 'save'
          ? await this.remoteSaves(target.rom.id)
          : await this.client.states(target.rom.id)
      const thisDevice = this.thisDevice()
      const nameOf = deviceNamer(await this.client.devices())

      // The same pairing the game screen shows — see `listAssets`. Two answers
      // about one pair is how the dialog comes to promise a push the row it
      // was opened from disagrees with.
      const { channels, loose } = byChannel(remote)

      const saveChannel = channelFor(location)
      for (const asset of local) {
        const shared = channels.get(saveChannel)
        const existing =
          kind === 'save' && location.match === 'directory'
            ? folderCopyOf(remote, tag, paths.alsoAccepts)
            : shared && pairsOnChannel(asset.fileName, primary, shared, saveChannel, saveChannel)
              ? shared
              : loose.find((item) =>
                  pairsOnName(
                    asset.fileName,
                    kind === 'state' ? stateNameOf(item.file_name) : item.file_name
                  )
                )
        const originId = existing ? originIdOf(existing) : null
        const fromThisDevice =
          (existing ? heldByThisDevice(existing, thisDevice) : null) ??
          (originId ? thisDevice.has(originId) : null)
        const state = existing ? await this.compare(asset, existing, fromThisDevice) : null

        if (state === 'synced') {
          inSync += 1
          continue
        }

        files.push({
          kind,
          fileName: asset.fileName,
          path: asset.path,
          sizeBytes: await sizeOfAsset(asset),
          modifiedAt: new Date(asset.mtimeMs).toISOString(),
          emulator: tag,
          channel: channelToSend(asset.fileName, primary, saveChannel),
          isDirectory: asset.isDirectory === true,
          replaces: existing
            ? {
                sizeBytes: existing.file_size_bytes,
                updatedAt: existing.updated_at,
                emulator: existing.emulator,
                fromThisDevice,
                originName: nameOf(originId),
                isNewer: state === 'remote-newer'
              }
            : null
        })
      }
    }

    // Saves before states, then newest first: the file you are about to send on
    // purpose is almost always the one written most recently.
    files.sort((a, b) =>
      a.kind === b.kind ? b.modifiedAt.localeCompare(a.modifiedAt) : a.kind === 'save' ? -1 : 1
    )

    return {
      files,
      inSync,
      // Counted with the files: an emulator whose saves cannot be synced per
      // game has none of either, so a game whose copies are all up there is not
      // one to report a sync layout problem against.
      skippedReason: this.reasonFor(paths, files.length + inSync),
      deviceName: this.store.settings.deviceName
    }
  }

  /**
   * Send what a session written out of range can be sent without asking.
   *
   * The whole point of the pass, and the reason it re-decides rather than
   * replays: what would have been safe to send a fortnight ago says nothing
   * about what is on the server now. So the preview is taken *again*, against
   * RomM as it is this minute, and every file is put to `mayBeSentUnasked` —
   * which sends only where the copy up there is this device's own, or where
   * there is none at all.
   *
   * Whatever is left is neither sent nor thrown away. It stays a question, on
   * the game's own screen, with both copies in front of whoever answers it.
   *
   * Reports what is still waiting so the caller can say so once, rather than a
   * notification per file for a game nobody has looked at yet.
   */
  async drain(
    target: SaveTarget,
    since: number,
    options: { sendUnasked: boolean }
  ): Promise<{ sent: number; conflicts: number; ready: number }> {
    return this.oneAtATime(target.rom.id, async () => {
      const preview = await this.previewPush(target, since)
      const unasked = preview.files.filter((file) => mayBeSentUnasked(file))
      const conflicts = preview.files.length - unasked.length

      // Nothing to send, or a user who has asked to be asked. Either way this
      // pass moves no bytes, and the files stay where they are with the record
      // still pointing at them.
      if (!options.sendUnasked || unasked.length === 0) {
        if (preview.files.length > 0) {
          log.info('saves', 'saves written away from the server are waiting', {
            romId: target.rom.id,
            ready: unasked.length,
            conflicts,
            asked: !options.sendUnasked
          })
        }
        return { sent: 0, conflicts, ready: unasked.length }
      }

      const result = await this.sendChosen(
        target,
        unasked.map((file) => file.path)
      )
      const sent = result.saves + result.states
      /**
       * What was meant to go, did not, and is still here.
       *
       * The server's refusals, rather than everything that did not arrive:
       * uploading passes over a save folder that turns out to be empty without
       * either sending or failing it, and counted as still waiting that game
       * would never clear — a permanent notice about a folder an emulator made
       * and never wrote to.
       */
      const ready = result.failed
      log.info('saves', 'sent what was written away from the server', {
        romId: target.rom.id,
        sent,
        ready,
        conflicts
      })
      return { sent, conflicts, ready }
    })
  }

  /**
   * Send exactly the files a person just approved, named by their paths.
   *
   * The paths are not trusted as paths. They are intersected with a fresh scan
   * of this game's save locations, so what is uploaded is always something
   * RomMix independently found for this ROM — a renderer that asked for
   * `~/.ssh/id_rsa` gets nothing, and neither does one that asks for another
   * game's save.
   *
   * The scan is unbounded in time even when the preview that produced the list
   * was not: a file the session wrote is on disk now, and re-deriving "written
   * after the launch" here would only re-litigate a question the dialog has
   * already answered.
   */
  async pushSelected(
    target: SaveTarget,
    chosen: readonly string[],
    onProgress?: (progress: SaveProgress) => void,
    keepMine = false
  ): Promise<SaveSyncResult> {
    return this.oneAtATime(target.rom.id, () =>
      this.sendChosen(target, chosen, onProgress, keepMine)
    )
  }

  /**
   * The body of a push the user has approved, without the per-game lock.
   *
   * `drain` already holds it and then asks for exactly this, so the two cannot
   * share the public entry point without waiting on themselves.
   */
  private async sendChosen(
    target: SaveTarget,
    chosen: readonly string[],
    onProgress?: (progress: SaveProgress) => void,
    keepMine = false
  ): Promise<SaveSyncResult> {
    const paths = this.locate(target)
    const wanted = new Set(chosen)
    const tag = this.tagFor(paths, target)
    /** Which of the approved paths this side actually found again. */
    const found = new Set<string>()
    const batches: UploadBatch[] = []

    for (const kind of ['save', 'state'] as const) {
      const location = this.transferLocation(paths, kind)
      if (!location) continue

      const local = await this.findLocal(location, target.rom, target.romPath, kind, 0)
      const selected = local.filter((asset) => wanted.has(asset.path))
      if (selected.length === 0) continue

      for (const asset of selected) found.add(asset.path)
      batches.push({
        kind,
        assets: selected,
        tag,
        primary: this.primaryOf(kind, local, target),
        channel: channelFor(location)
      })
    }

    const moved = await this.sendBatches(target, batches, onProgress, keepMine)

    // A file the dialog offered that the scan no longer finds is how an
    // approved save silently fails to arrive, and nothing else would say so.
    if (found.size < wanted.size) {
      log.warn('saves', 'some approved files were not found on a fresh scan', {
        romId: target.rom.id,
        approved: wanted.size,
        found: found.size,
        missing: [...wanted].filter((path) => !found.has(path))
      })
    }

    const result = { ...moved, skippedReason: this.reasonFor(paths, moved.saves + moved.states) }
    log.info('saves', 'pushed the approved files', { romId: target.rom.id, ...result })
    return result
  }

  /**
   * Why nothing was synced, when nothing was.
   *
   * Only ever shown alongside a zero count: an emulator whose battery saves are
   * a shared memory card still syncs its states, and reporting "cannot sync"
   * beside three uploaded states would be a lie about work that was done.
   */
  private reasonFor(paths: SavePaths, moved: number): string | null {
    if (moved > 0) return null
    // The descriptor names the phrase; only here is there a language to say it
    // in. See `Text` in `@shared/i18n`.
    return localize(paths.unsyncableReason, i18n())
  }

  /**
   * Delete one asset from one end of the sync.
   *
   * One end, because the two ends are two copies and the reason to remove one
   * is almost always that the other is the one worth keeping: a local file that
   * a crash left corrupt is deleted here so the next pull brings RomM's copy
   * down, and a stale server copy is deleted there so the next push replaces
   * it. Clearing both at once serves neither, and is two presses away.
   *
   * What it does not do is stay deleted on its own. Sync runs in both
   * directions around a launch, so the surviving copy comes back over the
   * deleted one — that is the point of deleting one end.
   *
   * The asset is found by re-scanning rather than by trusting what the caller
   * passed. `id` identifies a row RomM knows about; a row only this device has
   * is identified by name, and the path it turns out to have is this side's to
   * decide — the renderer names a file, never a location to delete.
   */
  async deleteAsset(
    romId: number,
    kind: 'save' | 'state',
    id: number | null,
    fileName: string,
    scope: SaveDeleteScope,
    local?: SaveTarget
  ): Promise<void> {
    const assets = await this.listAssets(romId, local)
    const asset = assets.find(
      (item) =>
        item.kind === kind &&
        (id === null ? item.id === null && item.fileName === fileName : item.id === id)
    )
    if (!asset) throw new Error(t('error.assetGone', { file: fileName }))

    log.info('saves', `deleting a ${kind}`, {
      romId,
      scope,
      id: asset.id,
      fileName: asset.fileName,
      localPath: asset.localPath
    })

    if (scope === 'local') {
      if (!asset.localPath) throw new Error(t('error.assetNotLocal', { file: fileName }))
      const roots = await this.localRootsOf(kind, asset.localPath, local)
      if (roots.length === 0) throw new Error(t('error.assetGone', { file: fileName }))
      for (const path of roots) await rm(path, { force: true, recursive: true })
      return
    }

    if (asset.id === null) throw new Error(t('error.assetNotRemote', { file: fileName }))
    if (kind === 'save') await this.deleteRemoteSave(romId, asset, asset.id)
    else await this.client.deleteStates([asset.id])
  }

  /**
   * What deleting this device's copy of an asset removes, or nothing.
   *
   * From a scan of its own, never from the row: the two can disagree — a disc
   * that stopped being readable names no folder as this game's — and the row's
   * path for a `prefix` save is the folder every game's saves are in.
   */
  private async localRootsOf(
    kind: 'save' | 'state',
    localPath: string,
    local?: SaveTarget
  ): Promise<string[]> {
    if (!local) return []
    const location = this.locationFor(this.locate(local), kind)
    if (!location) return []
    const found = await this.findLocal(location, local.rom, local.romPath, kind)
    const asset = found.find((entry) => entry.path === localPath)
    return asset ? rootsOf(asset) : []
  }

  /**
   * Take a save off the server: its channel where it is the current of one the
   * user owns, every copy it has otherwise.
   *
   * A snapshot is never deleted on its own, and the plain delete is refused for
   * one a channel holds, so what removes a channel's save is the channel — its
   * current and pinned snapshots stay archived on the server, as RomM keeps
   * them.
   */
  private async deleteRemoteSave(romId: number, asset: SaveAsset, id: number): Promise<void> {
    if (await this.client.supportsChannels()) {
      const rom = await this.client.rom(romId)
      const channels = await this.client.channels(rom.files.map((file) => file.id))
      const owned = channels.find((channel) => channel.is_own && channel.current?.save?.id === id)
      if (owned) {
        await this.client.deleteChannel(owned.id)
        return
      }
    }
    await this.client.deleteSaves(await this.channelCopies(romId, asset))
  }

  /**
   * Every copy on the server a delete has to take with it.
   *
   * A channel is a history and the row is its newest copy — see `byChannel` — so
   * removing that one alone uncovers the one behind it. The row returns with
   * older contents and the same button, and somebody clearing a save off the
   * server presses delete until the server's retention runs out. What they
   * meant was the save, which is the whole channel.
   *
   * Read again rather than carried down from the row: the row has one id
   * because that is all a row can usefully show, and the copies behind it were
   * never in it.
   */
  private async channelCopies(romId: number, asset: SaveAsset): Promise<number[]> {
    const only = asset.id === null ? [] : [asset.id]
    if (asset.channel === null) return only

    const remote = await this.client.saves(romId).catch(() => null)
    if (!remote) return only
    const ids = remote.filter((item) => channelOf(item) === asset.channel).map((item) => item.id)
    return ids.length > 0 ? ids : only
  }

  // -- bringing a save down ------------------------------------------------

  /**
   * What one pull brings down, and the channel each copy arrived under.
   *
   * States are capped rather than paired — see `STATE_PULL_LIMIT`.
   *
   * Saves come down one per channel, the newest that channel holds, and of those
   * only the one this location's saves are filed under — see `channelFor`. A channel
   * another client set aside is a save this device has no file answering to, so
   * the only place a pull could put it is on top of the save currently being
   * played — which is a decision, not a sync. It stays listed on the game
   * screen, where somebody can make it.
   */
  private toPull(
    kind: 'save' | 'state',
    usable: readonly (RommSave | RommState)[],
    shared: string,
    folder = false
  ): { item: RommSave | RommState; channel: string | null }[] {
    if (kind === 'state') {
      return [...usable]
        .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
        .slice(0, STATE_PULL_LIMIT)
        .map((item) => ({ item, channel: null }))
    }

    const { channels, loose } = byChannel(usable)
    const held = channels.get(shared)
    const wanted = loose.map((item) => ({ item, channel: null as string | null }))
    if (held) wanted.unshift({ item: held, channel: shared })
    // A folder archive RomMix built answers to this folder whichever channel it
    // was filed under; `pullKind` keeps the newest of them.
    if (folder) {
      for (const [channel, item] of channels) {
        if (channel !== shared && isFolderArchive(item)) wanted.push({ item, channel })
      }
    }
    return wanted
  }

  /**
   * Tell the server this device now has the snapshot a copy stands for.
   *
   * Called for a copy that came down and for one found already here alike: both
   * leave the device on that snapshot, and the server judges the next push
   * against what it was told. A failure is logged and left, since the bytes are
   * where they belong and the worst a missed hold costs is a push that reads as
   * made from an older save, which the server keeps as a branch.
   */
  private async hold(item: ChannelledSave | RommState): Promise<void> {
    if (!('snapshotId' in item) || item.snapshotId === undefined) return
    await this.client.holdSnapshot(item.snapshotId).catch((cause) => {
      log.warn('saves', 'could not tell the server which snapshot this device holds', {
        snapshotId: item.snapshotId,
        cause: String(cause)
      })
    })
  }

  private async pullKind(
    target: SaveTarget,
    paths: SavePaths,
    kind: 'save' | 'state',
    run?: SaveRun
  ): Promise<PullCount> {
    const location = this.transferLocation(paths, kind)
    if (!location) return { written: 0, offered: 0, failed: 0 }

    const remote =
      kind === 'save'
        ? await this.remoteSaves(target.rom.id)
        : await this.client.states(target.rom.id)
    if (remote.length === 0) return { written: 0, offered: 0, failed: 0 }

    /**
     * Whether the tag on the server decides what may come down.
     *
     * For a battery save it does not. The file is named after the ROM and holds
     * whatever format the *system* settled on — a raw memory card, a raw SRAM
     * dump — which every emulator for that system reads, so the tag says who
     * wrote it and not who can load it. RomM keeps one file per name per game
     * and records the emulator beside it rather than filing under it, so
     * refusing the only copy there is means sitting down to a game with no save
     * at all. That is the worse of the two mistakes, and the one every save RomM's
     * own browser player writes would run into. The newer-wins rule still applies
     * and `keepBackup` still keeps what was displaced, so the other mistake is
     * recoverable.
     *
     * A state is the opposite, and takes the strictest reading there is: only a
     * tag that matches. It is a snapshot of one core's memory under a name every
     * core uses — `game.state1` — so the wrong one is not ignored on load, it is
     * loaded, and the emulator crashes or corrupts the session. An untagged one
     * is refused with the rest, silence being no evidence that this core wrote
     * it.
     *
     * Only the permissive case is named below, so everything else keeps the
     * filter by default — which is what covers the shapes carried as one
     * archive. That is an emulator's own tree and unpacks over another's exactly
     * as a state loads over one, and `match: 'directory'` or `'prefix'` is what
     * says a folder is the unit of save data. A shape added later is filtered
     * until somebody decides otherwise here, which is the right way round.
     */
    const tag = this.tagFor(paths, target)
    const usable = this.tagDecides(kind, location)
      ? remote.filter((item) => acceptsCopy(tag, item, paths.alsoAccepts))
      : remote
    // What was left, and why. A pull that brings nothing down is otherwise a
    // count of zero against a screen that is still listing the file, which reads
    // as a sync that silently did nothing.
    if (usable.length < remote.length) {
      log.info('saves', `left ${kind}s that another emulator wrote`, {
        romId: target.rom.id,
        loads: tag,
        left: remote
          .filter((item) => !usable.includes(item))
          .map((item) => ({ fileName: item.file_name, emulator: item.emulator }))
      })
    }

    const fitting = usable.filter((item) => fitsLocation(location, item))
    if (fitting.length < usable.length) {
      log.info('saves', `left ${kind}s this save location cannot hold`, {
        romId: target.rom.id,
        match: location.match,
        left: usable.filter((item) => !fitting.includes(item)).map((item) => item.file_name)
      })
    }

    // A `prefix` save is the shared channel's and nothing else's: it goes up there
    // (see `primaryOf`), and so does what another client sends for it. A zip
    // under no channel is one somebody set aside, and stays listed rather than
    // unpacked over the save being played.
    const saveChannel = channelFor(location)
    const wanted = this.toPull(kind, fitting, saveChannel, location.match === 'directory').filter(
      (entry) => location.match !== 'prefix' || entry.channel === DEFAULT_CHANNEL
    )
    if (wanted.length === 0) return { written: 0, offered: remote.length, failed: 0 }

    /**
     * At most one archive, and the newest of them.
     *
     * A directory save is the whole folder under a single name, so two archives
     * are two descriptions of one place rather than two files — which is what
     * the server holds once a game has been renamed on it and the old name is
     * still carrying a copy. Unpacking both means whichever is listed second
     * takes the folder, so an older save wins on every launch; and each pass
     * calls `keepBackup`, which rotates the real save out of the copies it was
     * displaced into within three of them.
     */
    const isArchive = (item: RommSave | RommState): boolean => carriesArchive(location, item)
    const newestArchive = wanted
      .filter((entry) => isArchive(entry.item))
      .sort((a, b) => Date.parse(b.item.updated_at) - Date.parse(a.item.updated_at))[0]
    const pulling = wanted.filter((entry) => !isArchive(entry.item) || entry === newestArchive)
    if (pulling.length !== wanted.length) {
      log.info('saves', 'older archives of this folder are left alone', {
        romId: target.rom.id,
        keeping: newestArchive?.item.file_name,
        left: wanted.filter((entry) => isArchive(entry.item) && entry !== newestArchive).length
      })
    }

    const stem = location.stem ?? romStemOf(target.rom, target.romPath)
    const local = await this.findLocal(location, target.rom, target.romPath, kind)
    /** The local file the shared channel answers to — see `primaryOf`. */
    const primary = this.primaryOf(kind, local, target)
    /**
     * Paths this pass has already written, so nothing lands on them twice.
     *
     * Two copies on the server can name the same file here: the channelled one,
     * paired whatever it is called, and the copy this device pushed under that
     * name before there were channels. Left to the loop below, the older of the
     * two arrives second and overwrites the newer — the tolerance check cannot
     * stop it, being asked of the mtime read before any of this ran.
     *
     * The channel wins because `toPull` puts it first, which is the same order
     * `listAssets` pairs in: one file, claimed by the copy a later pull would
     * bring back.
     */
    const claimed = new Set<string>()
    let written = 0
    let failed = 0

    for (const { item, channel } of pulling) {
      const remoteTime = Date.parse(item.updated_at)
      const name = kind === 'state' ? stateNameOf(item.file_name) : item.file_name
      const match =
        channel === null
          ? local.find((entry) => pairsOnName(entry.fileName, name))
          : local.find((entry) =>
              pairsOnChannel(entry.fileName, primary, item, channel, saveChannel)
            )
      /**
       * Where the download lands when this device has no copy of it yet.
       *
       * For a channel-paired save that is this game's own name carrying the
       * server file's extension, and never the name the server holds it under:
       * the client that uploaded it named it whatever its emulator names saves,
       * and writing that name here drops the save *beside* the file this
       * emulator opens rather than onto it. The game then starts with the save
       * it already had and the pull looks like it did nothing.
       *
       * A save with no channel has only its name to be known by, and keeps it. A
       * state keeps it less the date RomM wrote into it — see `stateNameOf`.
       */
      /**
       * An archive lands on the folder, which is what it is unpacked over.
       *
       * Named here as well as at `restoreArchive` below, because both the claim
       * and the freshness check are asked of this path: pointed at a zip file
       * that is never written, an archive under a name this game no longer uses
       * compares against nothing and is unpacked over a newer save.
       */
      const archive = isArchive(item)
      /**
       * `safeJoin` because `file_name` is the server's, and a save uploaded
       * through RomM's own web interface can be called anything. The rest of the
       * main process already guards this input — see `bios.ts`, `downloads.ts`
       * and `library.ts` — and `restoreFile` creates the parent and renames over
       * whatever is there.
       */
      const fresh = archive
        ? location.dir
        : await safeJoin(
            location.dir,
            channel === null ? name : `${stem}${extname(item.file_name)}`
          )
      if (fresh === null) {
        log.error('saves', `refused a ${kind} name that leaves the save folder`, undefined, {
          romId: target.rom.id,
          id: item.id,
          fileName: item.file_name,
          dir: location.dir
        })
        failed += 1
        continue
      }
      const destination = match?.path ?? fresh
      // The same tolerance the badge uses, so a copy the screen calls "in sync"
      // is never one this loop downloads again. Asked of the file that is
      // there rather than of the match, since an unmatched one would otherwise
      // be fetched afresh every launch — and each fetch keeps a copy, which
      // rotates away the very save the copies are kept for.
      if (claimed.has(destination)) {
        log.info('saves', `a second ${kind} names a file already written`, {
          romId: target.rom.id,
          id: item.id,
          fileName: item.file_name,
          channel,
          destination
        })
        continue
      }
      // Claimed here rather than after the download, so that a copy left alone
      // for being already in sync still holds the file against the one behind
      // it. Whether this pull moved any bytes is a different question from
      // which copy the file belongs to.
      claimed.add(destination)

      // For an archive that is the newest thing in the folder, which is what
      // `findLocal` stamps its synthetic asset with — see `newestOf`.
      const landed = archive
        ? this.newestOf(location) || undefined
        : (match?.mtimeMs ?? (await stat(destination).catch(() => null))?.mtimeMs)
      if (landed !== undefined && landed >= remoteTime - SYNC_TOLERANCE_MS) {
        // Held only where the bytes say this file is that snapshot. A file
        // that is merely newer may be a push the server kept as a branch, and
        // holding the current over it would let the next push land on top of
        // the other device's save without anyone having chosen to.
        if (
          'snapshotId' in item &&
          match &&
          !match.isDirectory &&
          (await sameContent(match.path, contentHashOf(item)))
        ) {
          await this.hold(item)
        }
        continue
      }

      /**
       * The clocks say fetch it. The bytes get the last word.
       *
       * Which is the difference between a handheld with no battery-backed clock
       * syncing and not: it stamps what it writes with whatever it thinks the
       * date is, so every launch reads the server as ahead and pulls a copy of
       * the save already sitting there — displacing the real one into the
       * backups, a launch at a time, until the copies it was displaced into
       * have rotated away.
       *
       * Stamped rather than only skipped, so the timestamps stop disagreeing
       * about a file that was never in question and the next launch settles it
       * without reading anything off the disk.
       */
      if (match && !match.isDirectory && (await sameContent(match.path, contentHashOf(item)))) {
        log.debug('saves', `the ${kind} here is already the copy on the server`, {
          romId: target.rom.id,
          id: item.id,
          fileName: item.file_name,
          path: match.path
        })
        await stampMtime(match.path, remoteTime)
        await this.hold(item)
        continue
      }

      // Reported here rather than at the top of the loop: everything above is
      // a file the pull decided not to fetch, and a counter that moved for
      // those would report a run of ten over a server offering ten copies of
      // what is already on this disk.
      run?.moving(item.file_name)
      // The size RomM recorded stands in where the response declares none, so
      // the bar has something to divide by either way.
      const onBytes = ({ received, total }: { received: number; total: number }): void =>
        run?.moving(item.file_name, received, total || item.file_size_bytes)
      const download =
        kind === 'save'
          ? (to: string): Promise<void> => this.client.downloadSave(item.id, to, onBytes)
          : (to: string): Promise<void> => this.client.downloadState(item.id, to, onBytes)

      try {
        const backups = this.backupDir(target.rom.id)
        if (archive) {
          await this.restoreArchive(location, backups, download, remoteTime)
        } else {
          await this.restoreFile(
            destination,
            backups,
            download,
            remoteTime,
            contentHashOf(item),
            item.file_size_bytes
          )
        }
        written += 1
        await this.hold(item)
        log.info('saves', `${kind} pulled`, {
          romId: target.rom.id,
          id: item.id,
          fileName: item.file_name,
          channel,
          emulator: item.emulator,
          // The path rather than the folder: a channel-paired save is written
          // under this game's name and not the server's, so the folder alone
          // no longer says which file the emulator will open next.
          into: destination,
          overwrote: Boolean(match)
        })
      } catch (cause) {
        // A single failed asset should not block the launch — but it is the
        // user's save, and counted, so a run that lost everything cannot be
        // reported as a run with nothing to do.
        failed += 1
        log.error('saves', `could not pull a ${kind}`, cause, {
          romId: target.rom.id,
          id: item.id,
          fileName: item.file_name,
          dir: location.dir
        })
      } finally {
        run?.moved()
      }
    }
    return { written, offered: remote.length, failed }
  }

  /**
   * Write one pulled file into the location the emulator reads.
   *
   * The path is decided by the caller, which is where the file that is already
   * there is weighed — see `pullKind`. An asset that matched a file on disk
   * goes back over that file wherever it was found, including one of the
   * `search` directories, which is how a save sorted into a folder named after
   * the core is updated in place rather than duplicated; anything else lands in
   * the one folder the emulator opens.
   */
  private async restoreFile(
    destination: string,
    backups: string,
    download: (to: string) => Promise<void>,
    remoteTime: number,
    contentHash: string | null,
    expectedBytes: number
  ): Promise<void> {
    await mkdir(join(destination, '..'), { recursive: true })

    /**
     * Beside the save rather than onto it, and only renamed once it is whole.
     *
     * This is the file the emulator opens. Streaming the download straight
     * into it makes a connection that drops part-way a live save truncated to
     * however many bytes arrived — and because the rest of the function never
     * runs, its mtime is left at now, which is ahead of the server's stamp. So
     * every later pull skips it and the Saves tab offers to push the truncated
     * copy over the good one. A backup is taken, but nothing reads it back.
     *
     * The hash is the same check a ROM gets on the way in. RomM states it as
     * md5 on the asset; where it states none the length is all there is, which
     * is what `verify` was already doing for firmware.
     */
    const partial = partialPathOf(destination)
    try {
      await download(partial)
      if (contentHash) {
        await verify(
          partial,
          { algorithm: 'md5', expected: contentHash },
          { kind: 'save', fileName: basename(destination) }
        )
      } else if (expectedBytes > 0) {
        // The length, where the server states no hash — which is every state,
        // `StateSchema` carrying none, and any save on a RomM that records one
        // for nothing. Without it a body that ended early is renamed over the
        // good file once the backup has been taken, which is the single outcome
        // this function exists to prevent.
        const arrived = await sizeOf(partial, false)
        if (arrived !== expectedBytes) {
          log.error('saves', 'the copy that arrived is not the length RomM recorded', undefined, {
            fileName: basename(destination),
            arrived,
            expected: expectedBytes
          })
          throw new Error(t('error.saveEndedEarly', { name: basename(destination) }))
        }
      }
      // Never clobber a local save without keeping a copy. Asked of the path
      // rather than of the match, because a file can be sitting there without
      // this game having claimed it: the server holds names under a game that
      // `stemMatches` reads as another game's — a save uploaded by a version
      // that matched on a prefix, or by a client that names its ROMs otherwise
      // — and the download lands on that file whether or not anything matched
      // it.
      if (await stat(destination).catch(() => null)) await keepBackup(destination, backups)
      await rename(partial, destination)
      await stampMtime(destination, remoteTime)
    } finally {
      await rm(partial, { force: true }).catch(() => undefined)
    }
  }

  /**
   * Unpack a directory save over the folder the emulator reads.
   *
   * The existing folder is copied aside rather than deleted: a Switch save is a
   * handful of small files, and the archive may not contain every one of them,
   * so overwriting in place and keeping a backup is safer than replacing the
   * directory wholesale.
   *
   * A `prefix` location is every game's folder at once, so only this game's
   * folders are copied aside and only entries inside one of them are written:
   * an archive is whatever the server was handed. One with none of them is a
   * failed pull, found out before anything is copied aside — every copy taken
   * for a pull that writes nothing rotates a real one out of the backups.
   */
  private async restoreArchive(
    location: SaveLocation,
    backups: string,
    download: (to: string) => Promise<void>,
    remoteTime: number
  ): Promise<void> {
    const dir = location.dir
    const staging = join(tmpdir(), `rommix-save-${Date.now()}.zip`)
    try {
      await download(staging)
      await mkdir(dir, { recursive: true })
      /** An entry inside one of this game's folders. */
      const ours = (name: string): boolean => {
        const cut = name.indexOf('/')
        return cut > 0 && ownsFolder(location, name.slice(0, cut))
      }
      if (location.match !== 'prefix') {
        await keepBackup(dir, backups, true)
      } else {
        const names = await zipEntryNames(staging)
        if (!names.some((name) => ours(name) && !name.endsWith('/'))) {
          throw new Error(t('error.saveArchiveNotThisGame'))
        }
        for (const folder of this.ownFolders(location)) {
          await keepBackup(join(dir, folder), backups, true)
        }
      }
      const extracted = await extractZip(
        staging,
        dir,
        location.match === 'prefix' ? ours : undefined
      )
      /**
       * Only what came out of the archive.
       *
       * `findLocal` reads a directory save's age as the newest mtime anywhere
       * under it, so a file the archive did not carry keeps the whole folder
       * reading as newer — which is the truth: it holds something the server
       * does not, and the next push is what settles that. Stamping those too would
       * make the folder read as synced and the local-only file would never leave
       * this machine — a second player's profile that exists on one device alone is
       * exactly that file.
       */
      for (const file of extracted) await stampMtime(file, remoteTime)
    } finally {
      await rm(staging, { force: true })
    }
  }

  // -- sending a save up ---------------------------------------------------

  /**
   * Push saves and states written during the session back to RomM.
   * `since` is the launch timestamp, so untouched files are left alone.
   */
  async push(target: SaveTarget, since: number): Promise<PushCount> {
    return this.oneAtATime(target.rom.id, async () => {
      if (!this.store.settings.syncSavesUp) return { saves: 0, states: 0, failed: 0, branched: 0 }
      return this.upload(target, this.locate(target), since)
    })
  }

  /**
   * The upload itself, with the "should we" decisions already made.
   *
   * Both kinds are scanned before the first file goes up, so the run can be
   * counted: what is being watched is one press of one button, and a total that
   * grew when the states pass started would be a bar that went backwards. See
   * `SaveProgress.total`.
   */
  private async upload(
    target: SaveTarget,
    paths: SavePaths,
    since: number,
    onProgress?: (progress: SaveProgress) => void
  ): Promise<PushCount> {
    const batches = [
      await this.pendingUploads(target, paths, 'save', since),
      await this.pendingUploads(target, paths, 'state', since)
    ]
    return this.sendBatches(target, batches, onProgress)
  }

  /**
   * What one kind has to send, and what sending it needs to know.
   *
   * Scanned unfiltered and narrowed after, rather than asked for `since`
   * directly: which file holds the shared channel is a question about all of
   * this game's saves, and a session that touched only one of them would
   * otherwise have it answered from a set of one.
   */
  private async pendingUploads(
    target: SaveTarget,
    paths: SavePaths,
    kind: 'save' | 'state',
    since: number
  ): Promise<UploadBatch> {
    const location = this.transferLocation(paths, kind)
    if (!location) return { kind, assets: [], tag: '', primary: null, channel: DEFAULT_CHANNEL }

    const all = await this.findLocal(location, target.rom, target.romPath, kind)
    return {
      kind,
      assets: all.filter((asset) => asset.mtimeMs > since),
      tag: this.tagFor(paths, target),
      primary: this.primaryOf(kind, all, target),
      channel: channelFor(location)
    }
  }

  /** Send what the scans found, counting the whole run as one. */
  private async sendBatches(
    target: SaveTarget,
    batches: readonly UploadBatch[],
    onProgress?: (progress: SaveProgress) => void,
    keepMine = false
  ): Promise<PushCount> {
    const total = batches.reduce((count, batch) => count + batch.assets.length, 0)
    const run = progressRun(target.rom.id, 'push', total, onProgress)
    const moved: PushCount = { saves: 0, states: 0, failed: 0, branched: 0 }

    for (const batch of batches) {
      if (batch.assets.length === 0) continue
      const count = await this.uploadAssets(
        target,
        batch.kind,
        batch.assets,
        batch.tag,
        batch.primary,
        batch.channel,
        run,
        keepMine
      )
      if (batch.kind === 'save') moved.saves += count.sent
      else moved.states += count.sent
      moved.failed += count.failed
      moved.branched += count.branched
    }
    return moved
  }

  /**
   * Put a known list of local files on the server.
   *
   * Split from the finding above so that a confirmed push and an automatic one
   * upload through the same code: which files go is a decision made in two
   * different places, but what "uploading" means must not be.
   */
  private async uploadAssets(
    target: SaveTarget,
    kind: 'save' | 'state',
    assets: readonly LocalAsset[],
    tag: string,
    primary: string | null,
    sharedChannel: string,
    run?: SaveRun,
    keepMine = false
  ): Promise<{ sent: number; failed: number; branched: number }> {
    let uploaded = 0
    let failed = 0
    let branched = 0

    for (const asset of assets) {
      // A directory save is zipped first; the archive is what the server holds.
      let payload = asset.path
      let staged: string | null = null
      // Named without a byte count: the file is handed to `fetch` whole and
      // nothing is heard again until the server answers, so what can honestly
      // be said is which file is on the wire and how many are left after it.
      run?.moving(asset.fileName)
      try {
        if (asset.isDirectory) {
          staged = join(tmpdir(), `rommix-save-${target.rom.id}-${Date.now()}.zip`)
          const count = asset.folders
            ? await zipFolders(asset.path, asset.folders, staged)
            : await zipDirectory(asset.path, staged)
          if (count === 0) {
            log.info('saves', 'save folder is empty, nothing to upload', {
              romId: target.rom.id,
              dir: asset.path
            })
            continue
          }
          log.debug('saves', 'archived a save folder for upload', {
            romId: target.rom.id,
            dir: asset.path,
            files: count
          })
          payload = staged
        }

        const channel = channelToSend(asset.fileName, primary, sharedChannel)
        const sent =
          kind === 'save'
            ? await this.uploadSaveTo(target, channel, payload, asset, tag, keepMine)
            : await this.client.uploadState(target.rom.id, payload, asset.fileName, tag)
        if ('branched' in sent && sent.branched) {
          // Not the server's current, so not stamped as if it were: the file
          // stays newer here than what RomM answers to, and the copy another
          // device made first is still the one a pull would bring down.
          branched += 1
          log.warn('saves', 'another device pushed first, so this save was kept as a branch', {
            romId: target.rom.id,
            fileName: asset.fileName
          })
          continue
        }
        uploaded += 1
        await this.stampUploaded(asset, Date.parse(sent.updated_at))
      } catch (cause) {
        // Keep going; a partial sync beats aborting on the first failure. But
        // it is counted: a caller that cannot tell "sent nothing because there
        // was nothing" from "sent nothing because the server is gone" throws
        // away the record of files that are still only on this disk. The count
        // the interface shows cannot say *which* file was left behind, so this
        // line is the only place that names it.
        log.error('saves', `could not upload a ${kind}`, cause, {
          romId: target.rom.id,
          fileName: asset.fileName,
          path: asset.path,
          emulator: tag
        })
        failed += 1
      } finally {
        if (staged) await rm(staged, { force: true }).catch(() => undefined)
        run?.moved()
      }
    }
    return { sent: uploaded, failed, branched }
  }

  /**
   * Send one save, into its channel where the server keeps them.
   *
   * A save bound for a channel goes as the channel's next snapshot, and the
   * server judges it against what this device holds, so a push that races
   * another device is kept as a branch rather than written over it. `keepMine` is
   * a person's answer to that: the push names the current as the one it builds
   * on, which lands it on top, and what the other device wrote stays in the
   * channel's history. Everything else — a save that goes
   * into no channel, or any save to a server that predates them — is the plain
   * upload, which RomM files under the slot of the same name.
   */
  private async uploadSaveTo(
    target: SaveTarget,
    channel: string | null,
    payload: string,
    asset: LocalAsset,
    tag: string,
    keepMine = false
  ): Promise<{ updated_at: string; branched?: boolean }> {
    const legacy = (): Promise<{ updated_at: string }> =>
      this.client.uploadSave(
        target.rom.id,
        payload,
        asset.fileName,
        tag,
        channel === DEFAULT_CHANNEL ? AUTOSAVE_SLOT : channel
      )
    if (channel === null || !(await this.client.supportsChannels())) return legacy()

    const file = fileOf(target)
    if (!file) return legacy()
    const existing = (await this.client.channels([file.id])).find(
      (candidate) => candidate.is_own && !candidate.is_hardcore && channelNamed(candidate, channel)
    )
    const { snapshot, branched } = await this.client.pushSnapshot({
      romFileId: file.id,
      channel: { id: existing?.id ?? null, label: channel },
      ...(keepMine ? { expectedCurrentId: existing?.current_snapshot_id ?? null } : {}),
      filePath: payload,
      fileName: asset.fileName,
      shape: asset.isDirectory ? 'FOLDER' : 'SINGLE',
      emulator: tag
    })
    return { updated_at: snapshot.created_at, branched }
  }

  /**
   * Date a file that has just been sent as the copy the server now holds.
   *
   * The mirror of what a pull does, and for the same reason: `updated_at` is
   * when the upload happened, which is later than the mtime of the very file it
   * was made from. Left alone, a save reads as older than its own copy the
   * moment it is pushed, and the game screen lists it as waiting to be pulled
   * back.
   *
   * A directory is stamped file by file, since `findLocal` reads a folder
   * save's age as the newest mtime anywhere under it. An `updated_at` that does
   * not parse leaves every mtime alone: the file is still the file, and the
   * only cost is a badge that invites a pull of what is already here.
   */
  private async stampUploaded(asset: LocalAsset, remoteTime: number): Promise<void> {
    if (!Number.isFinite(remoteTime)) return
    if (!asset.isDirectory) {
      await stampMtime(asset.path, remoteTime)
      return
    }
    for (const root of rootsOf(asset)) {
      for (const file of await walk(root)) await stampMtime(file, remoteTime)
    }
  }
}

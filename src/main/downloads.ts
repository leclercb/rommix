import { EventEmitter } from 'node:events'
import { mkdir, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  archiveIsTheRom,
  bytesOf,
  chooseLaunchFile,
  gameFolderOf,
  newFilesOf
} from '@shared/gamefiles'
import { isStopped, type DownloadItem, type InstalledRom, type RommRom } from '@shared/types'
import { fits, spaceOf } from './disk.ts'
import { unpack, type InstallResult } from './install.ts'
import { i18n, t } from './i18n.ts'
import { log } from './log.ts'
import { Library } from './library.ts'
import {
  checkDeferredToUnpacking,
  CorruptDownloadError,
  fileChecksumOf,
  matchesChecksum,
  partialPathOf,
  RommClient,
  RommError,
  UnreachableError
} from './romm/index.ts'
import { safeJoin } from './safepath.ts'
import { isZip } from './zip.ts'
import type { Store } from './store.ts'

/**
 * Downloads ROMs from RomM into the library, and reconciles the library with
 * what is already on disk.
 *
 * Layout is `<a ROM root>/<es-de system>/<file>`. The system directory is not
 * cosmetic: RetroDECK infers which emulator to use by matching the
 * `roms/<system>/` path segment, so a correctly placed file needs no further
 * hints — and ES-DE scrapes the same layout.
 *
 * Which root, though, is the user's choice — see `RomStorage`. It is either the
 * ROM folder of the emulator that runs the platform, which keeps the game
 * visible to that emulator when it is started on its own, or RomMix's own
 * shared tree, which keeps it in one place no matter which emulator is in
 * charge. Both go through `plan`, and the rest of this file does not care which
 * was chosen.
 *
 * Transfers run one at a time. Parallel ROM downloads mostly just make each
 * one slower and thrash the disk on a handheld, and a serial queue keeps the
 * progress UI honest.
 */

/**
 * How often byte progress is reported to the renderer.
 *
 * Fast enough that a progress bar moves smoothly at any transfer speed, slow
 * enough that a large ROM costs a few hundred IPC messages rather than the
 * tens of thousands one per chunk would produce.
 */
const PROGRESS_INTERVAL_MS = 250

/**
 * What a transfer in progress is holding on disk.
 *
 * One file, or a directory and the names inside it — the same two shapes
 * `PendingDownload` records, kept here so the failure path can find every
 * partial without knowing which strategy fetched it.
 */
interface Holding {
  targetPath: string
  files: string[]
  ownsFolder: boolean
}

/** New files on their way to an installed game. See `DownloadManager.additionTo`. */
interface Addition {
  entry: InstalledRom
  /** Everything the game gains, including what an earlier run already landed. */
  added: RommRom['files']
  /** What is still to be fetched, and all a cancelled run may delete. */
  wanted: RommRom['files']
}

/**
 * Every path a transfer has bytes in: the finished files and the one still
 * arriving. Deleting a download means deleting all of them, and measuring one
 * means adding them up.
 */
async function pathsHeld(holding: Holding): Promise<string[]> {
  if (holding.files.length === 0) return [holding.targetPath, partialPathOf(holding.targetPath)]
  const held = await Promise.all(
    holding.files.map(async (name) => {
      // The names come from RomM, and this list is what the cancel path deletes
      // and what the resume path measures. The transfer refuses to *write* one
      // that walks out of the folder — but a name that was refused is still in
      // the record, so without this a server naming `../../.bashrc` has its size
      // counted as bytes received and the file removed when the row is cancelled.
      const path = await safeJoin(holding.targetPath, name)
      return path ? [path, partialPathOf(path)] : []
    })
  )
  return held.flat()
}

async function bytesHeld(holding: Holding): Promise<number> {
  let total = 0
  for (const path of await pathsHeld(holding)) {
    total += (await stat(path).catch(() => null))?.size ?? 0
  }
  return total
}

/**
 * Remove every trace of a transfer: the files, and the folder made to hold
 * them.
 *
 * The folder matters as much as the files. An empty directory named after a
 * game is what `adopt` reads as a multi-file game already on disk, so one left
 * behind comes back after a restart as a game RomMix believes it has —
 * installed, unplayable, and refusing to download.
 */
async function discardHeld(holding: Holding): Promise<void> {
  for (const path of await pathsHeld(holding)) {
    await rm(path, { force: true }).catch(() => undefined)
  }
  if (holding.ownsFolder) {
    await rm(holding.targetPath, { recursive: true, force: true }).catch(() => undefined)
  }
}

export class DownloadManager extends EventEmitter {
  private readonly queue: DownloadItem[] = []
  private readonly controllers = new Map<number, AbortController>()
  private running = false
  /** When the renderer was last told anything. See `throttledUpdate`. */
  private lastEmit = 0
  /** The read-back of interrupted transfers, once asked for. See `restorePending`. */
  private restored: Promise<void> | null = null
  /**
   * ROMs whose transfer is being stopped on purpose.
   *
   * Pausing and cancelling both abort the same controller, and by the time the
   * failure reaches `runOne` the two are indistinguishable — one keeps what has
   * arrived, the other throws it away, so the difference has to be recorded
   * where it is decided.
   */
  private readonly pausing = new Set<number>()
  /**
   * ROMs whose transfer is being interrupted to let another one past.
   *
   * The same abort as a pause, and a different outcome: the transfer keeps its
   * bytes and goes back into the queue rather than stopping, so it carries on
   * by itself once the one that overtook it is done. Recorded here for the same
   * reason `pausing` is — by the time `runOne` sees the exception, an abort is
   * an abort.
   */
  private readonly requeueing = new Set<number>()
  /**
   * The transfer on the wire, as a promise of its own tidying-up.
   *
   * What `cancel` waits on: the bytes are thrown away inside the transfer's
   * own failure path, and a cancel that returned before it had run would leave
   * the next press free to resume onto a partial still being removed.
   */
  private readonly transfers = new Map<number, Promise<void>>()

  constructor(
    private readonly store: Store,
    private readonly client: RommClient,
    private readonly library: Library,
    /** The game being played. See `Launcher.playing`. */
    private readonly playing: () => number | null = () => null
  ) {
    super()
  }

  get items(): DownloadItem[] {
    return this.queue.map((item) => ({ ...item }))
  }

  /** Whether this game's row is fetching new files rather than the game. */
  addingTo(romId: number): boolean {
    return this.queue.some(
      (item) =>
        item.romId === romId &&
        item.adding === true &&
        item.state !== 'done' &&
        item.state !== 'cancelled'
    )
  }

  /**
   * End an addition before its game is deleted, however far it has got.
   *
   * `cancel` refuses a row past its last byte, and that transfer is still about
   * to record the game. Waited for, so what it records is there to be deleted.
   */
  async stopAdding(romId: number): Promise<void> {
    await this.cancel(romId)
    await this.transfers.get(romId)?.catch(() => undefined)
  }

  async enqueue(rom: RommRom, adding = false): Promise<DownloadItem> {
    const existing = this.queue.find(
      (item) => item.romId === rom.id && (item.state === 'queued' || item.state === 'downloading')
    )
    if (existing) {
      log.debug('download', 'already queued', { romId: rom.id, state: existing.state })
      return { ...existing }
    }

    /**
     * A game asked for again while part of it is already on disk.
     *
     * The same button does both: there is one thing the user wants — this game,
     * downloaded — and whether that means starting or continuing is RomMix's
     * business rather than a second control to find. `runOne` decides whether
     * the bytes can actually be appended to.
     */
    const paused = this.queue.find((item) => item.romId === rom.id && isStopped(item.state))
    if (paused) {
      paused.state = 'queued'
      paused.error = null
      // Behind everything else still waiting, rather than back into the place
      // it held before it stopped. See `moveToBack`.
      this.moveToBack(paused)
      log.info('download', 'resuming', {
        romId: rom.id,
        name: paused.name,
        received: paused.receivedBytes,
        totalBytes: paused.totalBytes
      })
      this.emitUpdate()
      void this.pump(rom)
      return { ...paused }
    }

    const { path, system } = await this.library.plan(rom)

    // Asked again, because planning reads the disk and the queue can have been
    // added to while it did. Two presses of the same button arrive as two calls
    // that both found nothing the first time, and the later one would splice
    // out the row the transfer already on the wire is reporting into.
    const raced = this.queue.find(
      (item) => item.romId === rom.id && (item.state === 'queued' || item.state === 'downloading')
    )
    if (raced) return { ...raced }

    const entry = adding ? this.library.installedNow(rom.id) : undefined
    const item: DownloadItem = {
      romId: rom.id,
      name: rom.name ?? rom.fs_name,
      coverPath: rom.path_cover_small ?? rom.path_cover_large,
      system,
      platformName: rom.platform_display_name,
      state: 'queued',
      receivedBytes: 0,
      totalBytes: entry ? bytesOf(newFilesOf(rom.files, entry)) : rom.fs_size_bytes,
      error: null,
      ...(adding ? { adding: true } : {})
    }

    // Replace any finished entry for the same ROM so the list stays readable.
    const stale = this.queue.findIndex((i) => i.romId === rom.id)
    if (stale >= 0) this.queue.splice(stale, 1)

    this.queue.push(item)
    log.info('download', 'queued', {
      romId: rom.id,
      name: item.name,
      system,
      platform: rom.platform_display_name,
      totalBytes: item.totalBytes,
      targetPath: path,
      queued: this.queue.filter((i) => i.state === 'queued').length
    })
    this.emitUpdate()
    void this.pump(rom)
    return { ...item }
  }

  /**
   * Start again everything the network stopped, in the order it stopped it.
   *
   * The transfer that was on the wire comes first, because it is first in the
   * queue and because it is the one with bytes on the disk to carry on from;
   * the rest go back to waiting their turn, which is where they were. Nothing
   * else is touched: a transfer the user paused stays paused, and one that
   * failed for a reason waiting cannot fix stays failed.
   *
   * Each needs the ROM again — the queue keeps a row, not the record it was
   * built from — which is a request per stopped transfer, made at the one
   * moment there is certainly a server to make it to.
   *
   * Runs on every start as well as on every reconnection, because an outage
   * outlives a session: a handheld carried out of range, closed and opened
   * again at home has a queue that stopped for a reason which is over.
   */
  async resumeAfterOutage(): Promise<number> {
    // The queue may not have been read back yet: this runs at start-up, and
    // nothing has asked for the list at that point. Idempotent, so the screen
    // asking a moment later still gets the same rows.
    await this.restorePending()

    const stalled = this.queue.filter((item) => item.state === 'stalled')
    if (stalled.length === 0) return 0

    log.info('download', 'the server is back, picking up where the network left off', {
      count: stalled.length,
      romIds: stalled.map((item) => item.romId)
    })

    let resumed = 0
    for (const item of stalled) {
      try {
        // Awaited, so whatever queueing this game turns out to need is done
        // before it counts as resumed and before the next one is asked for.
        await this.enqueue(await this.client.rom(item.romId))
        resumed += 1
      } catch (cause) {
        // Left marked, so the next time the server answers takes it up again.
        log.warn('download', 'could not pick a transfer up again', {
          romId: item.romId,
          name: item.name,
          reason: (cause as Error).message
        })
      }
    }
    log.info('download', 'picked up what the network had stopped', {
      resumed,
      leftAlone: stalled.length - resumed
    })
    return resumed
  }

  /**
   * Stop a transfer for now, keeping what has arrived.
   *
   * The counterpart to cancelling, and what makes starting a download a
   * decision rather than a commitment: a game being fetched over a phone's
   * tethering, or one that has to give the network back to whatever else the
   * house is doing, can be stopped and finished later without losing the
   * gigabyte already transferred.
   *
   * A queued transfer pauses too. It holds no bytes, but it stays in the list
   * rather than quietly starting the moment the one ahead of it finishes.
   */
  pause(romId: number): void {
    const item = this.queue.find((entry) => entry.romId === romId)
    if (!item || (item.state !== 'downloading' && item.state !== 'queued')) return

    log.info('download', 'paused by the user', {
      romId,
      name: item.name,
      received: item.receivedBytes,
      was: item.state
    })

    // A transfer that never started has nothing in flight to stop, and no
    // `runOne` to record the pause on its behalf — including on the record it
    // left behind, which may still say the network stopped it. Left saying so,
    // the next start would take this pause for an outage and undo it.
    if (item.state === 'queued') {
      this.store.markPendingStopped(romId, 'paused')
      item.state = 'paused'
      this.emitUpdate()
      return
    }

    this.pausing.add(romId)
    this.controllers.get(romId)?.abort()
  }

  /**
   * Where a row sits in the array is the order it will be run in.
   *
   * `pump` takes the first row still queued, so the two are the same list and
   * a row that changes state has to be moved as well as marked. A resumed
   * transfer marked queued where it was paused can sit ahead of whatever is on
   * the wire, and every question asked of the queue then has two answers: what
   * runs next, and what a promoted transfer has to be put in front of.
   */
  private moveToFront(item: DownloadItem): void {
    this.queue.splice(this.queue.indexOf(item), 1)
    const front = this.queue.findIndex(
      (entry) => entry.state === 'queued' || entry.state === 'downloading'
    )
    this.queue.splice(front < 0 ? 0 : front, 0, item)
  }

  /**
   * The other end of the same list: behind everything still waiting.
   *
   * Where a resumed transfer goes. It gave up its turn when it was paused, and
   * taking it back at the expense of games queued since would be the one thing
   * the user did not ask for — `promote` is the button that says otherwise.
   */
  private moveToBack(item: DownloadItem): void {
    this.queue.splice(this.queue.indexOf(item), 1)
    let last = -1
    for (const [at, entry] of this.queue.entries()) {
      if (entry.state === 'queued' || entry.state === 'downloading') last = at
    }
    this.queue.splice(last + 1, 0, item)
  }

  /**
   * Start a waiting transfer now, and let the one it overtook carry on after.
   *
   * The queue is drained one at a time and in order, so a small game asked for
   * behind a large one waits for all of it — which, on a slow link, is the
   * difference between playing it this evening and not. The order is the
   * user's to change.
   *
   * What is running is interrupted rather than stopped: it keeps every byte,
   * goes back into the queue directly behind the one that overtook it, and
   * resumes by itself when its turn comes round again. Nothing has to be
   * pressed to bring it back. `resume` is read from the record on disk rather
   * than from the row's state, which is what makes that free.
   *
   * A paused transfer can be promoted too, and that is the whole of what the
   * button means: this game, now. Resuming it puts it at the back of the queue,
   * which is the right default and the wrong one for the game the user is
   * waiting on — offering it only to rows that happen to be queued left a list
   * of paused games with no way to say which of them mattered.
   *
   * A transfer that cannot be resumed is left alone: interrupting it would
   * throw away everything it has fetched, so the promoted game takes the next
   * turn instead of this one. See `DownloadItem.resumable`.
   */
  promote(romId: number): void {
    const item = this.queue.find(
      (entry) => entry.romId === romId && (entry.state === 'queued' || isStopped(entry.state))
    )
    if (!item) return

    const running = this.queue.find((entry) => entry.state === 'downloading')
    const next = this.queue.find((entry) => entry.state === 'queued')
    // Nothing to get past: it is already the transfer the queue reaches next,
    // and the wire is free.
    if (running === undefined && next === item) return

    const resumed = isStopped(item.state)
    item.state = 'queued'
    item.error = null
    this.moveToFront(item)

    const interrupt = running !== undefined && running.resumable !== false
    if (interrupt) {
      // Directly behind the one that overtook it, rather than behind everything
      // else waiting as well: it was on the wire, so its turn is the next one.
      this.queue.splice(this.queue.indexOf(running), 1)
      this.queue.splice(this.queue.indexOf(item) + 1, 0, running)
    }

    log.info('download', 'moved to the front of the queue', {
      romId,
      name: item.name,
      resumed,
      interrupted: interrupt ? running.romId : null
    })
    this.emitUpdate()

    if (interrupt) {
      // The abort lands in `runOne`, which reads the intent back out and puts
      // the transfer into the queue rather than into a paused row.
      this.requeueing.add(running.romId)
      this.controllers.get(running.romId)?.abort()
      return
    }
    // Nothing gave way, so nothing is going to reach this row on its own: a
    // promoted transfer that was paused has no `enqueue` behind it, and the
    // pump stops as soon as the queue empties. Harmless while one is running.
    void this.pump()
  }

  /**
   * Resolves once the bytes are gone, whichever path removes them: the same
   * button that cancels a download is one press away from starting it again,
   * and a partial file halfway through being removed is exactly what must not
   * be resumed onto.
   *
   * A transfer on the wire is aborted and then waited for — its own failure
   * path is what throws the bytes away and marks the row. A stopped one has no
   * transfer to wait on, so the removal is done here.
   */
  async cancel(romId: number): Promise<void> {
    const item = this.queue.find((i) => i.romId === romId)
    if (!item) return
    if (item.state !== 'queued' && item.state !== 'downloading' && !isStopped(item.state)) return

    // Both intents, or an abort still unwinding from a pause or a promote is
    // read by `runOne` as that rather than as this.
    this.pausing.delete(romId)
    this.requeueing.delete(romId)
    log.info('download', 'cancelled', { romId, name: item.name, was: item.state })

    // Cancelling is what says the part-downloaded file is not wanted; nothing
    // else ever deletes it. By the record rather than by the row's state: a
    // paused transfer resumed behind another is `queued` again with its bytes
    // and its record intact, and a cancel that left them would offer the game
    // again on the next start.
    if (item.state !== 'downloading') {
      const recorded = this.store.pending.find((entry) => entry.romId === romId)
      if (recorded) await discardHeld(recorded)
      this.library.forgetListings()
      this.store.removePending(romId)
    }
    // Said before the wait below rather than after it: the row answers the
    // press at once, and the transfer's own failure path says it again once
    // the bytes are gone.
    item.state = 'cancelled'
    this.emitUpdate()

    const transfer = this.transfers.get(romId)
    this.controllers.get(romId)?.abort()
    // Waited for, never answered for: what a transfer failing means is the
    // queue's to record — see `pump` — and this only has to know it is over.
    await transfer?.catch(() => undefined)
  }

  /**
   * Clear out what is over. A paused transfer is not: it is waiting to be
   * finished, and the button that clears the list is not the one that throws a
   * part-downloaded game away.
   */
  clearFinished(): void {
    for (let i = this.queue.length - 1; i >= 0; i -= 1) {
      const state = this.queue[i].state
      if (state === 'done' || state === 'error' || state === 'cancelled') this.queue.splice(i, 1)
    }
    this.emitUpdate()
  }

  private emitUpdate(): void {
    this.lastEmit = Date.now()
    this.emit('update', this.items)
  }

  /**
   * The same, but at most a few times a second.
   *
   * Only for byte progress, which arrives once per chunk of the transfer — tens
   * of thousands of times for a large ROM. Each one copies the whole queue,
   * crosses IPC and re-renders every screen reading the download list, and the
   * bar it is driving cannot show the difference between one chunk and the next
   * anyway. A state change still goes through `emitUpdate` directly, so the
   * moment a download finishes or fails is never delayed.
   */
  private throttledUpdate(): void {
    if (Date.now() - this.lastEmit < PROGRESS_INTERVAL_MS) return
    this.emitUpdate()
  }

  /**
   * Drain the queue one item at a time.
   *
   * Every failure has to be recorded against the item that caused it. The loop
   * only ever ends when nothing is left queued, so an exception escaping here
   * would strand not just the failed download but every one behind it, still
   * showing "Waiting" with nothing left to move them.
   */
  private async pump(seed?: RommRom): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (true) {
        const item = this.queue.find((i) => i.state === 'queued')
        if (!item) break
        try {
          // The seeded ROM is already loaded; anything else needs a fresh fetch
          // so we have the current file list. There is no seed at all when the
          // queue was started by `promote`, which has only an id to hand.
          const rom = seed && item.romId === seed.id ? seed : await this.client.rom(item.romId)
          // Asked again after the wait: a row cancelled while its ROM was being
          // fetched has already been answered, and starting it would put it
          // back on the wire.
          if (item.state !== 'queued') continue
          const transfer = this.runOne(item, rom)
          this.transfers.set(item.romId, transfer)
          await transfer.finally(() => this.transfers.delete(item.romId))
        } catch (cause) {
          // Reached when the ROM could not even be fetched from the server, so
          // `runOne` never got to record the failure against the item itself.
          log.error('download', 'could not start the queued download', cause, {
            romId: item.romId,
            name: item.name
          })
          item.state = 'error'
          item.error = (cause as Error).message
          this.emitUpdate()
        }
      }
    } finally {
      this.running = false
    }
  }

  /**
   * Stop before the bytes, where the drive cannot hold them.
   *
   * A transfer that runs out of room fails at whatever percentage the disk
   * filled at, leaves a partial file behind, and says so in the language of
   * whatever write failed first. The size is known from RomM before anything is
   * fetched and the room is one `statfs`, so the honest place to say no is
   * here, naming both figures.
   *
   * What is already on disk counts: a resumed transfer needs the remainder
   * rather than the whole game, and refusing one that fits is as wrong as
   * starting one that does not.
   *
   * Silent unless it is certain. A drive that will not answer, and a server
   * that gave no size — RomM derives `fs_size_bytes` and can report 0 — both
   * leave the transfer to try, which is what RomMix did before there was a
   * check at all.
   */
  /**
   * The row is reading a file back off the disk rather than fetching it.
   *
   * On a large game that is minutes under a bar that is already full, so it is
   * worth a state of its own wherever a hash is taken.
   */
  private sayChecking(item: DownloadItem | undefined): void {
    if (!item) return
    item.state = 'checking'
    this.emitUpdate()
  }

  /**
   * Whether the file already on disk is the one RomM holds.
   *
   * Asked only where the size already matches, so this is the hash and nothing
   * else. A file RomM publishes no hash for has nothing to be held against and
   * is taken as it stands — the same answer `verify` gives for the same input.
   */
  private async fileAlreadyHere(
    rom: RommRom,
    file: RommRom['files'][number],
    destination: string
  ): Promise<boolean> {
    const digest = fileChecksumOf(file)
    if (!digest) return true
    this.sayChecking(this.queue.find((entry) => entry.romId === rom.id))
    // An archive already here is judged by what is inside it, the same as on
    // the way in — otherwise a zipped game that arrived whole is refetched,
    // and refused again, on every resume.
    if (await matchesChecksum(destination, digest).catch(() => false)) return true
    log.warn('download', 'the file already here is not the one RomM holds, fetching it again', {
      romId: rom.id,
      fileName: file.file_name,
      algorithm: digest.algorithm
    })
    return false
  }

  private async checkThereIsRoom(
    item: DownloadItem,
    dir: string,
    { carried, unpacks }: { carried: number; unpacks: boolean }
  ): Promise<void> {
    /**
     * What still has to fit, which for an archive is the game twice over.
     *
     * `unpack` extracts beside the archive and only removes it once the
     * extraction has finished, so both exist at the same moment — and RomM
     * stores rather than compresses, making the contents the same size as the
     * archive around them. Budgeting the download alone is how a game that
     * passed this check fails at whatever percentage the disk filled at.
     */
    const needed = item.totalBytes - carried + (unpacks ? item.totalBytes : 0)
    const space = await spaceOf(dir)
    // A drive that would not answer is not grounds for refusing to try.
    if (!space || fits(needed, space.freeBytes)) return

    log.warn('download', 'not enough room', {
      romId: item.romId,
      name: item.name,
      needed,
      free: space.freeBytes,
      dir
    })
    throw new Error(
      t('error.noRoom', {
        needed: i18n().formatBytes(needed),
        free: i18n().formatBytes(space.freeBytes),
        path: dir
      })
    )
  }

  private async runOne(item: DownloadItem, rom: RommRom): Promise<void> {
    const controller = new AbortController()
    this.controllers.set(rom.id, controller)
    item.state = 'downloading'
    this.emitUpdate()

    // Planned inside the try: the emulator for this platform can have been
    // changed, or become unavailable, between queueing and starting, and that
    // belongs on this item as an error rather than thrown at the queue.
    let holding: Holding | null = null
    const took = log.since()

    try {
      const { dir, path, system, emulatorId, asDirectory, flat } = await this.library.plan(rom)

      /**
       * One file at a time, where the server will do it.
       *
       * A game of several files is one RomM builds an archive for on the spot,
       * and an archive built per request can neither be resumed nor is it any
       * smaller — it stores the files rather than compressing them, so it is a
       * few hundred bytes *larger* than the sum of what it holds. Fetched
       * individually they are ordinary files on the server's disk: each one
       * resumes, a break costs one file rather than the game, and nothing has
       * to be unpacked afterwards.
       *
       * The archive stays as the answer for a server too old to serve files
       * individually, and for a game that is one file to begin with.
       */
      const perFile = await this.client.fileTransfers(rom)
      const resumable = perFile.available ? perFile.resumable : await this.client.supportsRange(rom)
      item.resumable = resumable

      const adding = item.adding ? await this.additionTo(rom, asDirectory, perFile.available) : null
      // The game went from under the row, so what it needs is the whole of it.
      item.adding &&= adding !== null
      if (adding) item.totalBytes = bytesOf(adding.wanted)

      // Where the bytes go. File by file that is a directory — the game's own,
      // or the system folder for an emulator that reads its library flat — and
      // otherwise the single file, or an archive beside where it will end up.
      // New files own nothing but themselves: `discardHeld` removes a folder
      // the transfer owns, and this one holds the game.
      holding = adding
        ? {
            targetPath: gameFolderOf(adding.entry),
            files: adding.wanted.map((file) => file.file_name),
            ownsFolder: false
          }
        : perFile.available
          ? {
              targetPath: asDirectory ? path : dir,
              files: rom.files.map((file) => file.file_name),
              ownsFolder: asDirectory
            }
          : { targetPath: asDirectory ? `${path}.zip` : path, files: [], ownsFolder: false }

      log.info('download', 'started', {
        romId: rom.id,
        name: item.name,
        system,
        emulator: emulatorId,
        totalBytes: item.totalBytes,
        multiFile: rom.has_multiple_files,
        fileByFile: perFile.available,
        resumable,
        asDirectory,
        flat,
        downloadTo: holding.targetPath
      })

      await mkdir(holding.files.length > 0 ? holding.targetPath : dir, { recursive: true })

      /**
       * Whether the bytes already on disk belong to this ROM.
       *
       * The name the server gives the file, and the path it was being written
       * to. A ROM replaced since — a better dump, a different region — is a
       * different file under a different name, and appending to the old bytes
       * would produce a game that looks complete and does not run.
       *
       * Deliberately not the size. RomM derives `fs_size_bytes` rather than
       * storing it, and answers with a slightly different figure for the same
       * untouched game from one call to the next — the detail endpoint sums the
       * files, the download reports the archive built around them — so
       * comparing it threw away perfectly good partials.
       */
      const recorded = this.store.pending.find((entry) => entry.romId === rom.id)
      const resume =
        resumable &&
        recorded !== undefined &&
        recorded.fileName === rom.fs_name &&
        recorded.targetPath === holding.targetPath
      if (recorded && !resume) {
        log.info('download', 'starting this one from the beginning', {
          romId: rom.id,
          was: { fileName: recorded.fileName, targetPath: recorded.targetPath },
          now: { fileName: rom.fs_name, targetPath: holding.targetPath },
          resumable
        })
      }

      /**
       * Written before a single byte arrives, and removed when the ROM lands.
       *
       * Recording it only on the way out — when a transfer breaks or is paused
       * — leaves the two ways RomMix can stop without warning uncovered: killed
       * from a desktop, or the machine losing power. Neither runs any cleanup,
       * and both leave part-downloaded files on disk that nothing accounts for
       * and nothing will ever finish. Written here, they always have a record
       * beside them and a restart can offer to carry on.
       *
       * `totalBytes` is the server's own figure rather than the one observed on
       * the wire: it is what the check above compares against next time, and a
       * content length that disagrees with it would refuse every resume.
       */
      this.store.setPending({
        romId: rom.id,
        name: item.name,
        coverPath: item.coverPath,
        system,
        platformName: item.platformName,
        targetPath: holding.targetPath,
        files: holding.files,
        ownsFolder: holding.ownsFolder,
        ...(adding ? { adding: true } : {}),
        fileName: rom.fs_name,
        totalBytes: adding ? item.totalBytes : rom.fs_size_bytes
      })
      this.emitUpdate()

      // Asked here rather than before the transfer is planned, because what it
      // has to budget for is not known until then: bytes on disk only count
      // against the total where they are actually going to be resumed from, and
      // an archive needs room for its extracted copy as well as itself.
      await this.checkThereIsRoom(item, dir, {
        carried: resume ? item.receivedBytes : 0,
        unpacks: !adding && !perFile.available && asDirectory
      })

      const transfer = { resume, resumable, controller }
      const fetched =
        adding || perFile.available
          ? await this.fetchFileByFile(
              rom,
              item,
              {
                dir: holding.targetPath,
                system,
                asDirectory: adding ? adding.entry.isDirectory : asDirectory,
                files: adding ? adding.wanted : rom.files
              },
              transfer
            )
          : await this.fetchWhole(rom, item, { dir, path, system, asDirectory, flat }, transfer)

      // The bytes are in the game now, and nothing is left to pick up.
      this.store.removePending(rom.id)

      // What is left is the index: the tree is walked for what came out of the
      // transfer and RomM's own account of the game is written down beside it.
      // Seconds on a disc set, and the row has said "Downloading" at 100% for
      // every one of them.
      item.state = 'installing'
      this.emitUpdate()

      // The library records it and announces it: the index and the folder
      // readings are its, and so is the event every screen listens on.
      const installed = adding
        ? await this.library.withFiles(
            adding.entry,
            adding.added.map((file) => file.file_name)
          )
        : await this.library.entryFor(rom, system, emulatorId, fetched)
      this.library.record(installed)

      /**
       * What RomM says about the game, written down beside it.
       *
       * After the game is announced as installed rather than before, because
       * this is a cache and the news is not: a screen waiting on a Play button
       * should not also be waiting on a screenshot. A failure is logged and
       * nothing more — the game is downloaded either way, and the one thing
       * lost is what it looks like away from the network, which
       * `rememberInstalledGames` fills in on the next connected start. See
       * `OfflineCache`.
       */
      await this.library.remember(rom, system).catch((cause: Error) =>
        log.warn('download', 'could not write down what RomM says about the game', {
          romId: rom.id,
          reason: cause.message
        })
      )

      item.state = 'done'
      item.receivedBytes = item.totalBytes
      log.info('download', 'installed', {
        romId: rom.id,
        name: item.name,
        path: installed.path,
        launchPath: installed.launchPath,
        sizeBytes: installed.sizeBytes,
        isDirectory: installed.isDirectory,
        ms: took()
      })
      this.emitUpdate()
    } catch (cause) {
      const asked = this.pausing.delete(rom.id)
      const overtaken = this.requeueing.delete(rom.id)
      const cancelled = controller.signal.aborted && !asked && !overtaken
      const detail = {
        romId: rom.id,
        name: item.name,
        target: holding?.targetPath ?? null,
        ms: took()
      }

      // What is on disk decides between the two outcomes that are not a
      // cancellation. Bytes that arrived are worth keeping and worth offering
      // to finish; a transfer that never delivered anything has nothing to
      // resume and is simply an error. Nothing can be done with the bytes of a
      // transfer that cannot be resumed either, so those go with it rather than
      // sitting on the disk behind a button that would fetch it all again.
      const disposable = cancelled || (item.resumable === false && !overtaken)
      const carried = holding ? await this.keepPartial(rom.id, holding, disposable) : 0

      // Nothing is arriving any more, so the row stops naming a file. Left set,
      // a paused game goes on claiming a track is on the wire — and comes back
      // after a restart saying it too, since the row is rebuilt from a record
      // that never knew about it.
      item.currentFile = undefined
      /**
       * Stopped by the network, which is not the same as stopped by anybody.
       *
       * Told apart by the error the transfer threw, since that is the only
       * thing that knows: `UnreachableError` is raised where a request cannot
       * be sent and where a transfer has broken off once too often, and nothing
       * else raises it. See `resumeAfterOutage` for what the difference buys.
       */
      const outage = cause instanceof UnreachableError && !cancelled && !asked && !overtaken
      item.state = cancelled
        ? 'cancelled'
        : // Back into the queue rather than into a stopped row: it was not
          // stopped, it was overtaken, and it goes on when its turn returns.
          overtaken
          ? 'queued'
          : outage
            ? 'stalled'
            : asked || carried > 0
              ? 'paused'
              : 'error'
      // A stop the user asked for has nothing to explain, and neither has a
      // connection that broke with bytes worth keeping: that row is waiting to
      // be finished rather than failing.
      //
      // A file refused for its hash is the exception. It pauses like the
      // others, because a multi-file game keeps every file that did arrive, but
      // nothing about the row would otherwise say that a copy was thrown away —
      // and the one thing that must not happen quietly is bytes being refused.
      const corrupt = cause instanceof CorruptDownloadError
      item.error =
        cancelled || asked || overtaken || outage || (carried > 0 && !corrupt)
          ? null
          : (cause as Error).message
      item.receivedBytes = carried > 0 ? carried : item.receivedBytes
      // On the record as well, so how this stopped outlives the run it stopped
      // in. See `PendingDownload.stoppedAs`.
      if (item.state === 'paused' || item.state === 'stalled') {
        this.store.markPendingStopped(rom.id, item.state)
      }

      if (overtaken)
        log.info('download', 'let another transfer past', { ...detail, received: carried })
      else if (cancelled) log.info('download', 'abandoned after cancellation', detail)
      else if (asked) log.info('download', 'stopped on request', { ...detail, received: carried })
      // Its own line: nobody paused this, and it is going to start again by
      // itself — neither of which "paused part-way" says. See `stalled`.
      else if (item.state === 'stalled')
        log.warn('download', 'stopped: the server stopped answering', {
          ...detail,
          received: carried
        })
      else if (carried > 0)
        log.warn('download', 'paused part-way', { ...detail, received: carried })
      else log.error('download', 'failed', cause, detail)

      this.emitUpdate()
    } finally {
      this.controllers.delete(rom.id)
      /**
       * The intents go whether or not the transfer noticed them.
       *
       * Both are read in the catch above, which only runs if the abort actually
       * landed. A transfer that finished in the moment between the abort being
       * asked for and the socket noticing takes the success path instead and
       * leaves its id behind — and the next failure of that game, whatever the
       * reason, is then read as a pause or an overtake: reported as neither,
       * and quietly retried once.
       */
      this.pausing.delete(rom.id)
      this.requeueing.delete(rom.id)
    }
  }

  /**
   * What fetching an installed game's new files comes to, or null when the game
   * is no longer installed.
   *
   * Only what the disk does not hold is fetched, so nothing already there is
   * overwritten or hashed — and nothing that was here first is listed in the
   * record a cancel deletes by, whatever its size. A file this same addition
   * landed before it stopped stays wanted, for that reason the other way round:
   * it is the transfer's to take back.
   *
   * The game moves last, once nothing can refuse the addition any more, and
   * not while it is being played from.
   */
  private async additionTo(
    rom: RommRom,
    asDirectory: boolean,
    perFile: boolean
  ): Promise<Addition | null> {
    const entry = this.library.installedNow(rom.id)
    if (!entry) return null

    const added = newFilesOf(rom.files, entry)
    const moves = added.length > 0 && asDirectory && !entry.isDirectory
    const folder = moves
      ? await safeJoin(dirname(entry.path), rom.fs_name_no_ext)
      : gameFolderOf(entry)
    if (!folder) throw new RommError(t('error.unsafeName', { name: rom.fs_name }))

    const recorded = this.store.pending.find((held) => held.romId === rom.id)
    const wanted: RommRom['files'] = []
    for (const file of added) {
      const destination = await safeJoin(folder, file.file_name)
      const found = destination ? await stat(destination).catch(() => null) : null
      if (!found || recorded?.files.includes(file.file_name)) wanted.push(file)
    }

    // An archive is the whole game again, over the copy being added to.
    if (wanted.length > 0 && !perFile) throw new RommError(t('error.cannotAddFiles'))
    if (!moves) return { entry, added, wanted }

    if (this.playing() === rom.id) throw new RommError(t('error.gameInUse'))
    return { entry: await this.library.intoFolder(entry, folder), added, wanted }
  }

  /**
   * Fetch a game one file at a time, into the folder it will be played from.
   *
   * There is nothing to unpack afterwards: the files land under the names the
   * server has for them, which is the layout an emulator expects and the one
   * `adopt` looks for. A file already there in full is left alone, so a resumed
   * game does not re-fetch the discs it already has.
   */
  private async fetchFileByFile(
    rom: RommRom,
    item: DownloadItem,
    where: { dir: string; system: string; asDirectory: boolean; files: RommRom['files'] },
    transfer: { resume: boolean; resumable: boolean; controller: AbortController }
  ): Promise<InstallResult> {
    item.totalBytes = bytesOf(where.files)
    let done = 0
    const sized: { name: string; sizeBytes: number }[] = []

    for (const file of where.files) {
      // The name is the server's, and it is what decides where this file is
      // written — a multi-file game is the one download that writes under names
      // RomM chose one by one. A name that climbs out of the game's folder is
      // refused here rather than followed, which is also what keeps the list
      // recorded against the game safe to walk when it is deleted again.
      const destination = await safeJoin(where.dir, file.file_name)
      if (!destination) {
        log.error('download', 'refused a file name that leaves the game folder', undefined, {
          romId: rom.id,
          fileName: file.file_name,
          dir: where.dir
        })
        throw new RommError(t('error.unsafeName', { name: file.file_name }))
      }
      await mkdir(dirname(destination), { recursive: true })
      item.currentFile = file.file_name
      // Asked rather than set: a row cancelled between two files is cancelled.
      if (item.state === 'checking') item.state = 'downloading'
      this.emitUpdate()

      const already = (await stat(destination).catch(() => null))?.size ?? 0
      // The size says a file is all here; only the hash says it is the right
      // one. Skipping on the size alone is the one place a multi-file game can
      // take a track that arrived wrong in an earlier run and never look at it
      // again — nothing downstream reads these files a second time.
      const settled =
        transfer.resume &&
        already === file.file_size_bytes &&
        (await this.fileAlreadyHere(rom, file, destination))
      if (settled) {
        log.debug('download', 'this file is already here in full', {
          romId: rom.id,
          fileName: file.file_name
        })
      } else {
        await this.client.downloadRomFile(
          file,
          destination,
          (progress) => {
            item.receivedBytes = done + progress.received
            this.throttledUpdate()
          },
          transfer.controller.signal,
          {
            resume: transfer.resume,
            resumable: transfer.resumable,
            // Hashing a track of a large game is minutes of work; without this
            // the row goes on saying "Downloading" throughout it.
            onChecking: () => this.sayChecking(item)
          }
        )
      }

      const size = (await stat(destination).catch(() => null))?.size ?? file.file_size_bytes
      done += size
      sized.push({ name: file.file_name, sizeBytes: size })
      item.receivedBytes = done
      this.emitUpdate()
    }

    // Nothing is arriving any more, so the row stops naming a file.
    item.currentFile = undefined

    const chosen = chooseLaunchFile(sized, where.system) ?? sized[0]?.name
    const launchPath = chosen ? join(where.dir, chosen) : where.dir
    return where.asDirectory
      ? {
          path: where.dir,
          launchPath,
          sizeBytes: done,
          isDirectory: true,
          // What the game is made of, the same as the archive path records for
          // a directory it unpacked. Left out, the index falls back to the
          // folder's own name — so a disc set fetched file by file listed one
          // file that does not exist, while the same game fetched as an archive
          // listed both of its own.
          files: sized.map((file) => file.name)
        }
      : {
          path: launchPath,
          launchPath,
          sizeBytes: done,
          isDirectory: false,
          files: sized.map((file) => file.name)
        }
  }

  /**
   * Fetch the game as the server sends it: one file, or one archive.
   *
   * The answer for a single-file ROM, where there is no archive involved at
   * all, and for a server too old to serve a game's files individually. An
   * archive still has to be unpacked afterwards, which is the other half of why
   * it is not the way a multi-file game is fetched where there is a choice.
   */
  private async fetchWhole(
    rom: RommRom,
    item: DownloadItem,
    where: { dir: string; path: string; system: string; asDirectory: boolean; flat: boolean },
    transfer: { resume: boolean; resumable: boolean; controller: AbortController }
  ): Promise<InstallResult> {
    const downloadTo = where.asDirectory ? `${where.path}.zip` : where.path

    // Progress is reported per chunk and would be thousands of lines a game.
    // A tenth of the transfer is enough to see where one stalled.
    let reported = 0
    await this.client.downloadRom(
      rom,
      downloadTo,
      (progress) => {
        item.receivedBytes = progress.received
        if (progress.total) item.totalBytes = progress.total
        const share = progress.total ? Math.floor((progress.received / progress.total) * 10) : 0
        if (share > reported) {
          reported = share
          log.debug('download', `${share * 10}%`, {
            romId: rom.id,
            received: progress.received,
            total: progress.total
          })
        }
        this.throttledUpdate()
      },
      transfer.controller.signal,
      {
        resume: transfer.resume,
        resumable: transfer.resumable,
        onChecking: () => this.sayChecking(item)
      }
    )
    // The last chunk is almost never on a throttle boundary, so the final byte
    // count has to be sent explicitly — otherwise a finished transfer can sit
    // at 98% until the state change redraws it.
    this.emitUpdate()

    /**
     * Opened where the archive is transport, kept where it is the game.
     *
     * Nothing in the bytes separates the two — RomM zips a lone ROM to serve
     * it, and an arcade romset is a zip the emulator is handed whole — so the
     * system is what answers. See `archiveIsTheRom`.
     *
     * `asDirectory` is never in question: the archive it names is one RomM
     * built for this request out of a game of several files, and the files are
     * what the game is.
     */
    const romset = archiveIsTheRom(where.system)
    if (where.asDirectory || (!romset && (await isZip(downloadTo)))) {
      item.state = 'extracting'
      this.emitUpdate()
      log.info('download', 'extracting the archive', { romId: rom.id, from: downloadTo })
      const unpacked = await unpack(
        rom,
        downloadTo,
        where.dir,
        where.system,
        where.path,
        where.asDirectory,
        where.flat
      )

      /**
       * The check the archive itself could not be held to.
       *
       * RomM hashes what is inside an archive rather than the archive, so this
       * is where the digest it holds finally has the file it describes in front
       * of it — and it is the file that will be launched, which the bytes on
       * the wire never were. Only for an archive that held one game: `files` is
       * set where several came out, and those have no digest to be held to.
       */
      if (!unpacked.isDirectory && unpacked.files === undefined) {
        // Said before it starts, for the same reason `onChecking` exists on the
        // way in: a row that would otherwise still say "Extracting" — the state
        // it was in for the second or two the unpacking took.
        this.sayChecking(item)
        await this.client.verifyUnpacked(rom, unpacked.path)
      }
      return unpacked
    }
    /**
     * Kept as it arrived, and for one shape of game that means unchecked.
     *
     * An archive RomM recognises is one it opened and hashed the *inside* of,
     * so the digest it publishes does not describe what the endpoint served.
     * Where the archive stays shut there is nothing left for that digest to be
     * held against: a `.7z`, a `.rar` or a tarball because RomMix opens only
     * zips, a romset because opening it would destroy the game. The transfer's
     * length check is the whole of what stands behind these. Said out loud
     * here because the alternative is a silence that reads like a check that
     * passed.
     */
    if (checkDeferredToUnpacking(rom)) {
      log.info('download', 'this archive was not opened, so nothing checked it', {
        romId: rom.id,
        fsName: rom.fs_name,
        romset
      })
    }
    return {
      path: where.path,
      launchPath: where.path,
      sizeBytes: (await stat(where.path)).size,
      isDirectory: false
    }
  }

  /**
   * Keep — or throw away — what an interrupted transfer left behind.
   *
   * Returns how many bytes are being kept, which is zero for a cancellation and
   * for a transfer that never delivered anything. The record is already on disk
   * — see `runOne` — so this only settles whether the pair survives; the file
   * and its record are always removed together.
   */
  private async keepPartial(romId: number, holding: Holding, cancelled: boolean): Promise<number> {
    const onDisk = await bytesHeld(holding)

    if (cancelled || onDisk === 0) {
      await discardHeld(holding)
      this.library.forgetListings()
      this.store.removePending(romId)
      return 0
    }

    return onDisk
  }

  /**
   * The transfers that were interrupted, back in the list they were in.
   *
   * Called once, as the first download list is asked for. A `.part` the user
   * deleted by hand is forgotten rather than offered: the row would promise a
   * resume that has nothing to resume from.
   */
  async restorePending(): Promise<void> {
    // The promise rather than a flag, so a second caller waits for the first
    // rather than being told it is done. `resumeAfterOutage` asks for this and
    // then reads the queue, and a screen asking at the same moment would
    // otherwise have it read an empty one.
    // Forgotten again if it fails, so one bad start does not settle the question
    // for the whole run. `??=` over a rejected promise keeps the rejection: a
    // disk that was full when the first list was asked for would otherwise leave
    // every later `downloads:list` and every reconnection throwing, long after
    // there was room again.
    this.restored ??= this.readBackPending().catch((cause: unknown) => {
      this.restored = null
      throw cause
    })
    return this.restored
  }

  private async readBackPending(): Promise<void> {
    let found = false
    for (const entry of this.store.pending) {
      // A game that is installed after all: the transfer finished and RomMix
      // stopped between the last byte and the record being cleared. Nothing to
      // offer, and offering it would re-fetch a game that is already here.
      if (this.store.getInstalled(entry.romId) && !entry.adding) {
        this.store.removePending(entry.romId)
        continue
      }

      // A row for it already, which is a transfer this run has stopped rather
      // than one a previous run left behind. Restoring it would put the same
      // game in the queue twice, each half-believing it owns the same bytes.
      if (this.queue.some((item) => item.romId === entry.romId)) continue

      // How far it got is measured, never remembered: the files are the truth,
      // and a record written before the transfer started knows nothing about
      // what arrived after it.
      const onDisk = await bytesHeld(entry)
      if (onDisk === 0) {
        this.store.removePending(entry.romId)
        continue
      }
      found = true
      this.queue.push({
        romId: entry.romId,
        name: entry.name,
        coverPath: entry.coverPath,
        system: entry.system,
        platformName: entry.platformName,
        state: entry.stoppedAs ?? 'paused',
        receivedBytes: onDisk,
        totalBytes: entry.totalBytes,
        error: null,
        ...(entry.adding ? { adding: true } : {})
      })
      log.info('download', 'an interrupted download is waiting to be resumed', {
        romId: entry.romId,
        name: entry.name,
        received: onDisk,
        total: entry.totalBytes
      })
    }
    if (found) this.emitUpdate()
  }
}

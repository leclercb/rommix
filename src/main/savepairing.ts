import { AUTOSAVE_SLOT, DEFAULT_CHANNEL, ROMMIX_CHANNEL } from '@shared/saveassets'
import type { RommChannel, RommDevice, RommSave, RommState } from '@shared/types'
import { acceptsTag, sameFormat } from './savefiles.ts'

/**
 * Which copy on the server answers to which file on this disk.
 *
 * The rules `SaveSync` pairs by, kept apart from the moving of bytes because
 * three of its callers — the listing, the push preview and the pull — ask the
 * same questions and must reach the same answers. Two of them disagreeing is
 * how a screen comes to promise a fetch the pull will not perform, or a push
 * over a copy nothing compared against. Nothing in this file touches the disk
 * or the network.
 */

/** Suffix marking a directory save carried as one archive. */
export const ARCHIVE_SUFFIX = '.rommix-save.zip'

/** What survives in a folder archive's name once RomM has displaced the suffix. */
const ARCHIVE_MARKER = '.rommix-save'

/**
 * The device a copy on the server came from, where it records one.
 *
 * Saves alone: RomM's `StateSchema` has no origin field, so a state's answer is
 * that there is nothing to answer with.
 */
export function originIdOf(item: RommSave | RommState): string | null {
  return 'origin_device_id' in item && typeof item.origin_device_id === 'string'
    ? item.origin_device_id
    : null
}

/**
 * The server's saves as one per channel, with whatever carries none beside it.
 *
 * A channel is a line of saves rather than a file: RomM keeps what each client
 * pushed into it and only its current is the copy a client is meant to read
 * back. Taken as they come, a game played on three devices puts a row on this
 * screen per revision any of them ever sent, all but one of them a save nothing
 * here can act on.
 *
 * The rest are the saves RomM pairs with nothing — uploaded through the web UI,
 * or by RomMix before it sent a channel at all — and they keep being matched on
 * their names, which is the only handle they have.
 */
export function byChannel(assets: readonly (RommSave | RommState)[]): {
  channels: Map<string, RommSave | RommState>
  loose: (RommSave | RommState)[]
} {
  const channels = new Map<string, RommSave | RommState>()
  const loose: (RommSave | RommState)[] = []

  for (const asset of assets) {
    const channel = channelOf(asset)
    if (channel === null) {
      loose.push(asset)
      continue
    }
    const held = channels.get(channel)
    if (!held || Date.parse(asset.updated_at) > Date.parse(held.updated_at)) {
      channels.set(channel, asset)
    }
  }
  return { channels, loose }
}

/**
 * The channel a copy is filed under, where the copy is the kind that has one.
 *
 * Read off `slot`, which is where the name arrives either way: a server that
 * predates channels sends the slot an upload was filed under, and for one that
 * has them `inChannels` writes the channel's label there. `StateSchema` carries
 * neither, and neither does a save from a RomM too old to keep one. Both answer
 * that there is nothing to pair on.
 *
 * `AUTOSAVE_SLOT` is read as `DEFAULT_CHANNEL`, which is what RomM does with
 * the two: one line of saves under whichever name a client knows it by.
 */
export function channelOf(item: RommSave | RommState): string | null {
  // Emptiness included: a channel nothing can be filed under is not one to pair
  // on, and taking it for a name would lose the only handle such a copy has.
  if (!('slot' in item) || typeof item.slot !== 'string' || item.slot === '') return null
  return normalChannel(item.slot)
}

/** A channel's label as pairing knows it: `AUTOSAVE_SLOT` is `DEFAULT_CHANNEL`. */
export function normalChannel(label: string): string {
  return label.toLowerCase() === AUTOSAVE_SLOT ? DEFAULT_CHANNEL : label
}

/**
 * A save as `inChannels` hands it on: RomM's row, with what its channel says
 * about it where it stands for the channel's current.
 */
export interface ChannelledSave extends RommSave {
  /**
   * The snapshot the channel's current is. What a device tells the server it
   * holds, so it is the id a pull holds and not this row's own.
   */
  snapshotId?: number
  /**
   * The ids of this user's devices playing from that snapshot, set with
   * `snapshotId`. Present and empty is a snapshot no device here holds, which
   * is not the same as a row that is not a snapshot's at all.
   */
  heldBy?: string[]
}

/**
 * The saves as the channels hold them: one per channel, its current.
 *
 * Every snapshot a channel ever kept is a save row of its own, so the list as
 * the server sends it shows a game's whole history beside the copy that counts.
 * Where a channel has a current, only that one is kept, labelled with the
 * channel, and an older revision or a branch another device left is dropped
 * here rather than paired with a file it is not the answer to.
 *
 * A channel with no current is not one to thin out. Slot uploads from before
 * channels are filed into one without making anything its current, so its saves
 * are all there is, and they pair as they always did, newest first.
 *
 * A save in no channel — a legacy upload that stayed a plain save, or one from
 * the web UI — passes through as it came.
 */
export function inChannels(
  saves: readonly RommSave[],
  channels: readonly RommChannel[]
): ChannelledSave[] {
  const currentOf = new Map<number, { label: string; snapshotId: number; heldBy: string[] }>()
  const withCurrent = new Set<string>()
  for (const channel of channels) {
    const id = channel.current?.save?.id
    if (id === undefined || !channel.current) continue
    const heldBy = (channel.current.held_by ?? []).flatMap((held) =>
      held.device.id ? [held.device.id] : []
    )
    currentOf.set(id, { label: channel.label, snapshotId: channel.current.id, heldBy })
    withCurrent.add(channel.id)
  }

  const kept: ChannelledSave[] = []
  for (const save of saves) {
    const current = currentOf.get(save.id)
    if (current !== undefined) {
      kept.push({
        ...save,
        slot: current.label,
        snapshotId: current.snapshotId,
        heldBy: current.heldBy
      })
    } else if (!save.channel_id || !withCurrent.has(save.channel_id)) kept.push(save)
  }
  return kept
}

/**
 * The md5 RomM holds for a copy, where the copy is the kind that has one.
 *
 * States have none — `StateSchema` records no hash — so a state is left to its
 * timestamps, which is all it ever had.
 */
export function contentHashOf(item: RommSave | RommState): string | null {
  return 'content_hash' in item && typeof item.content_hash === 'string' ? item.content_hash : null
}

/**
 * The channel a file on its way up will be filed under.
 *
 * Asked twice — once by the upload and once by the dialog that describes it —
 * and the two must not be able to differ. A preview naming a channel the push then
 * does not use is a promise about where a save is going, made to the one person
 * in a position to say no.
 */
export function channelToSend(
  fileName: string,
  primary: string | null,
  shared: string
): string | null {
  return primary !== null && fileName === primary ? shared : null
}

/**
 * Is this copy a whole save folder as RomMix archives one?
 *
 * Known by the channel, where RomM stamps the time into the name and displaces the
 * suffix, and by the suffix where there is no channel: a push from before folder
 * saves had one. Any other zip in no channel is one somebody set aside, and
 * says nothing about which folder it belongs over.
 */
export function isFolderArchive(item: RommSave | RommState): boolean {
  if (item.file_name.endsWith(ARCHIVE_SUFFIX)) return true
  const zip = item.file_name.toLowerCase().endsWith('.zip')
  // RomM stamps the time in and keeps the marker whichever channel the copy was
  // filed under, so the name still says who built it where the channel does not.
  return zip && (channelOf(item) === ROMMIX_CHANNEL || item.file_name.includes(ARCHIVE_MARKER))
}

/**
 * Did this device last see this copy, as the copy's own record has it?
 *
 * For a snapshot a channel's current stands for, the server knows which of the
 * user's devices play from it, and that is the question — the same one
 * `SaveSyncState` asks of an upload's origin, answered by what a device holds
 * rather than by who wrote it last. A device that pushed it holds it, and so
 * does one that pulled it, which an origin cannot say. Null where the copy is no
 * snapshot's and there is only the origin to go on.
 */
export function heldByThisDevice(
  item: ChannelledSave | RommState,
  thisDevice: ReadonlySet<string>
): boolean | null {
  if (!('heldBy' in item) || item.heldBy === undefined) return null
  return item.heldBy.some((id) => thisDevice.has(id))
}

/**
 * Could this emulator load this server copy?
 *
 * The tag decides, as `acceptsTag` has it, with one exception: a folder archive
 * RomMix built that reached the server with no tag. An upload from before the
 * tag was sent leaves it blank, and refusing it would strand a save RomMix wrote
 * itself, in a layout it can unpack, behind a field nothing can fill in after
 * the fact. Another client's untagged file is still refused, since only the
 * archive's own name says who made it.
 */
export function acceptsCopy(
  local: string,
  item: RommSave | RommState,
  also?: readonly string[]
): boolean {
  if (acceptsTag(local, item.emulator, also)) return true
  return !item.emulator && item.file_name.includes(ARCHIVE_MARKER)
}

/**
 * The copy on the server a save folder answers to, or null where there is none.
 *
 * The newest this emulator could load, in whichever channel or none, and the one
 * a pull unpacks. A device on a RomMix from before the channel goes on sending
 * archives into none, so the channel alone can stand behind the copy that
 * counts: paired on it, a push reads progress made there as already seen. The
 * tag is asked because every emulator's archive of a game shares the one
 * channel.
 */
export function folderCopyOf(
  saves: readonly (RommSave | RommState)[],
  tag: string,
  alsoAccepts?: readonly string[]
): RommSave | RommState | null {
  const held = saves.filter((item) => isFolderArchive(item) && acceptsCopy(tag, item, alsoAccepts))
  return held.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0] ?? null
}

/**
 * Does a copy filed under the shared channel answer to this file on disk?
 *
 * Three callers ask it — the listing, the push preview and the pull — and one
 * rule answers all three, so a change to it cannot reach two sites out of
 * three.
 *
 * Three things have to hold. It is the shared channel, other channels belonging
 * to whoever set them aside. It is the file this device would send there, which
 * `primarySave` decides and which is null where nothing qualifies. And the two
 * are the same kind of file — see `sameFormat`, which is what stands between a
 * battery save and the clock file beside it, the names having been given up as
 * evidence the moment a channel became what pairs them.
 */
export function pairsOnChannel(
  localName: string,
  primary: string | null,
  item: RommSave | RommState,
  channel: string | null,
  shared: string
): boolean {
  if (channel !== shared || primary === null) return false
  return localName === primary && sameFormat(localName, item.file_name)
}

/**
 * Does a copy on the server answer to this file on disk, by name?
 *
 * What is left where no channel pairs them.
 *
 * Case-insensitively: a save's name is not the file's identity here — the copy
 * on the server was written by some other client on some other filesystem, and
 * a name RomMix would refuse to create twice in one folder is one name. Read
 * any other way, `SONIC.SRM` on the server against `Sonic.srm` here is a push
 * over a copy nothing compared against and a pull that lands beside the file
 * the emulator opens. See `pairsOnChannel`, which this sits beside for the same
 * reason.
 */
export function pairsOnName(localName: string, remoteName: string): boolean {
  return localName.toLowerCase() === remoteName.toLowerCase()
}

/**
 * A save's `origin_device_id` turned into the name of the machine it came from.
 *
 * Matched against both identifiers a device carries, because either can be the
 * one a save was uploaded under — see `RommDevice`. Falls back to `hostname`
 * where the device was never named: RomM leaves `name` null for a client that
 * sent none, and the machine's own name still beats "another device".
 */
export function deviceNamer(devices: readonly RommDevice[]): (id: string | null) => string | null {
  return (id) => {
    if (!id) return null
    const device = devices.find(
      (candidate) => candidate.id === id || candidate.client_device_identifier === id
    )
    return device?.name ?? device?.hostname ?? null
  }
}

/**
 * The date RomM writes into the name of a copy it receives, as
 * `[YYYY-MM-DD_HH-MM-SS]` just before the extension.
 */
const ROMM_UPLOAD_STAMP = /\s*\[\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\](?=\.)/

/**
 * The name a state on the server is known by on this disk.
 *
 * The server's name without the date RomM wrote into it. A state carries no
 * channel to pair on, so its name is the only handle it has, and an emulator
 * opens a state under the game's name and nothing else: landed with the date
 * in it, the state sits beside the file the emulator looks for and is never
 * loaded. The listing, the push preview and the pull all pair through this,
 * for the reason `pairsOnChannel` gives.
 */
export function stateNameOf(remoteName: string): string {
  return remoteName.replace(ROMM_UPLOAD_STAMP, '')
}

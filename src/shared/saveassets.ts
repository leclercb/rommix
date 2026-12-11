// Relative, with the extension: `src/shared/gamefiles.ts` explains why.
import type { PendingSave, SaveAsset } from './types/index.ts'

/**
 * The channel a save has to be filed under to pair with the copy another client
 * uploaded.
 *
 * RomM pairs a client's save against the server's on the ROM file and the
 * channel it was sent into, never on what the file is called. A channel is one
 * playthrough of a game, carrying a label the user can rename; a save sent into
 * none is filed as an archive and paired with nothing, which is what separates
 * a save the rest of the ecosystem can see from one only RomMix will ever read
 * back.
 *
 * This label because it is the one RomM's own web player and the clients that
 * grew up on slots already share: a slot upload named `autosave` lands in the
 * channel of this name, see `AUTOSAVE_SLOT`. A label is a convention between
 * programs rather than anything the server validates, so nothing but another
 * client's uploads can say what the name really is.
 *
 * Shared rather than kept beside the upload because both ends need it: the
 * main process decides which file goes up into it, and the Saves tab names
 * the channels that are *not* it.
 */
export const DEFAULT_CHANNEL = 'default'

/**
 * What a server that predates channels calls `DEFAULT_CHANNEL`.
 *
 * Sent as the slot of an upload there, and met on the saves such a server
 * lists. RomM treats the two names as one channel, so everything that pairs
 * saves reads this as the other — see `channelOf`.
 */
export const AUTOSAVE_SLOT = 'autosave'

/**
 * The channel a save kept as a folder is filed under.
 *
 * Not the shared one: what goes up is a zip RomMix builds of a folder, which no
 * other client reads as a save, and the channel everyone reads must not be
 * handed an archive in place of their save data. A separate channel still keeps
 * the history RomM holds for one, so an earlier copy can be gone back to.
 */
export const ROMMIX_CHANNEL = 'rommix'

/**
 * When a save last changed, on the end that is ahead.
 *
 * One definition because two places need the same answer: the Saves tab prints
 * this date on the row, and `SaveSync.listAssets` orders the list by it. Worked
 * out separately they drift, and a list ordered by one date while showing
 * another reads as simply wrong.
 *
 * Which end is ahead is already settled — that is what the row's sync state
 * says, and what its badge is about — so this only has to follow it.
 */
export function changedAt(asset: SaveAsset): string | null {
  return asset.sync === 'local-only' || asset.sync === 'local-newer'
    ? asset.localModifiedAt
    : (asset.updatedAt ?? asset.localModifiedAt)
}

/**
 * May this file go up without anybody being asked first?
 *
 * The one decision that can lose somebody's progress, so it is written once,
 * here, and read by the pass that drains what was written offline.
 *
 * Only when RomMix can see that the copy on the server is the one this file was
 * made from. RomM records which device uploaded a save, so "the newest copy up
 * there came from here" is exactly that: whatever this device sends next is a
 * continuation of its own last upload, and nothing made anywhere else is
 * underneath it. A name RomM holds nothing under is the same thing with no
 * history at all.
 *
 * Everything else is a question for the user, and deliberately so — a device
 * out of range for a fortnight has no idea what the rest of the household did
 * meanwhile. That includes every *state*, which RomM stores with no origin, so
 * `fromThisDevice` is null for all of them and none is ever sent unasked.
 */
export function mayBeSentUnasked(file: PendingSave): boolean {
  if (!file.replaces) return true
  // The server's copy carries a change this file has not seen. Sending would
  // write over it, whoever made it.
  if (file.replaces.isNewer) return false
  return file.replaces.fromThisDevice === true
}

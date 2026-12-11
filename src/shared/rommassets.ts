/**
 * Where RomM serves the files it keeps for a game: covers, screenshots, manuals.
 *
 * `FRONTEND_RESOURCES_PATH` in RomM's own configuration.
 */
export const RESOURCES_PATH = '/assets/romm/resources'

/**
 * The asset path a game's manual is served under, or null where it has none.
 *
 * RomM stores `path_manual` relative to its resources folder and hands it out
 * that way, where covers and screenshots arrive with the folder already in
 * front: its own web player prefixes the manual itself. A path that is already
 * rooted under the assets is passed through, so a server that starts sending
 * the whole path is not prefixed twice.
 */
export function manualPath(path: string | null): string | null {
  if (!path) return null
  const bare = path.replace(/^\/+/, '')
  return bare.startsWith('assets/') ? `/${bare}` : `${RESOURCES_PATH}/${bare}`
}

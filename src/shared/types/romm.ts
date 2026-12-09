/**
 * The RomM 5.1.0 API, as RomMix reads it.
 *
 * Verified against a live instance's /openapi.json. Only the fields RomMix
 * actually uses are modelled; RomM returns a great deal more per ROM
 * (per-provider metadata blobs, sibling roms, ...).
 *
 * Every name here is the server's, spelling and all — `fs_name`, `md5_hash`,
 * `is_favorite` — so that a field can be looked up in RomM's own schema
 * without a translation step in between. RomMix's own state is written the
 * other way, in the rest of this folder.
 */

/**
 * GET /api/heartbeat response (`HeartbeatResponse`), of which RomMix reads the
 * version and whether RomM's in-browser player is switched off.
 *
 * Declared here rather than cast at the call site because this is the shape the
 * version guard is built on: a field that moved upstream has to be caught by the
 * sweep in `romm.test.ts` against `schema/`, or `heartbeat` reads `null`,
 * `UnsupportedServerError` can never be raised, and a server too old to read is
 * let straight through with the suite still green. See `SYSTEM` (`SystemDict`).
 */
export interface RommHeartbeat {
  SYSTEM?: { VERSION?: string }
  EMULATION?: RommEmulation
  /**
   * Present on a server that keeps saves as channels. Released servers name
   * their retention settings here and not a flag, so `SNAPSHOTS` is read where
   * a server sends it and the settings are what say the feature is there.
   */
  SAVE_SYNC?: { SNAPSHOTS?: boolean; SNAPSHOT_RETENTION?: number }
}

/** `HeartbeatResponse.EMULATION` (`EmulationDict`). */
export interface RommEmulation {
  DISABLE_EMULATOR_JS: boolean
}

/**
 * GET /api/streaming/config response (`StreamingConfigSchema`): whether the
 * server streams games from an emulator it runs, and for which platforms.
 */
export interface RommStreamingConfig {
  enabled: boolean
  containers: RommStreamingContainer[]
}

/** One server-side emulator setup (`StreamingContainerSchema`). */
export interface RommStreamingContainer {
  platform: string
}

/** POST /api/token response (`TokenResponse`). */
export interface RommTokenResponse {
  access_token: string
  expires: number
  refresh_token?: string
}

/** POST /api/auth/device/init response (`DeviceAuthInitResponse`). */
export interface RommDeviceAuthInit {
  device_code: string
  user_code: string
  verification_path: string
  verification_path_complete: string
  expires_in: number
  interval: number
}

/** POST /api/auth/device/token response (`DeviceAuthTokenResponse`). */
export interface RommDeviceAuthToken {
  access_token: string
  device_id: string
  scopes: string[]
  expires_at: string | null
}

/**
 * POST /api/devices response (`DeviceCreateResponse`).
 *
 * The id is the point: it is what RomM resolves `device_id` against on every
 * upload, and the only way to hold one without pairing.
 */
export interface RommDeviceCreated {
  device_id: string
}

/**
 * GET /api/devices (`DeviceSchema`), pared to the fields RomMix reads.
 *
 * Two identifiers, and a save's `origin_device_id` can be either: `id` is what
 * RomM issues at pairing and hands back with the token, while
 * `client_device_identifier` is the one the client chose for itself and sent
 * *to* pairing — which is what an unpaired RomMix uploads under. Matching both
 * is what lets a save name the machine it came from in either case.
 */
export interface RommDevice {
  id: string
  name: string | null
  hostname: string | null
  client_device_identifier: string | null
}

/** GET /api/users/me (`UserSchema`). */
export interface RommUser {
  id: number
  username: string
  email: string | null
  enabled: boolean
  role: string
  /**
   * The scopes this account's token carries, which sign-in checks against
   * `REQUIRED_SCOPES` — see `connectionStatus`.
   */
  oauth_scopes: string[]
  /**
   * The account's picture, as a path this server serves — drawn in the top bar
   * beside the name. Empty for an account that has none.
   */
  avatar_path: string

  /**
   * The RetroAchievements account this RomM user is linked to, and what it has
   * earned — both of them the server's, set up on RomM and never here.
   *
   * RomMix has no way to earn an achievement and no business holding anybody's
   * RA password: the emulator is what talks to RetroAchievements, and this is
   * the score RomM has already fetched on the user's behalf. Null for a RomM
   * account with no RA name against it, which is most of them.
   */
  ra_username: string | null
  ra_progression: RommRaProgression | null
}

/** `RAProgression` — every game this user has RetroAchievements progress in. */
export interface RommRaProgression {
  total: number
  results: RommRaGameProgression[]
}

/**
 * `RAUserGameProgression` — what one user has earned in one game.
 *
 * Keyed by the game's RetroAchievements id rather than RomM's, which is what
 * `RommRom.ra_id` is declared for: the two numbering systems are unrelated, and
 * this list arrives with the user rather than with the game.
 */
export interface RommRaGameProgression {
  rom_ra_id: number | null
  max_possible: number | null
  num_awarded: number | null
  num_awarded_hardcore: number | null
  earned_achievements: RommRaEarned[]
}

/**
 * `EarnedAchievement` — one the user has, and when.
 *
 * The id is the name of the achievement's badge — `RommRaAchievement.badge_id`
 * — and not its `ra_id`, which is RomM's shape rather than a mistake. See
 * `achievementsOf`, where the two are brought together.
 */
export interface RommRaEarned {
  id: string
  date: string
  date_hardcore: string
}

/**
 * `RomRAMetadata` — what RetroAchievements has for a game.
 *
 * Only the achievements. The genres and companies beside them are a fourth
 * opinion about facts `metadatum` already merges from every provider.
 */
export interface RommRomRa {
  achievements: RommRaAchievement[]
}

/**
 * `RAGameRomAchievement` — one achievement of a game.
 *
 * Two badges: the one for having it and the one for not. Both are paths on the
 * RomM server, served like any other asset — the `badge_url` pair beside them
 * points at RetroAchievements' own host, which the renderer cannot reach and
 * its own CSP would refuse anyway.
 *
 * Every field is nullable in RomM's schema, this being scraped data about a
 * third party's database.
 */
export interface RommRaAchievement {
  ra_id: number | null
  title: string | null
  description: string | null
  points: number | null
  badge_id: string | null
  badge_path: string | null
  badge_path_lock: string | null
  display_order: number | null
}

/** GET /api/platforms (`PlatformSchema`). */
export interface RommPlatform {
  id: number
  slug: string
  fs_slug: string
  name: string
  display_name: string
  custom_name: string | null
  rom_count: number
  fs_size_bytes: number
  url_logo: string | null
  missing_from_fs: boolean
}

/** Element of `SimpleRomSchema.files` (`RomFileSchema`). */
export interface RommRomFile {
  id: number
  rom_id: number
  file_name: string
  file_path: string
  file_size_bytes: number
  full_path: string
  category: string | null
  /**
   * What RomM recorded this file hashing to, per file rather than per game.
   *
   * The hashes on the ROM itself answer for a game held as one file and for
   * nothing else — a game of several is fetched a file at a time, and these are
   * what say each one arrived intact. Null where RomM has not scanned the file.
   */
  crc_hash: string | null
  md5_hash: string | null
  sha1_hash: string | null
}

/**
 * How far through a game the user says they are.
 *
 * RomM's own five, by the names it stores them under. Set from the game screen
 * and kept on the server, so the answer is the same in a browser and on another
 * device — which is the whole reason it is not a RomMix-local flag.
 */
export type RomUserStatus =
  'incomplete' | 'finished' | 'completed_100' | 'retired' | 'never_playing'

/** `RomUserSchema` — the per-user overlay on a ROM. */
export interface RommRomUser {
  id: number
  rom_id: number
  last_played: string | null
  now_playing: boolean
  backlogged: boolean
  hidden: boolean
  rating: number
  difficulty: number
  completion: number
  /** Null until somebody has said. See `RomUserStatus`. */
  status: RomUserStatus | null
  /**
   * This user marked this version as the one standing for its game. False
   * until somebody does: RomM's own pick among unmarked versions is recorded
   * nowhere, so this is what tells the two apart.
   */
  is_main_sibling: boolean
}

/**
 * `RomHLTBMetadata` — how long How Long To Beat says this game takes.
 *
 * Seconds, which is the unit HowLongToBeat's own API answers in and RomM keeps
 * unchanged. An average of what players reported rather than a fact about the
 * game, so it is drawn as the typical time and never as a target.
 *
 * Only the main story is declared. The other three — the same run with the side
 * content, the completionist's, and the average of all of them — are a second
 * opinion about the same question, and a row of four numbers on a page that
 * already has a banner full of them says less than one.
 */
export interface RommRomHltb {
  main_story: number
}

/** `RomMetadataSchema` — merged metadata across providers. */
export interface RommRomMetadata {
  genres: string[]
  franchises: string[]
  companies: string[]
  game_modes: string[]
  age_ratings: string[]
  player_count: string
  /**
   * When the game came out, in epoch milliseconds — not the seconds IGDB
   * returns, which RomM multiplies on the way into this merged view. See its
   * `0045_roms_metadata_update` migration, which does it for every provider.
   */
  first_release_date: number | null
  average_rating: number | null
}

/**
 * Another ROM RomM considers the same game (`SiblingRomSchema`).
 *
 * Siblings are the copies that share a metadata id — the regions and revisions
 * of one game — and the server works them out, which is what makes a grouped
 * grid possible without RomMix matching file names against each other.
 *
 * `is_main_sibling` says this user marked that version as the one standing for
 * the set, and a grouped query returns the row for a marked one first. With
 * none marked, it still returns one, by RomM's own order — which no field
 * names. See `RommRomUser.is_main_sibling`.
 *
 * `fs_name_no_ext` and `fs_name_no_tags` are both here because the difference
 * between them is the only thing that tells two versions apart on screen: what
 * is left after the shared name is the region and revision this copy carries.
 */
export interface RommSiblingRom {
  id: number
  name: string | null
  fs_name_no_tags: string
  fs_name_no_ext: string
  is_main_sibling: boolean
}

/** GET /api/roms items (`SimpleRomSchema`) and GET /api/roms/{id} (`DetailedRomSchema`). */
export interface RommRom {
  id: number
  name: string | null
  slug: string | null
  summary: string | null

  platform_id: number
  platform_slug: string
  platform_fs_slug: string
  platform_display_name: string

  fs_name: string
  fs_name_no_ext: string
  fs_name_no_tags: string
  fs_extension: string
  fs_path: string
  fs_size_bytes: number

  path_cover_small: string | null
  path_cover_large: string | null
  url_cover: string | null
  path_video: string | null

  /**
   * The scanned manual, which RomM serves as a PDF like any other asset.
   *
   * `has_manual` is the flag the tab is drawn on, and `path_manual` is what it
   * is drawn from: the two can disagree while the server is still fetching one,
   * and a tab opening on nothing reads as the manual having been lost.
   */
  has_manual: boolean
  path_manual: string | null
  url_manual: string | null

  regions: string[]
  languages: string[]
  tags: string[]
  revision: string | null

  crc_hash: string | null
  md5_hash: string | null
  sha1_hash: string | null

  has_simple_single_file: boolean
  has_nested_single_file: boolean
  has_multiple_files: boolean
  missing_from_fs: boolean

  metadatum: RommRomMetadata
  hltb_metadata: RommRomHltb | null
  /** This game on RetroAchievements, which is what `ra_progression` is keyed by. */
  ra_id: number | null
  merged_ra_metadata: RommRomRa | null
  rom_user: RommRomUser
  files: RommRomFile[]
  merged_screenshots: string[]
  /**
   * The other versions of this game, which a listing carries as well as the
   * game's own page — so a grid can say how many there are without asking
   * after every tile it draws.
   */
  sibling_roms: RommSiblingRom[]

  created_at: string
  updated_at: string
}

/** GET /api/roms envelope (`CustomLimitOffsetPage_SimpleRomSchema_`). */
export interface RommRomPage {
  items: RommRom[]
  /**
   * How many the query matches, where the server counted them.
   *
   * Null where the server answered without a count, which it may. Nothing may
   * decide whether to ask for another page by counting up to this — see `hasMorePages`
   * — because `checked < null` is false, and a pass that walks the library
   * would stop after its first page and call the job done.
   */
  total: number | null
  limit: number
  offset: number
}

/**
 * Is there another page after this one?
 *
 * A page that came back full is a page the server had to stop filling, so
 * there is more behind it; a short one is the end. That holds whatever `total`
 * says, and whether it says anything at all — which is why it is asked this way
 * rather than by comparing what has been fetched against a count.
 *
 * The limit is the server's own echo of what was asked for, so a server that
 * caps a page lower than the caller wanted still ends the walk in the right
 * place.
 */
export function hasMorePages(page: RommRomPage): boolean {
  return page.items.length >= page.limit
}

/**
 * What every kind of collection has in common — RomMix's own factoring of
 * `CollectionSchema` and `VirtualCollectionSchema`, which each carry all of it.
 *
 * RomM has two, on two endpoints, and they differ in one field that matters:
 * a collection somebody made has an integer id and can be written to, and one
 * RomM derived has a string id like `genre/platform` and cannot. There is no
 * base schema on the server to point at — the two are flattened — so this is
 * checked against both.
 */
export interface RommCollectionBase {
  name: string
  description: string
  /** Every ROM in it. Present on the list response, not only on one collection. */
  rom_ids: number[]
  rom_count: number
  /** Artwork uploaded for the collection itself, if any. */
  path_cover_small: string | null
  path_cover_large: string | null
  /**
   * Covers of the first few games on it, which is what RomM draws a shelf with
   * when nobody uploaded artwork for it. Empty for a collection with none.
   */
  path_covers_small: string[]
  path_covers_large: string[]
  is_virtual: boolean
  is_favorite: boolean
}

/** GET /api/collections (`CollectionSchema`) — the ones the user made. */
export interface RommCollection extends RommCollectionBase {
  id: number
}

/**
 * GET /api/collections/virtual (`VirtualCollectionSchema`) — the ones RomM
 * derives from metadata: one per genre, franchise, company, play mode.
 *
 * The id is a string, and it goes to `/api/roms` as `virtual_collection_id`
 * rather than `collection_id`. Nothing can be added to one by hand, which is
 * the whole of why the two are separate types rather than one with a flag.
 */
export interface RommVirtualCollection extends RommCollectionBase {
  id: string
  /** What it was derived from: `genre`, `franchise`, `company`, `mode`. */
  type: string
}

/** GET /api/saves (`SaveSchema`). */
export interface RommSave {
  id: number
  rom_id: number
  user_id: number
  file_name: string
  file_name_no_ext: string
  file_extension: string
  file_size_bytes: number
  download_path: string
  emulator: string | null
  slot: string | null
  /** The channel this copy is a snapshot of, on a server that keeps them. */
  channel_id?: string | null
  /**
   * The snapshot a channel's current is, set by `inChannels` on the copy that
   * stands for it. What a device tells the server it holds, so it is the id a
   * pull holds and not this row's own.
   */
  snapshot_id?: number
  /**
   * The ids of this user's devices playing from that snapshot, set with
   * `snapshot_id`. Present and empty is a snapshot no device here holds, which
   * is not the same as a row that is not a snapshot's at all.
   */
  held_by?: string[]
  /**
   * md5 of the stored file, which is how two ends agree without a clock.
   *
   * Every comparison beside it is between a local mtime and an `updated_at`
   * stamped by another machine, and a handheld with no battery-backed clock
   * has neither the same idea of now nor a stable one. The hash is the only
   * fact about a save that both ends compute the same way.
   */
  content_hash: string | null
  /** The RomM device that uploaded it, when the upload named one. */
  origin_device_id?: string | null
  created_at: string
  updated_at: string
}

/** `SaveShape`: how a save unit travels. */
export type RommSaveShape = 'SINGLE' | 'MULTI' | 'FOLDER'

/** `SaveFormat`: whose layout the bytes are in. */
export type RommSaveFormat = 'neutral' | 'native'

/** `SnapshotSaveSchema`: the save a snapshot holds. */
export interface RommSnapshotSave {
  id: number
  file_name: string
  file_size_bytes: number
  content_hash: string | null
  emulator: string | null
  download_path: string
}

/** `SnapshotSchema`, of which RomMix reads the save and who wrote it. */
export interface RommSnapshot {
  id: number
  kind: 'channel' | 'archival' | 'branch'
  channel_id: string | null
  device: { id: string | null; name: string | null; is_own: boolean } | null
  emulator: string | null
  is_hardcore: boolean
  /** The viewer's own devices that play from this snapshot. */
  held_by?: { device: { id: string | null } }[]
  created_at: string
  save: RommSnapshotSave | null
}

/** GET /api/channels (`ChannelSchema`): one playthrough of a ROM file. */
export interface RommChannel {
  id: string
  label: string
  is_own: boolean
  is_hardcore: boolean
  current_snapshot_id: number | null
  rom_file_id: number | null
  updated_at: string
  current: RommSnapshot | null
}

/** 409 from POST /api/snapshots (`SnapshotConflictSchema`). */
export interface RommSnapshotConflict {
  current: RommSnapshot | null
  branch: RommSnapshot
  reason: 'moved' | 'moved_from_older'
}

/** GET /api/states (`StateSchema`). */
export interface RommState {
  id: number
  rom_id: number
  user_id: number
  file_name: string
  file_name_no_ext: string
  file_extension: string
  file_size_bytes: number
  download_path: string
  emulator: string | null
  created_at: string
  updated_at: string
}

/**
 * GET /api/firmware (`FirmwareSchema`) — the BIOS files held by the server.
 *
 * Note the absence of a platform id: RomM stores one on the row but does not
 * put it in the response, so which platform a file belongs to is only knowable
 * from the `?platform_id=` used to ask. That is why RomMix queries firmware per
 * platform rather than fetching the lot and grouping it.
 */
export interface RommFirmware {
  id: number
  file_name: string
  file_name_no_ext: string
  file_extension: string
  file_size_bytes: number
  /** True once RomM has matched the file against its known-good hashes. */
  is_verified: boolean
  /** Null until RomM has scanned the file, the same as every other hash here. */
  md5_hash: string | null
  missing_from_fs: boolean
  created_at: string
  updated_at: string
}

/**
 * The bodies RomMix sends, as against the ones it reads.
 *
 * Everything above this line is a transcription of something RomM answers with,
 * and the check on it runs one way: a declaration with room to spare is
 * caution, and caution is not a fault. A request body is the other direction
 * and the other risk. A field RomM requires and RomMix stops sending is a 422
 * nobody sees until it reaches a real server, and the fake cannot find it —
 * `test/app/server.ts` believes whatever RomMix says, because it was written
 * from the same reading of the schema.
 *
 * So these are declared here beside the responses, cite their schemas the same
 * way, and `romm.test.ts` holds them to the stricter rule: every field the
 * server marks required has to be one this sends.
 */

/** POST /api/auth/device/init body (`DeviceAuthInitPayload`). */
export interface RommDeviceAuthInitPayload {
  client_device_identifier: string
  name: string
  client: string
  platform?: string | null
  /** From the packaged app — see `RommClient.startDevicePairing`. */
  client_version?: string | null
  requested_scopes: string[]
}

/** POST /api/auth/device/token body (`DeviceAuthTokenPayload`). */
export interface RommDeviceAuthTokenPayload {
  device_code: string
}

/**
 * POST /api/devices body (`DeviceCreatePayload`).
 *
 * No identifier of RomMix's own goes in it — the payload has no field for one —
 * so the machine is described instead, and `allow_existing` is what stops a
 * second row appearing beside the one that describes it already.
 */
export interface RommDeviceCreatePayload {
  name: string
  hostname: string
  client: string
  platform: string
  client_version: string
  allow_existing: boolean
}

/**
 * PUT /api/roms/{id}/props body (`RomUserData`).
 *
 * Every field optional because the endpoint is a patch in all but name: RomMix
 * sends the one property it is changing and RomM leaves the rest alone. Sending
 * the whole object would make marking a game played reset its rating.
 */
export interface RommRomUserPayload {
  now_playing?: boolean
  backlogged?: boolean
  hidden?: boolean
  rating?: number
  difficulty?: number
  completion?: number
  status?: RomUserStatus | null
}

/** POST and DELETE /api/collections/{id}/roms body (`CollectionRomsPayload`). */
export interface RommCollectionRomsPayload {
  rom_ids: number[]
}

/** POST /api/saves/delete body (`Body_delete_saves_api_saves_delete_post`). */
export interface RommSaveDeletePayload {
  saves: number[]
}

/** POST /api/states/delete body (`Body_delete_states_api_states_delete_post`). */
export interface RommStateDeletePayload {
  states: number[]
}

/**
 * GET /api/play-sessions items (`PlaySessionSchema`).
 *
 * One span somebody played for, on one device. Only the length of it is
 * declared: what this is read for is a total, and RomM is the one keeping the
 * history.
 */
export interface RommPlaySession {
  rom_id: number | null
  duration_ms: number
}

/** POST /api/play-sessions body (`PlaySessionIngestPayload`). */
export interface RommPlaySessionPayload {
  device_id?: string | null
  sessions: RommPlaySessionEntry[]
}

/** One session inside that body (`PlaySessionEntry`). */
export interface RommPlaySessionEntry {
  rom_id: number
  start_time: string
  end_time: string
  duration_ms: number
}

/** Query parameters RomMix passes to GET /api/roms. */
export interface RomQuery {
  search_term?: string
  platform_ids?: number[]
  collection_id?: number
  /** A collection RomM derived. Its id is a string — see `RommVirtualCollection`. */
  virtual_collection_id?: string
  favorite?: boolean
  last_played?: boolean
  /**
   * One row per game rather than one per file: the server returns the main
   * sibling of each set and names the rest on it. See `RommSiblingRom`.
   *
   * Off unless a screen asks for it, which is RomM's own default and the right
   * one for a list somebody curated — a collection holding two versions of a
   * game holds them because someone put them there.
   */
  group_by_meta_id?: boolean
  order_by?: string
  order_dir?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

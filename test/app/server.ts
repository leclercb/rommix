import { createHash } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type {
  RommCollection,
  RommDeviceAuthInit,
  RommDeviceAuthToken,
  RommDevice,
  RommDeviceCreated,
  RommFirmware,
  RommPlatform,
  RommRom,
  RommRomPage,
  RommRomUser,
  RommSave,
  RommTokenResponse,
  RommState,
  RommUser,
  RommVirtualCollection
} from '@shared/types'

/**
 * A RomM that only exists for the duration of a test.
 *
 * Enough of the API to sign in, draw a library, download a game and report a
 * session — which is the path everything else in RomMix hangs off. It is not a
 * reimplementation of RomM and is not trying to be: what it is for is the
 * wiring on RomMix's own side, where a channel renamed in `src/main/ipc/` and
 * not in `src/preload/` lives, and none of that cares whether the answers came
 * from a real server.
 *
 * The bodies are typed as the same `@shared/types` the app reads, so a field
 * this file forgets is a compile error rather than an `undefined` three screens
 * later — and a field RomM renames breaks the fake at the same moment it breaks
 * the client. What it cannot check is whether those types describe RomM at all;
 * that is `src/shared/types/romm.test.ts`, against the real schema.
 *
 * Ranges are answered properly, because a transfer that can be resumed is a
 * different code path in `transfer.ts` from one that cannot, and the resumable
 * one is what a real RomM offers for a single-file game.
 */

/** One request, as the test can ask about it afterwards. */
export interface Asked {
  method: string
  /** Path with the query string, which is most of what RomMix says. */
  path: string
  authorization: string | null
  /** The range asked for, where one was — how a resumed transfer shows itself. */
  range: string | null
  body: string
}

export interface FakeRomm {
  baseUrl: string
  /**
   * Put a save on the server, as another device would have.
   *
   * `emulator` is what decides whether RomMix will take it: a save tagged for
   * one emulator is never dropped into another's folder, so a tag that does not
   * match is a pull that correctly does nothing.
   */
  holdSave: (save: {
    romId: number
    fileName: string
    emulator: string
    content: string
    /** The slot RomM pairs it under. Omitted, it is a save that pairs with none. */
    slot?: string
  }) => void
  /**
   * Put time already played on the server, as another device would have.
   *
   * Seconds, one call per session: what RomMix draws is the sum, so two of
   * these on one game is the thing worth being able to set up.
   */
  holdPlaySession: (session: { romId: number; seconds: number }) => void
  /** The same for a save state, which RomM keeps at its own endpoint. */
  holdState: (state: { romId: number; fileName: string; emulator: string; content: string }) => void
  /** Saves and states this server was sent, in order. */
  uploaded: {
    kind: 'save' | 'state'
    romId: number
    emulator: string | null
    slot: string | null
    deviceId: string | null
    body: string
  }[]
  /** Every request, in order. */
  asked: Asked[]
  /**
   * Hold the slow game after its first piece, or let it flow again.
   *
   * For a scenario that has to catch it in the middle more than once: served
   * slowly, it still finishes on its own, and how long the presses in between
   * take is the machine's to decide. Held, it is under way and goes nowhere
   * until it is let go.
   */
  stallSlowGame: (stalled: boolean) => void
  /**
   * Switch on RomM's in-browser player, its streaming, or both, for every
   * platform it serves.
   *
   * Off by default, as on a server nobody has set either up on: the heartbeat
   * says nothing about emulation and the streaming config is not there to ask.
   */
  offerPlayers: (players: { browser: boolean; stream: boolean }) => void
  /** The token a client must present. See `seedCredentials`. */
  token: string
  /** What the sign-in screen's other two modes need typed into them. */
  signIn: { username: string; password: string }
  /** The access token the password grant hands out, which is not `token`. */
  grantedToken: string
  /** The library it serves, for a test that wants to assert against it. */
  roms: RommRom[]
  /** Put one more file into a game held as several, as an upload and a scan would. */
  uploadFile: (romId: number, fileName: string) => void
  /** Keep the wire open on every uploaded file until told otherwise. */
  holdUploads: (held: boolean) => void
  /** The platforms it serves, likewise. */
  platforms: RommPlatform[]
  /** The shelves it serves, for a test that wants to assert against them. */
  collections: RommCollection[]
  /** The ones RomM derives from metadata, likewise. */
  virtualCollections: RommVirtualCollection[]
  /** The RomM version it reports, which is what a client shows as the server's. */
  version: string
  /**
   * Play the part of the person approving the code on their phone.
   *
   * Until this is called `/api/auth/device/token` answers as RomM does while
   * nobody has said yes, which is what the screen polls against.
   */
  approvePairing: () => void
  /** The code the screen should be showing, once pairing has been started. */
  pairing: () => { userCode: string; deviceCode: string } | null
  /**
   * Take the server away, keeping its address.
   *
   * A handheld carried out of the room, rather than a server that has been
   * decommissioned: what makes the offline path worth testing is that it ends,
   * and it can only end if the same address answers again. `close` is the other
   * one — it gives the port up for good.
   */
  goAway: () => Promise<void>
  /** And back into range, on the address it had. */
  comeBack: () => Promise<void>
  close: () => Promise<void>
}

const VERSION = '5.1.0'
const TOKEN = 'rmm_fake_token_for_tests'

/**
 * What signing in with a username and password produces.
 *
 * A different string from the client token on purpose: the grant is the only
 * thing that could have handed it out, so a request carrying it is a request
 * carrying what the sign-in returned rather than something already on disk.
 */
const PASSWORD_TOKEN = 'rmm_fake_access_token_from_the_password_grant'
const PASSWORD = 'hunter2'

/** The bytes of the one game that can be downloaded, and its digest. */
const ROM_BYTES = Buffer.from('RomMix integration test ROM\n'.repeat(64))
const ROM_MD5 = createHash('md5').update(ROM_BYTES).digest('hex')

/**
 * A game big enough, and served slowly enough, to be caught half-way.
 *
 * Everything else here answers instantly, which is right for a test about what
 * RomMix does with an answer and useless for one about interrupting it: a
 * transfer that is over before the first key press cannot be paused. Two
 * megabytes in small pieces is a couple of seconds — long enough to press
 * something, short enough that nobody waits for it.
 */
const SLOW_ROM_BYTES = Buffer.alloc(2 * 1024 * 1024, 'RomMix slow transfer test\n')
const SLOW_ROM_MD5 = createHash('md5').update(SLOW_ROM_BYTES).digest('hex')

/** How the slow game is broken up, and the pause between pieces. */
const SLOW_CHUNK = 32 * 1024
const SLOW_CHUNK_MS = 30

/**
 * Dribble the bytes out, stopping if the other end goes away.
 *
 * `from` is where a resumed transfer left off, and it is served just as slowly
 * as the first attempt: this is the one game that can be caught in the middle,
 * and a scenario that pauses it, picks it up and then cancels it has to be able
 * to catch it twice.
 */
function serveSlowly(
  res: ServerResponse,
  bytes: Buffer,
  from: number,
  stalled: () => boolean
): void {
  const rest = bytes.subarray(from)
  res.writeHead(from > 0 ? 206 : 200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': rest.length,
    'Accept-Ranges': 'bytes',
    ...(from > 0 ? { 'Content-Range': `bytes ${from}-${bytes.length - 1}/${bytes.length}` } : {})
  })
  let at = 0
  const timer = setInterval(() => {
    if (at >= rest.length) {
      clearInterval(timer)
      res.end()
      return
    }
    // The first piece goes out regardless, so a held transfer has something
    // to show for itself. See `FakeRomm.stallSlowGame`.
    if (at > 0 && stalled()) return
    res.write(rest.subarray(at, at + SLOW_CHUNK))
    at += SLOW_CHUNK
  }, SLOW_CHUNK_MS)
  // The response, not the request: a GET's request body ends the moment it
  // arrives, so watching that stops the timer before a single chunk goes out.
  // A pause aborts the transfer, and a timer still writing into a closed socket
  // is an unhandled error that takes the fake down with it.
  res.on('close', () => clearInterval(timer))
}

/**
 * A cover, as a picture rather than as a path that answers nothing.
 *
 * A real PNG, because the screens do not merely reference these: `assetUrl`
 * builds a `rommix-img://` URL, the main process answers it through
 * `registerImageProtocol`, and what comes back has to decode or the tile is
 * blank in exactly the way a broken path would be. One pixel is enough to tell
 * those two apart.
 *
 * A different colour per game, derived from its id. Nothing asserts the colour
 * — what it is for is the screenshot a failure leaves behind, where a wall of
 * identical tiles says nothing about which row the highlight is on and a wall
 * of different ones says it at a glance.
 */
function coverPng(romId: number): Buffer {
  // Spread around the wheel by a turn that shares no factor with it, so
  // consecutive ids land nowhere near each other.
  const hue = (romId * 137) % 360
  const [r, g, b] = hueToRgb(hue)

  const chunk = (type: string, body: Buffer): Buffer => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(body.length, 0)
    head.write(type, 4, 'ascii')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0)
    return Buffer.concat([head, body, crc])
  }

  const header = Buffer.alloc(13)
  header.writeUInt32BE(1, 0)
  header.writeUInt32BE(1, 4)
  // Eight bits a channel, colour type 2: plain RGB, no palette and no alpha.
  header[8] = 8
  header[9] = 2
  // One scanline, led by the filter byte every PNG row carries.
  const pixels = deflateSync(Buffer.from([0, r, g, b]))

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** A saturated colour at that angle, which is all the wheel is wanted for. */
function hueToRgb(hue: number): [number, number, number] {
  const section = hue / 60
  const fade = Math.round(255 * (1 - Math.abs((section % 2) - 1)))
  const wheel: [number, number, number][] = [
    [255, fade, 0],
    [fade, 255, 0],
    [0, 255, fade],
    [0, fade, 255],
    [fade, 0, 255],
    [255, 0, fade]
  ]
  return wheel[Math.floor(section) % 6]
}

/** PNG's own CRC, which every chunk carries and no decoder will skip. */
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** Where the fake keeps a game's artwork, in the shape RomM's own paths take. */
function coverPath(romId: number, size: 'small' | 'big'): string {
  return `/assets/romm/resources/roms/${romId}/cover/${size}.png`
}

/** And its screenshots, which RomM keys by number under the same game. */
function shotPath(romId: number, index: number): string {
  return `/assets/romm/resources/roms/${romId}/screenshots/${index}.png`
}

/** What How Long To Beat says a matched game takes, in seconds: nine hours. */
const HLTB_MAIN_STORY = 9 * 3600

/**
 * The game RetroAchievements covers, by its id there rather than RomM's — the
 * two are unrelated, and a fake that used one number for both would let a
 * screen matching on the wrong one pass.
 */
const RA_GAME = 900

/**
 * And which RomM game that is: the one the launch scenarios actually play, so
 * that what a session does about achievements can be watched from here.
 */
const RA_ROM = 2

/**
 * The achievements it has, and the one the user has already earned — by its
 * badge, which is what RomM names there. Different from every `ra_id` for the
 * reason `RA_GAME` is different from every RomM id.
 */
const RA_ACHIEVEMENTS = [
  { ra_id: 11, title: 'First steps', points: 5, order: 0 },
  { ra_id: 12, title: 'Half way', points: 10, order: 1 },
  { ra_id: 13, title: 'All the way', points: 25, order: 2 }
]
const badgeIdOf = (raId: number): string => `500${raId}`
const RA_EARNED = badgeIdOf(11)

/** Where a badge lives, which is an asset path like any other. */
function badgePath(achievementId: number, locked: boolean): string {
  return `/assets/romm/resources/ra/${achievementId}${locked ? '-lock' : ''}.png`
}

/**
 * The one game the fake has that figure for.
 *
 * One rather than all of them, because the Details tab is as much about the
 * rows it leaves out: a library where every game carried a time would leave
 * nothing to read the absent row off.
 */
const HLTB_ROM = 1

/**
 * The play sessions this server holds, by the game they belong to.
 *
 * Kept as a list rather than a total, which is what RomM does and why the
 * client adds them up: two evenings on two devices are two rows here.
 */
const PLAY_SESSIONS = new Map<number, number[]>()

/** How many screenshots a game with artwork gets. More than one, so the
 * viewer's walk from one to the next has somewhere to go. */
const SHOTS_PER_ROM = 3

/**
 * And where its manual lives, which RomM serves as a PDF beside the artwork.
 *
 * Relative to the resources folder, as RomM sends `path_manual`: unlike a
 * cover's path, it arrives without the folder in front — see `manualPath` in
 * `src/shared/rommassets.ts`.
 */
function manualPath(romId: number): string {
  return `roms/${romId}/manual/manual.pdf`
}

/** How many pages that manual has. More than one, for the same reason. */
const MANUAL_PAGES = 3

/**
 * A manual, as a PDF a real viewer will open.
 *
 * Written out by hand rather than fetched from a fixture, because the only
 * thing that makes this test worth running is that Chromium's own viewer
 * accepts the bytes: a file it refuses draws an empty frame, which is exactly
 * what a wrong content type or a blocked `frame-src` also draws.
 *
 * The oldest shape a PDF can take — one object per page, uncompressed content,
 * a plain cross-reference table — so that nothing here depends on a library.
 * Every offset in that table is counted from the bytes as they are built, which
 * is the one part a reader will not forgive being wrong.
 */
function manualPdf(pages = MANUAL_PAGES): Buffer {
  const objects: string[] = []
  const kids = Array.from({ length: pages }, (_, index) => `${3 + index * 2} 0 R`)

  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages} >>`)

  for (let page = 0; page < pages; page += 1) {
    const contents = 4 + page * 2
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ` +
        `/Resources << /Font << /F1 ${3 + pages * 2} 0 R >> >> /Contents ${contents} 0 R >>`
    )
    // Large type in the middle of the page: what this is read back by is a
    // screenshot of a television, where anything smaller is a smudge.
    const text = `BT /F1 48 Tf 72 400 Td (Page ${page + 1} of ${pages}) Tj ET`
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`)
  }

  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')]
  const offsets: number[] = []
  let at = parts[0].length

  objects.forEach((body, index) => {
    const object = Buffer.from(`${index + 1} 0 obj\n${body}\nendobj\n`)
    offsets.push(at)
    at += object.length
    parts.push(object)
  })

  const table = [
    `xref`,
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    'startxref',
    String(at),
    '%%EOF'
  ]
  parts.push(Buffer.from(`${table.join('\n')}\n`))

  return Buffer.concat(parts)
}

/** The bytes of one file of a game made of several. */
function bytesFor(fileName: string): Buffer {
  return Buffer.from(`RomMix integration test — ${fileName}\n`.repeat(16))
}

function platform(id: number, slug: string, name: string, folder = slug): RommPlatform {
  return {
    id,
    slug,
    fs_slug: folder,
    name,
    display_name: name,
    custom_name: null,
    rom_count: 1,
    fs_size_bytes: ROM_BYTES.length,
    url_logo: null,
    missing_from_fs: false
  }
}

function rom(
  id: number,
  name: string,
  host: RommPlatform,
  fsName: string,
  /**
   * Whether RomM has artwork for it.
   *
   * Not every game: a library with a cover for everything cannot tell the
   * screens that draw one apart from the screens that fall back, and the
   * running overlay picks between two entirely different layouts on exactly
   * this. See `RunningOverlay`.
   */
  art = true
): RommRom {
  return {
    id,
    name,
    slug: name.toLowerCase().replace(/\W+/g, '-'),
    summary: `${name}, served by the fake RomM.`,
    platform_id: host.id,
    platform_slug: host.slug,
    platform_fs_slug: host.fs_slug,
    platform_display_name: host.display_name,
    fs_name: fsName,
    fs_name_no_ext: fsName.replace(/\.[^.]+$/, ''),
    fs_name_no_tags: fsName.replace(/\.[^.]+$/, ''),
    fs_extension: fsName.split('.').pop() ?? '',
    fs_path: `${host.fs_slug}/${fsName}`,
    fs_size_bytes: ROM_BYTES.length,
    path_cover_small: art ? coverPath(id, 'small') : null,
    path_cover_large: art ? coverPath(id, 'big') : null,
    url_cover: null,
    path_video: null,
    // Seconds, the unit HowLongToBeat answers in. See `HLTB_ROM`.
    hltb_metadata: id === HLTB_ROM ? { main_story: HLTB_MAIN_STORY } : null,
    // One game, for the same reason the figure above is on one: the tab has to
    // be absent somewhere for its absence to be worth asserting. See `RA_ROM`.
    ra_id: id === RA_ROM ? RA_GAME : null,
    merged_ra_metadata:
      id === RA_ROM
        ? {
            achievements: RA_ACHIEVEMENTS.map((one) => ({
              ra_id: one.ra_id,
              title: one.title,
              description: `${one.title}, as the fake RomM tells it`,
              points: one.points,
              num_awarded: 100,
              num_awarded_hardcore: 10,
              badge_id: badgeIdOf(one.ra_id),
              badge_url: null,
              badge_url_lock: null,
              badge_path: badgePath(one.ra_id, false),
              badge_path_lock: badgePath(one.ra_id, true),
              display_order: one.order,
              type: null
            }))
          }
        : null,
    // On whatever has artwork, so a library has games with a manual and games
    // without — the tab is drawn for one and not the other.
    has_manual: art,
    path_manual: art ? manualPath(id) : null,
    url_manual: null,
    regions: ['USA'],
    languages: ['en'],
    tags: [],
    revision: null,
    crc_hash: null,
    // The digest of what this server actually serves, so the check in
    // `transfer.ts` passes for the right reason rather than being skipped.
    md5_hash: ROM_MD5,
    sha1_hash: null,
    has_simple_single_file: true,
    has_nested_single_file: false,
    has_multiple_files: false,
    missing_from_fs: false,
    metadatum: {
      genres: ['Platform'],
      franchises: [],
      companies: [],
      game_modes: ['Single player'],
      age_ratings: [],
      player_count: '1',
      first_release_date: Date.UTC(1991, 5, 23),
      average_rating: null
    },
    rom_user: {
      id: id * 100,
      rom_id: id,
      last_played: null,
      now_playing: false,
      backlogged: false,
      hidden: false,
      rating: 0,
      difficulty: 0,
      completion: 0,
      status: null,
      is_main_sibling: false
    },
    files: [
      {
        id: id * 10,
        rom_id: id,
        file_name: fsName,
        file_path: `${host.fs_slug}/`,
        file_size_bytes: ROM_BYTES.length,
        full_path: `${host.fs_slug}/${fsName}`,
        category: null,
        crc_hash: null,
        md5_hash: ROM_MD5,
        sha1_hash: null
      }
    ],
    merged_screenshots: art
      ? Array.from({ length: SHOTS_PER_ROM }, (_, at) => shotPath(id, at))
      : [],
    // No game in this library is a second dump of another, so nothing here is
    // grouped and every scenario counts the tiles it puts on screen.
    sibling_roms: [],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z'
  }
}

/**
 * A game RomM holds as several files.
 *
 * Faithful in the part that matters: RomMix asks for these one at a time,
 * through the per-file endpoint, because they are ordinary files on the
 * server's disk. Every version under `schema/` has that endpoint, so this is
 * the path a supported RomM actually takes.
 */
function discSet(id: number, name: string, host: RommPlatform, folder: string): RommRom {
  const parts = [`${folder}.cue`, `${folder} (Track 1).bin`]
  const whole = rom(id, name, host, `${folder}.cue`)
  return {
    ...whole,
    fs_name_no_ext: folder,
    has_simple_single_file: false,
    has_multiple_files: true,
    // No digest on the game itself: what the content endpoint would serve for
    // one of these is an archive, and the hashes RomM holds describe neither
    // that archive nor any one file in it. Each file carries its own below.
    md5_hash: null,
    fs_size_bytes: parts.reduce((sum, part) => sum + bytesFor(part).length, 0),
    files: parts.map((fileName, at) =>
      discFile(id * 10 + at, id, fileName, `${host.fs_slug}/${folder}/`)
    )
  }
}

/** One file of a game held as several, with the digest of what it will serve. */
function discFile(
  id: number,
  romId: number,
  fileName: string,
  path: string
): RommRom['files'][number] {
  return {
    id,
    rom_id: romId,
    file_name: fileName,
    file_path: path,
    file_size_bytes: bytesFor(fileName).length,
    full_path: `${path}${fileName}`,
    category: null,
    crc_hash: null,
    md5_hash: createHash('md5').update(bytesFor(fileName)).digest('hex'),
    sha1_hash: null
  }
}

/** A BIOS file the server holds, with the digest of what it will serve. */
function firmware(id: number, fileName: string): { item: RommFirmware; content: Buffer } {
  const content = Buffer.from(`RomMix integration test firmware — ${fileName}\n`)
  return {
    content,
    item: {
      id,
      file_name: fileName,
      file_name_no_ext: fileName.replace(/\.[^.]+$/, ''),
      file_extension: fileName.split('.').pop() ?? '',
      file_size_bytes: content.length,
      is_verified: true,
      // Checked before the file is allowed to stand: a BIOS that is the wrong
      // bytes is a console that hangs on a black screen, and nothing on the way
      // to that names the file.
      md5_hash: createHash('md5').update(content).digest('hex'),
      missing_from_fs: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z'
    }
  }
}

const user: RommUser = {
  id: 1,
  username: 'tester',
  email: null,
  enabled: true,
  role: 'admin',
  oauth_scopes: [],
  // Nothing uploaded, which is what most RomM accounts have: the top bar then
  // asks for the server's own default, served below. It goes through the same
  // authenticated protocol a cover does, and that protocol serves asset paths
  // and refuses everything else — so a shape it turns down is a blank face.
  avatar_path: '',
  // Linked, and one achievement in. Both halves matter: the screen says
  // something different for an account with no RetroAchievements name against
  // it, and a progression with nothing earned cannot tell a badge that is drawn
  // as earned from one that is drawn as locked.
  ra_username: 'tester-on-ra',
  ra_progression: {
    total: 1,
    results: [
      {
        rom_ra_id: RA_GAME,
        max_possible: RA_ACHIEVEMENTS.length,
        num_awarded: 1,
        num_awarded_hardcore: 0,
        // The badge's name, which is what RomM sends as the id. See
        // `achievementsOf`.
        earned_achievements: [{ id: RA_EARNED, date: '2026-01-02 21:15:00', date_hardcore: '' }]
      }
    ]
  }
}

/**
 * Answer a content request, honouring a range if one was asked for.
 *
 * The 206 is the point: `RommClient.supportsRange` probes for it before every
 * transfer, and what it answers decides whether the screen offers Pause at all.
 * A fake that always sent 200 would quietly test only the path RomMix takes
 * against an old server.
 */
function serveBytes(req: IncomingMessage, res: ServerResponse, bytes: Buffer): void {
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  if (!range) {
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': bytes.length
    })
    res.end(bytes)
    return
  }
  const from = Number(range[1])
  const to = range[2] ? Number(range[2]) : bytes.length - 1
  const slice = bytes.subarray(from, to + 1)
  res.writeHead(206, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': slice.length,
    'Content-Range': `bytes ${from}-${to}/${bytes.length}`
  })
  res.end(slice)
}

/** Start it on a port the operating system picks, so tests can run at once. */
export async function startFakeRomm(): Promise<FakeRomm> {
  const asked: Asked[] = []
  const uploadedFiles = new Set<number>()
  let uploadsHeld = false
  let slowStalled = false
  let players = { browser: false, stream: false }
  const held: { save: RommSave; content: string }[] = []
  /** States this server holds, seeded by `holdState` or left by a push. */
  const heldStates: { state: RommState; content: string }[] = []
  const uploaded: FakeRomm['uploaded'] = []
  const megadrive = platform(1, 'genesis', 'Sega Mega Drive', 'genesis')
  const gameboy = platform(2, 'gb', 'Game Boy')
  // A Switch game because Eden is the emulator a launch can be tested with:
  // one system, one way to run it, and no core to fetch off the internet
  // first — which is what running a libretro game through RetroArch would do.
  const nintendoSwitch = platform(3, 'switch', 'Nintendo Switch')
  const segacd = platform(4, 'segacd', 'Sega CD')
  const slow = { ...rom(5, 'The Long Haul', megadrive, 'longhaul.md') }
  slow.fs_size_bytes = SLOW_ROM_BYTES.length
  slow.md5_hash = SLOW_ROM_MD5
  slow.files = [
    { ...slow.files[0], file_size_bytes: SLOW_ROM_BYTES.length, md5_hash: SLOW_ROM_MD5 }
  ]
  // Held for the Sega CD alone, so a test can tell a platform that needs
  // something from one that does not. The required file and one of the
  // optional ones — the third stays missing, which is what makes the screen's
  // count worth reading.
  const held_firmware = new Map<number, { item: RommFirmware; content: Buffer }[]>([
    [4, [firmware(70, 'bios_CD_U.bin'), firmware(71, 'bios_CD_E.bin')]]
  ])
  const roms = [
    rom(1, 'Cave Story MD', megadrive, 'cavestory.md'),
    rom(2, 'Tobu Tobu Girl', gameboy, 'tobutobugirl.gb'),
    // The one without artwork, so both halves of the running overlay are drawn
    // by something: this game gets the panel, and the others get the cover.
    rom(3, 'Test Chamber', nintendoSwitch, 'testchamber.nsp', false),
    discSet(4, 'Disc Adventure', segacd, 'Disc Adventure'),
    slow
  ]

  /**
   * One shelf somebody made, holding games from two different platforms.
   *
   * Across platforms on purpose: it is the one grouping RomM has that RomMix
   * could not have worked out for itself, and a collection whose games all
   * shared a platform would be indistinguishable from the platform.
   */
  const collections: RommCollection[] = [
    {
      id: 10,
      name: 'Rainy Sunday',
      description: 'Short ones.',
      rom_ids: [1, 2],
      rom_count: 2,
      path_cover_small: null,
      path_cover_large: null,
      path_covers_small: [],
      path_covers_large: [],
      is_virtual: false,
      is_favorite: false
    }
  ]

  /**
   * The shelves RomM works out for itself, which are a different kind of thing.
   *
   * Two of them, and one deliberately empty: a collection with nothing on it is
   * one RomM keeps and the screen drops, so a list where every entry is stocked
   * cannot tell a working filter from a missing one.
   *
   * The id is a string here and a number on a collection somebody made, and it
   * goes to `/api/roms` under a different name — which is the whole reason the
   * two are separate types rather than one with a flag.
   */
  const virtualCollections: RommVirtualCollection[] = [
    {
      id: 'genre/platform',
      type: 'genre',
      name: 'Platform',
      description: 'Derived from what RomM knows about them.',
      rom_ids: [1, 3],
      rom_count: 2,
      path_cover_small: null,
      path_cover_large: null,
      path_covers_small: [],
      path_covers_large: [],
      is_virtual: true,
      is_favorite: false
    },
    {
      id: 'company/nobody',
      type: 'company',
      name: 'Nobody',
      description: 'Derived, and holding nothing.',
      rom_ids: [],
      rom_count: 0,
      path_cover_small: null,
      path_cover_large: null,
      path_covers_small: [],
      path_covers_large: [],
      is_virtual: true,
      is_favorite: false
    }
  ]

  /**
   * The pairing in progress, if a screen has asked for one.
   *
   * A single one rather than a table: there is one device here, and a fake that
   * kept several would be modelling RomM's bookkeeping rather than answering
   * the question a scenario asks it.
   */
  let pairing: { userCode: string; deviceCode: string; approved: boolean } | null = null

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const path = req.url ?? '/'
      const url = new URL(path, 'http://fake')
      asked.push({
        method: req.method ?? 'GET',
        path,
        authorization: req.headers.authorization ?? null,
        range: req.headers.range ?? null,
        body: Buffer.concat(chunks).toString()
      })

      const json = (body: unknown, status = 200): void => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(body))
      }

      // The one endpoint that answers before there are credentials: it is how
      // the connect screen decides whether an address is a RomM at all.
      if (url.pathname === '/api/heartbeat') {
        return json({
          SYSTEM: { VERSION: VERSION },
          ...(players.browser ? { EMULATION: { DISABLE_EMULATOR_JS: false } } : {})
        })
      }

      // Pairing is how a client gets a token, so neither of these can be behind
      // one. That is the whole point of the flow: nothing secret is typed on
      // the television.
      if (url.pathname === '/api/auth/device/init') {
        pairing = { userCode: 'WXYZ-1234', deviceCode: 'device-code-for-tests', approved: false }
        const answer: RommDeviceAuthInit = {
          device_code: pairing.deviceCode,
          user_code: pairing.userCode,
          verification_path: '/devices/approve',
          verification_path_complete: `/devices/approve?code=${pairing.userCode}`,
          expires_in: 600,
          // Seconds between polls. Small, because a scenario waiting out RomM's
          // real interval would be a scenario about waiting.
          interval: 1
        }
        return json(answer)
      }

      if (url.pathname === '/api/auth/device/token') {
        const sent = Buffer.concat(chunks).toString()
        // Checked rather than assumed: the code the screen polls with has to be
        // the one this server issued, or the scenario would go green over a
        // client that sent anything at all.
        if (!pairing || !sent.includes(pairing.deviceCode)) {
          return json({ detail: 'No such device code' }, 400)
        }
        // 428 is what RomM answers while the code is still waiting to be
        // approved, and the client reads it as "not yet" rather than as a
        // failure — see `pollDevicePairing`.
        if (!pairing.approved) return json({ detail: 'Not approved yet' }, 428)
        const answer: RommDeviceAuthToken = {
          access_token: TOKEN,
          device_id: 'paired-device',
          scopes: ['roms.read'],
          expires_at: null
        }
        return json(answer)
      }

      /**
       * The OAuth2 password grant, which is one of the three ways in.
       *
       * Form-encoded rather than JSON, as the grant is specified and as RomM
       * takes it. A refusal is a 401 and nothing else: that is the one status
       * the sign-in screen has its own sentence for, and any other is reported
       * as the server having gone wrong.
       */
      if (url.pathname === '/api/token') {
        const form = new URLSearchParams(Buffer.concat(chunks).toString())
        if (form.get('username') !== user.username || form.get('password') !== PASSWORD) {
          return json({ detail: 'Invalid credentials' }, 401)
        }
        const granted: RommTokenResponse = {
          access_token: PASSWORD_TOKEN,
          expires: 3600,
          refresh_token: 'rmm_fake_refresh_token'
        }
        return json(granted)
      }

      // Everything else is behind a token, so a harness that seeds credentials
      // wrongly fails here rather than three screens later with an empty
      // library and no explanation. Either token is one: what a device was
      // paired with, and what the grant above handed out.
      const bearer = req.headers.authorization
      if (bearer !== `Bearer ${TOKEN}` && bearer !== `Bearer ${PASSWORD_TOKEN}`) {
        return json({ detail: 'Not authenticated' }, 401)
      }

      // Artwork, on the paths the rows above hand out. Authenticated like
      // everything else RomM serves, which is the whole reason the renderer
      // cannot ask for one directly and goes through the main process instead.
      const cover = /^\/assets\/romm\/resources\/roms\/(\d+)\/cover\/(small|big)\.png$/.exec(
        url.pathname
      )
      if (cover) {
        const png = coverPng(Number(cover[1]))
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length })
        return res.end(png)
      }

      // The face RomM draws for an account with no picture of its own. An SVG
      // on the real server; the bytes are nobody's business here, only that
      // the path is served and served as an image.
      if (url.pathname === '/assets/default/user.svg') {
        const svg = Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
            '<circle cx="12" cy="9" r="4" /><path d="M4 21a8 8 0 0 1 16 0z" /></svg>'
        )
        res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Content-Length': svg.length })
        return res.end(svg)
      }

      // Keyed on the game and the shot together, so no two pictures in one
      // set share a colour. Nothing asserts it, for the same reason a cover's
      // colour is not asserted: it is what makes a failure's screenshot say
      // which shot the viewer had reached.
      const shot = /^\/assets\/romm\/resources\/roms\/(\d+)\/screenshots\/(\d+)\.png$/.exec(
        url.pathname
      )
      if (shot) {
        const png = coverPng(Number(shot[1]) * 100 + Number(shot[2]) + 1)
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length })
        return res.end(png)
      }

      // The manual, served as the PDF the viewer in the Manual tab opens. The
      // content type is the point of the route: the bytes arrive at Chromium's
      // viewer through the same authenticated protocol as a cover, and a
      // manual sent as an image draws a blank frame and nothing else.
      const manual = /^\/assets\/romm\/resources\/roms\/(\d+)\/manual\/manual\.pdf$/.exec(
        url.pathname
      )
      if (manual) {
        const pdf = manualPdf()
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length })
        return res.end(pdf)
      }

      // The history RomMix adds up. Paged the way RomM pages it, because the
      // client walks the pages and stops on the first short one — a fake that
      // answered with everything at once would never exercise that walk.
      if (url.pathname === '/api/play-sessions' && req.method === 'GET') {
        const romId = Number(url.searchParams.get('rom_id'))
        const limit = Number(url.searchParams.get('limit') ?? 50)
        const offset = Number(url.searchParams.get('offset') ?? 0)
        const all = PLAY_SESSIONS.get(romId) ?? []
        return json(
          all.slice(offset, offset + limit).map((durationMs, index) => ({
            id: offset + index + 1,
            user_id: user.id,
            device_id: 'some-other-device',
            rom_id: romId,
            duration_ms: durationMs
          }))
        )
      }

      // The badges, as pictures: the tab draws two per achievement depending on
      // whether it has been earned, and a path that answers nothing looks the
      // same as a row correctly drawn as locked.
      const badge = /^\/assets\/romm\/resources\/ra\/(\d+)(-lock)?\.png$/.exec(url.pathname)
      if (badge) {
        const png = coverPng(Number(badge[1]) * (badge[2] ? 3 : 7))
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length })
        return res.end(png)
      }

      if (url.pathname === '/api/users/me') return json(user)
      if (url.pathname === '/api/streaming/config' && players.stream) {
        const served = [megadrive, gameboy, nintendoSwitch, segacd]
        return json({ enabled: true, containers: served.map((one) => ({ platform: one.slug })) })
      }
      if (url.pathname === '/api/platforms')
        return json([megadrive, gameboy, nintendoSwitch, segacd])
      /**
       * The shelves, and the one RomM makes on its own.
       *
       * A favourite is not a flag on a game — RomM keeps one ordinary
       * collection flagged as the favourites, so the first press of the heart
       * creates one. Multipart, because the create call takes artwork on the
       * same request, with the flags in the query.
       */
      if (url.pathname === '/api/collections') {
        if (req.method !== 'POST') return json(collections)
        const name = /name="name"\r\n\r\n([^\r]*)/.exec(Buffer.concat(chunks).toString())?.[1]
        const made: RommCollection = {
          id: 20 + collections.length,
          name: name ?? 'Untitled',
          description: '',
          rom_ids: [],
          rom_count: 0,
          path_cover_small: null,
          path_cover_large: null,
          path_covers_small: [],
          path_covers_large: [],
          is_virtual: false,
          // Stored as the create call gives it, the way RomM stores it: the
          // name has no say.
          is_favorite: url.searchParams.get('is_favorite') === 'true'
        }
        collections.push(made)
        return json(made)
      }

      /**
       * A game put on a shelf, or taken off it.
       *
       * Two verbs on one path — POST to add, DELETE to remove — which is a
       * shape easy to get the wrong way round and impossible to notice from
       * the screen, since it draws what it believes rather than what the
       * server did. So the shelf here really changes, and the dialog is read
       * back from it.
       */
      const shelfRoms = /^\/api\/collections\/(\d+)\/roms$/.exec(url.pathname)
      if (shelfRoms) {
        const shelf = collections.find((one) => one.id === Number(shelfRoms[1]))
        if (!shelf) return json({ detail: 'No such collection' }, 404)
        const { rom_ids: ids = [] } = JSON.parse(Buffer.concat(chunks).toString() || '{}') as {
          rom_ids?: number[]
        }
        for (const id of ids) {
          const at = shelf.rom_ids.indexOf(id)
          if (req.method === 'DELETE') {
            if (at >= 0) shelf.rom_ids.splice(at, 1)
          } else if (at < 0) {
            shelf.rom_ids.push(id)
          }
        }
        shelf.rom_count = shelf.rom_ids.length
        return json(shelf)
      }
      if (url.pathname === '/api/collections/virtual') return json(virtualCollections)
      if (url.pathname === '/api/devices') {
        // A client that paired arrives holding an id; one signed in with a
        // token registers for one before its first push. Both end up naming a
        // device on an upload, and a list is not an answer to the second.
        if (req.method === 'POST') {
          return json({ device_id: 'a-registered-device' } satisfies RommDeviceCreated)
        }
        return json([] as RommDevice[])
      }
      if (url.pathname === '/api/firmware') {
        const wanted = url.searchParams.get('platform_id')
        const all = [...held_firmware.values()].flat()
        const forPlatform = wanted ? (held_firmware.get(Number(wanted)) ?? []) : all
        return json(forPlatform.map((one) => one.item))
      }

      const firmwareContent = /^\/api\/firmware\/(\d+)\/content\//.exec(url.pathname)
      if (firmwareContent) {
        const found = [...held_firmware.values()]
          .flat()
          .find((one) => one.item.id === Number(firmwareContent[1]))
        if (!found) return json({ detail: 'No such firmware' }, 404)
        return serveBytes(req, res, found.content)
      }
      const saveContent = /^\/api\/saves\/(\d+)\/content$/.exec(url.pathname)
      if (saveContent) {
        const found = held.find((one) => one.save.id === Number(saveContent[1]))
        if (!found) return json({ detail: 'No such save' }, 404)
        return serveBytes(req, res, Buffer.from(found.content))
      }

      // The same for a state, on its own path: RomM keeps the two kinds apart
      // all the way down, and a pull that asked for a state where saves live
      // would come back with somebody else's file.
      const stateContent = /^\/api\/states\/(\d+)\/content$/.exec(url.pathname)
      if (stateContent) {
        const found = heldStates.find((one) => one.state.id === Number(stateContent[1]))
        if (!found) return json({ detail: 'No such state' }, 404)
        return serveBytes(req, res, Buffer.from(found.content))
      }

      if (url.pathname === '/api/saves') {
        // Uploaded rather than listed. A session that wrote something ends with
        // a multipart POST here, and answering it is what lets the push be
        // asserted rather than merely not crashing.
        if (req.method === 'POST') {
          uploaded.push({
            kind: 'save',
            romId: Number(url.searchParams.get('rom_id') ?? 0),
            emulator: url.searchParams.get('emulator'),
            slot: url.searchParams.get('slot'),
            deviceId: url.searchParams.get('device_id'),
            body: Buffer.concat(chunks).toString()
          })
          const saved: RommSave = {
            id: 900 + asked.length,
            rom_id: Number(url.searchParams.get('rom_id') ?? 0),
            user_id: user.id,
            file_name: 'uploaded',
            file_name_no_ext: 'uploaded',
            file_extension: '',
            file_size_bytes: 0,
            download_path: 'uploaded',
            emulator: url.searchParams.get('emulator'),
            slot: url.searchParams.get('slot'),
            content_hash: createHash('md5').update(Buffer.concat(chunks)).digest('hex'),
            origin_device_id: url.searchParams.get('device_id'),
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z'
          }
          return json(saved)
        }
        const romId = Number(url.searchParams.get('rom_id') ?? 0)
        return json(held.filter((one) => one.save.rom_id === romId).map((one) => one.save))
      }
      /**
       * States, which are the other half of what a session leaves behind.
       *
       * Their own endpoint rather than a flag on a save — RomM keeps the two
       * apart all the way down, and a push sends each to its own path. What
       * arrives here is listed back, so a scenario that sends one can see the
       * server holding it afterwards.
       */
      if (url.pathname === '/api/states') {
        const romId = Number(url.searchParams.get('rom_id') ?? 0)
        if (req.method !== 'POST') {
          return json(
            heldStates.filter((one) => one.state.rom_id === romId).map((one) => one.state)
          )
        }
        uploaded.push({
          kind: 'state',
          romId,
          emulator: url.searchParams.get('emulator'),
          // States carry none: RomM keeps no slot for them.
          slot: null,
          deviceId: url.searchParams.get('device_id'),
          body: Buffer.concat(chunks).toString()
        })
        const kept: RommState = {
          id: 950 + heldStates.length,
          rom_id: romId,
          user_id: user.id,
          file_name: 'uploaded',
          file_name_no_ext: 'uploaded',
          file_extension: '',
          file_size_bytes: 0,
          download_path: 'uploaded',
          emulator: url.searchParams.get('emulator'),
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z'
        }
        // Kept without its bytes: what a scenario asserts about an upload is
        // in `uploaded`, and nothing pulls a state back down that this device
        // has just sent up.
        heldStates.push({ state: kept, content: '' })
        return json(kept)
      }

      /**
       * Saves and states taken off the server.
       *
       * A POST with a list rather than a DELETE per id, which is RomM's own
       * shape — see `RommClient.deleteSaves`. The ids are read back out rather
       * than ignored, so a screen that deleted the wrong one is a scenario that
       * finds the wrong one still here.
       */
      if (url.pathname === '/api/saves/delete' || url.pathname === '/api/states/delete') {
        const sent = Buffer.concat(chunks).toString()
        const { saves = [], states = [] } = JSON.parse(sent || '{}') as {
          saves?: number[]
          states?: number[]
        }
        for (const id of [...saves, ...states]) {
          const at = held.findIndex((one) => one.save.id === id)
          if (at >= 0) held.splice(at, 1)
          const state = heldStates.findIndex((one) => one.state.id === id)
          if (state >= 0) heldStates.splice(state, 1)
        }
        return json({})
      }

      if (url.pathname === '/api/roms') {
        const limit = Number(url.searchParams.get('limit') ?? 60)
        const offset = Number(url.searchParams.get('offset') ?? 0)
        const wanted = url.searchParams.getAll('platform_ids').map(Number)
        const shelf = url.searchParams.get('collection_id')
        const derived = url.searchParams.get('virtual_collection_id')
        // The favourites shelf under another name: RomM answers this by the
        // collection it derives `is_favorite` from, so a library with no such
        // collection answers with nothing rather than with everything.
        const favourites = url.searchParams.get('favorite') === 'true'
        const onShelf = shelf
          ? (collections.find((one) => one.id === Number(shelf))?.rom_ids ?? [])
          : derived
            ? (virtualCollections.find((one) => one.id === derived)?.rom_ids ?? [])
            : favourites
              ? (collections.find((one) => one.is_favorite)?.rom_ids ?? [])
              : null
        const narrowed = onShelf
          ? roms.filter((one) => onShelf.includes(one.id))
          : wanted.length
            ? roms.filter((one) => wanted.includes(one.platform_id))
            : roms
        // Substring and case-insensitive, which is what RomM does with it and
        // what a screen typing a word at a time depends on. A ROM RomM has not
        // named matches nothing, rather than matching everything.
        const term = url.searchParams.get('search_term')?.toLowerCase()
        const matching = term
          ? narrowed.filter((one) => (one.name ?? '').toLowerCase().includes(term))
          : narrowed
        const page: RommRomPage = {
          items: matching.slice(offset, offset + limit),
          total: matching.length,
          limit,
          offset
        }
        return json(page)
      }

      const content = /^\/api\/roms\/(\d+)\/content\//.exec(url.pathname)
      if (content) {
        const found = roms.find((one) => one.id === Number(content[1]))
        if (!found) return json({ detail: 'No such ROM' }, 404)
        if (found.id !== 5) return serveBytes(req, res, ROM_BYTES)
        // The probe that asks whether this can be resumed wants one byte rather
        // than two megabytes of it, and is answered at once. Everything else is
        // a transfer, including one picking itself up from where it stopped,
        // and every transfer of this game is slow. See `serveSlowly`.
        const askedFor = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
        if (askedFor && askedFor[2]) return serveBytes(req, res, SLOW_ROM_BYTES)
        return serveSlowly(res, SLOW_ROM_BYTES, Number(askedFor?.[1] ?? 0), () => slowStalled)
      }

      const fileContent = /^\/api\/roms\/(\d+)\/files\/content\/(.+)$/.exec(url.pathname)
      if (fileContent) {
        const wanted = Number(fileContent[1])
        const file = roms.flatMap((one) => one.files).find((one) => one.id === wanted)
        if (!file) return json({ detail: 'No such file' }, 404)
        if (uploadsHeld && uploadedFiles.has(file.id)) return
        // Its own bytes, keyed by the file's id rather than the game's — which
        // is what the per-file endpoint is, and what makes each file's hash
        // check mean something.
        return serveBytes(req, res, file.rom_id === 4 ? bytesFor(file.file_name) : ROM_BYTES)
      }

      const one = /^\/api\/roms\/(\d+)$/.exec(url.pathname)
      if (one) {
        const found = roms.find((entry) => entry.id === Number(one[1]))
        return found ? json(found) : json({ detail: 'No such ROM' }, 404)
      }

      // Written to, and answered without keeping anything: what these are here
      // for is that RomMix sends them at all, and with a body RomM would take.
      /**
       * What the player has said about a game, kept rather than acknowledged.
       *
       * A patch in all but name: RomMix sends the one property it is changing
       * and expects the rest left alone, so a fake that replaced the object
       * would let a screen resetting a rating while marking a game finished
       * pass unnoticed.
       */
      const props = /^\/api\/roms\/(\d+)\/props$/.exec(url.pathname)
      if (props) {
        const found = roms.find((entry) => entry.id === Number(props[1]))
        if (!found) return json({ detail: 'No such ROM' }, 404)
        const patch = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Partial<RommRomUser>
        found.rom_user = { ...found.rom_user, ...patch }
        return json(found.rom_user)
      }
      if (url.pathname === '/api/play-sessions') return json({})

      return json({ detail: `the fake RomM has no ${url.pathname}` }, 404)
    })
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    asked,
    stallSlowGame: (stalled) => {
      slowStalled = stalled
    },
    offerPlayers: (offered) => {
      players = offered
    },
    platforms: [megadrive, gameboy, nintendoSwitch, segacd],
    uploaded,
    holdPlaySession: ({ romId, seconds }) => {
      PLAY_SESSIONS.set(romId, [...(PLAY_SESSIONS.get(romId) ?? []), seconds * 1000])
    },
    holdSave: ({ romId, fileName, emulator, content, slot }) => {
      held.push({
        content,
        save: {
          id: 500 + held.length,
          rom_id: romId,
          user_id: user.id,
          file_name: fileName,
          file_name_no_ext: fileName.replace(/\.[^.]+$/, ''),
          file_extension: fileName.split('.').pop() ?? '',
          file_size_bytes: Buffer.byteLength(content),
          download_path: fileName,
          emulator,
          slot: slot ?? null,
          // As RomM states it: md5 of what it holds, which is what lets a client
          // tell a save it already has from one it needs.
          content_hash: createHash('md5').update(content).digest('hex'),
          // Another device's, which is what makes it worth bringing down.
          origin_device_id: 'some-other-device',
          created_at: '2026-01-01T00:00:00Z',
          // A minute ago rather than this instant. A pulled file is stamped
          // with this, and two stamps within `SYNC_TOLERANCE_MS` are the same
          // file — so a copy held at "now" is one a scenario cannot then get
          // ahead of without waiting out the tolerance.
          updated_at: new Date(Date.now() - 60_000).toISOString()
        }
      })
    },
    holdState: ({ romId, fileName, emulator, content }) => {
      heldStates.push({
        content,
        state: {
          id: 800 + heldStates.length,
          rom_id: romId,
          user_id: user.id,
          file_name: fileName,
          file_name_no_ext: fileName.replace(/\.[^.]+$/, ''),
          file_extension: fileName.split('.').pop() ?? '',
          file_size_bytes: Buffer.byteLength(content),
          download_path: fileName,
          emulator,
          created_at: '2026-01-01T00:00:00Z',
          // Older than this instant, for the reason `holdSave` gives.
          updated_at: new Date(Date.now() - 60_000).toISOString()
        }
      })
    },
    token: TOKEN,
    signIn: { username: user.username, password: PASSWORD },
    grantedToken: PASSWORD_TOKEN,
    version: VERSION,
    approvePairing: () => {
      if (pairing) pairing.approved = true
    },
    pairing: () =>
      pairing ? { userCode: pairing.userCode, deviceCode: pairing.deviceCode } : null,
    roms,
    uploadFile: (romId, fileName) => {
      const game = roms.find((one) => one.id === romId)
      if (!game) throw new Error(`no ROM ${romId} to upload to`)
      const path = game.files[0].file_path
      const id = romId * 10 + game.files.length
      uploadedFiles.add(id)
      game.files.push(discFile(id, romId, fileName, path))
    },
    holdUploads: (holding) => {
      uploadsHeld = holding
    },
    collections,
    virtualCollections,
    goAway: () =>
      new Promise<void>((resolve, reject) =>
        server.close((cause) => (cause ? reject(cause) : resolve()))
      ),
    comeBack: () =>
      new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        // The same port it had. Nothing else was listening on it a moment ago,
        // and RomMix is still holding the address in its settings — which is
        // the whole of what "back in range" means to it.
        server.listen(port, '127.0.0.1', () => {
          server.removeListener('error', reject)
          resolve()
        })
      }),
    close: () =>
      new Promise<void>((resolve, reject) => {
        if (!server.listening) return resolve()
        server.close((cause) => (cause ? reject(cause) : resolve()))
      })
  }
}

/** What a downloaded game should hash to, for a test that checks the file. */
export const ROM_CONTENT = ROM_BYTES

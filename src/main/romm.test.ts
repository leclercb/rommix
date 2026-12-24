import assert from 'node:assert/strict'
import { after, afterEach, before, describe, test } from 'node:test'
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  existsSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { app } from 'electron'
import type { RommDevice, RommFirmware, RommRom, RommRomFile } from '@shared/types'
import {
  RommClient,
  RommError,
  REQUIRED_SCOPES,
  UnreachableError,
  UnsupportedServerError,
  UntrustedCertificateError,
  sendFailure,
  atLeast,
  isComparable,
  judge,
  MINIMUM_SERVER_VERSION
} from './romm/index.ts'
import type { Store } from './store.ts'
import { zipDirectory } from './zip.ts'

/**
 * The RomM client, against a server that only exists in this file.
 *
 * Everything here is one HTTP call away from a user-visible failure, and none
 * of it can be checked by reading it: a query built without `with_files` looks
 * exactly like one built with it until a multi-file game is downloaded, and a
 * 401 that does not refresh looks exactly like a session that genuinely
 * expired. So `fetch` is replaced with a server whose answers this file writes,
 * and what is asserted is what RomMix *sent* as much as what it did with the
 * reply.
 *
 * The whole of `src/main/romm/` through its entry point, rather than one file
 * at a time: the transfer machinery and the checksum rules only ever run
 * because the client asked for a ROM, and driving them any other way would be
 * asserting against a call graph rather than against what a download does.
 *
 * Not covered here: anything that needs Electron. `startDevicePairing` reports
 * `app.getVersion()` to the server, which is a real call into a real Electron
 * app — see `scripts/test-resolve.mjs`.
 */

interface Sent {
  url: string
  method: string
  headers: Headers
  body: string | null
  /**
   * Whatever was going to abort the request, which is how a deadline is
   * visible from out here: `AbortSignal.timeout` is the only shape one takes.
   * See the deadline suite at the end of this file.
   */
  signal: AbortSignal | null
}

const real = globalThis.fetch
const scratches: string[] = []

afterEach(() => {
  globalThis.fetch = real
  for (const dir of scratches.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'rommix-romm-test-'))
  scratches.push(dir)
  return dir
}

/** A server that answers from `reply`, recording everything it was asked. */
function serve(reply: (sent: Sent, index: number) => Response): Sent[] {
  const sent: Sent[] = []
  globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
    const record: Sent = {
      url: String(input),
      method: init.method ?? 'GET',
      headers: new Headers(init.headers as Record<string, string> | undefined),
      body: typeof init.body === 'string' ? init.body : null,
      signal: init.signal ?? null
    }
    sent.push(record)
    return reply(record, sent.length - 1)
  }) as typeof globalThis.fetch
  return sent
}

/**
 * A response body that delivers some bytes and then loses the connection.
 *
 * The error comes on the pull *after* the chunk rather than beside it: a stream
 * that fails in the same turn it enqueues never hands the bytes over at all,
 * which is a connection that dropped before sending anything and not the case
 * these tests are about.
 */
function broken(prefix: string): ReadableStream {
  let delivered = false
  return new ReadableStream({
    async pull(controller) {
      if (delivered) {
        // A turn of the loop before the failure, so the chunk above is read,
        // written and counted first. Failing any sooner is a connection that
        // dropped before delivering anything, which resuming has no use for.
        await new Promise((resolve) => setTimeout(resolve, 20))
        controller.error(new Error('terminated'))
        return
      }
      delivered = true
      controller.enqueue(new TextEncoder().encode(prefix))
    }
  })
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

interface FakeCredentials {
  accessToken: string | null
  refreshToken: string | null
  clientToken: string | null
  deviceId: string | null
}

/** Only the parts of the store the client reads or writes. */
function fakeStore(credentials: Partial<FakeCredentials> = {}): {
  store: Store
  credentials: FakeCredentials
  cleared: () => boolean
} {
  const held: FakeCredentials = {
    accessToken: null,
    refreshToken: null,
    clientToken: null,
    deviceId: null,
    ...credentials
  }
  let cleared = false
  const store = {
    server: { baseUrl: 'https://romm.example' },
    settings: { deviceId: 'this-device', deviceName: 'RomMix on the sofa' },
    credentials: held,
    setCredentials(patch: Partial<FakeCredentials>) {
      Object.assign(held, patch)
    },
    clearCredentials() {
      cleared = true
      Object.assign(held, {
        accessToken: null,
        refreshToken: null,
        clientToken: null
      })
    }
  } as unknown as Store
  return { store, credentials: held, cleared: () => cleared }
}

describe('sending a request', () => {
  test('a client token is sent in preference to an access token', async () => {
    const { store } = fakeStore({ clientToken: 'rmm_client', accessToken: 'jwt' })
    const sent = serve(() => json({ id: 1 }))

    await new RommClient(store).me()

    assert.equal(sent[0].url, 'https://romm.example/api/users/me')
    assert.equal(sent[0].headers.get('authorization'), 'Bearer rmm_client')
  })

  test('no credentials at all means no Authorization header, not an empty one', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json([]))

    await new RommClient(store).platforms()

    assert.equal(sent[0].headers.has('authorization'), false)
  })

  test('a server that cannot be reached is named in the error', async () => {
    const { store } = fakeStore()
    globalThis.fetch = (() => Promise.reject(new Error('ECONNREFUSED'))) as typeof globalThis.fetch

    const failure = await new RommClient(store).me().then(
      () => null,
      (cause: RommError) => cause
    )
    assert.ok(failure instanceof RommError)
    assert.match(failure.message, /romm\.example/)
    assert.match(failure.message, /ECONNREFUSED/)
  })
})

describe('an expired access token', () => {
  test('is refreshed once and the request replayed with the new one', async () => {
    const { store, credentials } = fakeStore({ accessToken: 'stale', refreshToken: 'refresh-me' })
    const sent = serve((request, index) => {
      if (index === 0) return json({ detail: 'expired' }, 401)
      if (request.url.endsWith('/api/token')) {
        return json({ access_token: 'fresh', refresh_token: 'next', expires: 900 })
      }
      return json({ id: 7, username: 'player' })
    })

    const me = await new RommClient(store).me()

    assert.equal(me.username, 'player')
    assert.deepEqual(
      sent.map((request) => `${request.method} ${new URL(request.url).pathname}`),
      ['GET /api/users/me', 'POST /api/token', 'GET /api/users/me']
    )
    assert.equal(credentials.accessToken, 'fresh')
    assert.equal(credentials.refreshToken, 'next')
    // The replayed request carries the token the refresh just produced, which
    // is the whole point of refreshing.
    assert.equal(sent[2].headers.get('authorization'), 'Bearer fresh')
  })

  test('with no refresh token to use, the 401 is simply reported', async () => {
    const { store } = fakeStore({ accessToken: 'stale' })
    const sent = serve(() => json({ detail: 'expired' }, 401))

    const failure = await new RommClient(store).me().then(
      () => null,
      (cause: RommError) => cause
    )
    assert.equal(failure?.status, 401)
    assert.equal(sent.length, 1)
  })

  test('a refresh the server refuses clears the credentials rather than leaving them', async () => {
    const { store, cleared } = fakeStore({ accessToken: 'stale', refreshToken: 'revoked' })
    serve((request) => (request.url.endsWith('/api/token') ? json({}, 401) : json({}, 401)))

    const failure = await new RommClient(store).me().then(
      () => null,
      (cause: RommError) => cause
    )
    assert.equal(failure?.status, 401)
    assert.equal(cleared(), true)
  })

  test('a refresh that nothing answered keeps the credentials', async () => {
    /**
     * The branch one `if` away from the one above, and the opposite answer.
     *
     * A server that refused the refresh has revoked the session, and clearing
     * is right. A server that did not answer has said nothing at all — the
     * handheld walked out of range mid-refresh — and signing the user out of a
     * perfectly good session over a dropped connection means typing a password
     * back in on a television. Going through the request layer is what draws
     * the line: it raises `UnreachableError` before the refusal branch is ever
     * reached.
     */
    const { store, cleared, credentials } = fakeStore({
      accessToken: 'stale',
      refreshToken: 'still-good'
    })
    let asked = 0
    globalThis.fetch = (() => {
      asked += 1
      return asked === 1
        ? Promise.resolve(json({ detail: 'expired' }, 401))
        : Promise.reject(new Error('ECONNREFUSED'))
    }) as typeof globalThis.fetch

    await assert.rejects(() => new RommClient(store).me())
    assert.equal(cleared(), false)
    assert.equal(credentials.refreshToken, 'still-good')
  })

  test('several 401s at once cost one refresh between them', async () => {
    // `refreshInFlight` is what stops three parallel calls each spending the
    // one-shot refresh token — the second and third would be handed a token
    // the server had already rotated away.
    const { store } = fakeStore({ accessToken: 'stale', refreshToken: 'refresh-me' })
    let refreshes = 0
    const seen = new Set<string>()
    globalThis.fetch = ((input: string) => {
      const url = String(input)
      if (url.endsWith('/api/token')) {
        refreshes += 1
        return Promise.resolve(json({ access_token: 'fresh', refresh_token: 'next', expires: 900 }))
      }
      // 401 the first time each path is asked, and answer it after the refresh.
      if (!seen.has(url)) {
        seen.add(url)
        return Promise.resolve(json({ detail: 'expired' }, 401))
      }
      return Promise.resolve(json([]))
    }) as typeof globalThis.fetch

    const client = new RommClient(store)
    await Promise.all([client.platforms(), client.collections(), client.firmware()])

    assert.equal(refreshes, 1)
  })
})

describe('turning a failed response into a message', () => {
  test("the body's detail is what the user is told", async () => {
    const { store } = fakeStore()
    serve(() => json({ detail: 'platform 12 does not exist' }, 404))

    const failure = await new RommClient(store).platforms().then(
      () => null,
      (cause: RommError) => cause
    )
    assert.equal(failure?.status, 404)
    assert.match(failure?.message ?? '', /platform 12 does not exist/)
  })

  test('a detail that is not a string is still shown rather than dropped', async () => {
    const { store } = fakeStore()
    serve(() => json({ detail: [{ msg: 'field required' }] }, 422))

    const failure = await new RommClient(store).platforms().then(
      () => null,
      (cause: RommError) => cause
    )
    assert.match(failure?.message ?? '', /field required/)
  })

  test('a body that is not JSON at all falls back to the status text', async () => {
    const { store } = fakeStore()
    serve(() => new Response('<html>gateway</html>', { status: 502, statusText: 'Bad Gateway' }))

    const failure = await new RommClient(store).platforms().then(
      () => null,
      (cause: RommError) => cause
    )
    assert.equal(failure?.status, 502)
    assert.match(failure?.message ?? '', /Bad Gateway/)
  })

  test('403 is reported as a permission problem, which is what it means here', async () => {
    const { store } = fakeStore({ clientToken: 'narrow' })
    serve(() => json({ detail: 'missing scope collections.write' }, 403))

    const failure = await new RommClient(store).platforms().then(
      () => null,
      (cause: RommError) => cause
    )
    assert.equal(failure?.status, 403)
    assert.match(failure?.message ?? '', /collections\.write/)
  })

  test('a request that could not be sent says why, not only that fetch failed', async () => {
    // How undici reports a name the resolver does not know: the outer error
    // is the same for every failure to send, and the fault is named only on
    // `cause`.
    const { store } = fakeStore()
    const unknown = Object.assign(new Error('getaddrinfo ENOTFOUND games.example'), {
      code: 'ENOTFOUND'
    })
    globalThis.fetch = (() =>
      Promise.reject(new TypeError('fetch failed', { cause: unknown }))) as typeof fetch

    const failure = await new RommClient(store).heartbeat('https://games.example').then(
      () => null,
      (cause: RommError) => cause
    )
    assert.ok(failure instanceof UnreachableError)
    assert.match(failure.message, /getaddrinfo ENOTFOUND games\.example/)
  })

  test('and a cause that is not an Error is shown as it is', () => {
    assert.equal(
      sendFailure(new TypeError('fetch failed', { cause: 'socket hang up' })),
      'fetch failed'
    )
    assert.equal(sendFailure('socket hang up'), 'socket hang up')
  })

  test('and a refusal with no message of its own is named by its code', () => {
    const refused = Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' })
    assert.equal(
      sendFailure(new TypeError('fetch failed', { cause: refused })),
      'fetch failed (ECONNREFUSED)'
    )
  })
})

describe('signing in', () => {
  test('a password grant asks for every scope RomMix needs and stores the pair', async () => {
    const { store, credentials } = fakeStore()
    const sent = serve(() => json({ access_token: 'jwt', refresh_token: 'again', expires: 60 }))

    await new RommClient(store).loginWithPassword('player', 'hunter2')

    const body = new URLSearchParams(sent[0].body ?? '')
    assert.equal(body.get('grant_type'), 'password')
    assert.equal(body.get('username'), 'player')
    assert.match(body.get('scope') ?? '', /roms\.read/)
    assert.match(body.get('scope') ?? '', /collections\.write/)
    assert.equal(credentials.accessToken, 'jwt')
    assert.equal(credentials.refreshToken, 'again')
    assert.equal(credentials.clientToken, null)
  })

  test('a refused password says the credentials were wrong, not that the session expired', async () => {
    const { store } = fakeStore()
    serve(() => json({ detail: 'incorrect' }, 401))

    const failure = await new RommClient(store).loginWithPassword('player', 'wrong').then(
      () => null,
      (cause: RommError) => cause
    )
    assert.equal(failure?.status, 401)
    assert.match(failure?.message ?? '', /password/i)
  })

  test('a client token typed in replaces whatever session was there', async () => {
    const { store, credentials } = fakeStore({ accessToken: 'jwt', refreshToken: 'again' })

    new RommClient(store).setClientToken('  rmm_pasted  ')

    assert.equal(credentials.clientToken, 'rmm_pasted')
    assert.equal(credentials.accessToken, null)
    assert.equal(credentials.refreshToken, null)
  })
})

describe('device pairing', () => {
  test('the codes RomM answers with are not approval yet', async () => {
    const { store, credentials } = fakeStore()
    for (const status of [400, 401, 428]) {
      serve(() => json({ detail: 'authorization_pending' }, status))
      assert.equal(await new RommClient(store).pollDevicePairing('device-code'), false)
      assert.equal(credentials.clientToken, null)
    }
  })

  test('approval stores the client token and the device it was issued to', async () => {
    const { store, credentials } = fakeStore()
    serve(() =>
      json({ access_token: 'rmm_paired', device_id: 'romm-device-9', expires_at: null, scopes: [] })
    )

    assert.equal(await new RommClient(store).pollDevicePairing('device-code'), true)
    assert.equal(credentials.clientToken, 'rmm_paired')
    assert.equal(credentials.deviceId, 'romm-device-9')
  })

  test('anything else is a failure rather than another round of polling', async () => {
    const { store } = fakeStore()
    serve(() => json({ detail: 'no such device' }, 500))

    await assert.rejects(() => new RommClient(store).pollDevicePairing('device-code'), RommError)
  })
})

describe('the library', () => {
  test('a heartbeat reports the version, and says nothing when the server does not', async () => {
    const { store } = fakeStore()
    serve(() => json({ SYSTEM: { VERSION: '5.1.0' } }))
    assert.deepEqual(await new RommClient(store).heartbeat(), { version: '5.1.0' })

    serve(() => json({}))
    assert.deepEqual(await new RommClient(store).heartbeat(), { version: null })
  })

  test('a server keeps saves as channels only when its heartbeat says so', async () => {
    const { store } = fakeStore()
    serve(() => json({ SYSTEM: { VERSION: '5.4.0' } }))
    assert.equal(await new RommClient(store).supportsChannels(), false)

    serve(() => json({ SYSTEM: { VERSION: '5.4.0' }, SAVE_SYNC: {} }))
    assert.equal(await new RommClient(store).supportsChannels(), false)

    serve(() => json({ SAVE_SYNC: { SNAPSHOT_RETENTION: 10 } }))
    assert.equal(await new RommClient(store).supportsChannels(), true)
  })

  test('a heartbeat that fails reads as no channels, and is asked again next time', async () => {
    const { store } = fakeStore()
    const client = new RommClient(store)
    serve(() => new Response('down', { status: 503 }))
    assert.equal(await client.supportsChannels(), false)

    serve(() => json({ SAVE_SYNC: { SNAPSHOT_RETENTION: 10 } }))
    assert.equal(await client.supportsChannels(), true)
  })

  test('a server older than this build has a schema for is turned away', async () => {
    const { store } = fakeStore()
    serve(() => json({ SYSTEM: { VERSION: '4.9.0' } }))

    // Its own type, and not an outage: nothing is fixed by waiting, and a
    // status that said offline would draw the saved library over the one
    // sentence saying what to do.
    await assert.rejects(() => new RommClient(store).heartbeat(), UnsupportedServerError)
  })

  test('a server that names no version is let through', async () => {
    // Nothing can be proved about it, and an application that will not open is
    // a worse answer than one that reads a field its server never sent.
    const { store } = fakeStore()
    serve(() => json({}))

    assert.deepEqual(await new RommClient(store).heartbeat(), { version: null })
  })

  test('and neither is a server whose version is not a number', async () => {
    // RomM's own development builds report `development`, which every
    // comparison below reads as zero — and a build newer than any release was
    // turned away as older than the oldest supported one.
    const { store } = fakeStore()
    serve(() => json({ SYSTEM: { VERSION: 'development' } }))

    assert.deepEqual(await new RommClient(store).heartbeat(), { version: 'development' })
  })

  test('a heartbeat can probe a server that is not the configured one', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({ SYSTEM: { VERSION: '5.0.0' } }))

    await new RommClient(store).heartbeat('https://other.example')

    assert.equal(sent[0].url, 'https://other.example/api/heartbeat')
  })

  test('a listing always asks for the files, whatever else it asks for', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({ items: [], total: 0, limit: 60, offset: 0 }))

    await new RommClient(store).roms({ search_term: 'sonic', platform_ids: [3, 4], offset: 60 })

    const query = new URL(sent[0].url).searchParams
    assert.equal(query.get('with_files'), 'true')
    assert.equal(query.get('search_term'), 'sonic')
    assert.deepEqual(query.getAll('platform_ids'), ['3', '4'])
    assert.equal(query.get('offset'), '60')
    // Unasked-for parameters still have to be sent: RomM's own defaults are not
    // the ones the grid is drawn from.
    assert.equal(query.get('order_by'), 'name')
    assert.equal(query.get('order_dir'), 'asc')
    assert.equal(query.get('limit'), '60')
  })

  test('a server with no virtual collections endpoint has no virtual collections', async () => {
    const { store } = fakeStore()
    serve(() => json({ detail: 'Not Found' }, 404))

    assert.deepEqual(await new RommClient(store).virtualCollections(), [])
  })

  test('a virtual collections call that fails any other way is not swallowed', async () => {
    const { store } = fakeStore()
    serve(() => json({ detail: 'type is required' }, 422))

    await assert.rejects(() => new RommClient(store).virtualCollections(), RommError)
  })
})

describe('favourites', () => {
  const shelf = {
    id: 4,
    name: 'Favorites',
    is_favorite: true,
    rom_ids: [11],
    rom_count: 1
  }

  test('a game is favourite when it is in the collection RomM marks as such', async () => {
    const { store } = fakeStore()
    serve(() => json([{ ...shelf, is_favorite: false, rom_ids: [11] }, shelf]))

    assert.equal(await new RommClient(store).isFavourite(11), true)
    serve(() => json([shelf]))
    assert.equal(await new RommClient(store).isFavourite(99), false)
  })

  test('unfavouriting with no favourites collection creates nothing', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json([]))

    assert.equal(await new RommClient(store).setFavourite(11, false), false)
    assert.equal(sent.length, 1)
  })

  test('the first favourite makes the collection, then adds the game to it', async () => {
    const { store } = fakeStore()
    const sent = serve((request) => {
      if (request.method === 'GET') return json([])
      if (new URL(request.url).pathname === '/api/collections') return json({ ...shelf, id: 12 })
      return json({})
    })

    assert.equal(await new RommClient(store).setFavourite(11, true), true)
    assert.deepEqual(
      sent.map((request) => `${request.method} ${new URL(request.url).pathname}`),
      ['GET /api/collections', 'POST /api/collections', 'POST /api/collections/12/roms']
    )
    // The flag, not the name, is what makes it the favourites: RomM stores
    // `is_favorite` as the create call gives it.
    assert.equal(new URL(sent[1].url).searchParams.get('is_favorite'), 'true')
  })

  test('taking a game off a shelf is the same call the other way round', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({}))

    await new RommClient(store).setCollectionMembership(4, 11, false)

    assert.equal(sent[0].method, 'DELETE')
    assert.equal(sent[0].body, JSON.stringify({ rom_ids: [11] }))
  })
})

describe('how far through a game', () => {
  test('setting the progress sends only that field', async () => {
    const { store } = fakeStore({ clientToken: 'rmm_token' })
    const sent = serve(() => new Response(null, { status: 200 }))

    await new RommClient(store).setStatus(7, 'finished')

    assert.equal(sent[0].method, 'PUT')
    assert.match(sent[0].url, /\/api\/roms\/7\/props$/)
    // Only the status: the endpoint leaves out what it is not sent, so a rating
    // or a backlog flag set in RomM's own interface survives this.
    assert.deepEqual(JSON.parse(sent[0].body ?? '{}'), { status: 'finished' })
  })

  test('clearing it is a status of null, not an absent one', async () => {
    const { store } = fakeStore({ clientToken: 'rmm_token' })
    const sent = serve(() => new Response(null, { status: 200 }))

    await new RommClient(store).setStatus(7, null)

    assert.deepEqual(JSON.parse(sent[0].body ?? '{}'), { status: null })
  })

  test('a server that refuses it says so', async () => {
    const { store } = fakeStore({ clientToken: 'rmm_token' })
    serve(() => new Response(JSON.stringify({ detail: 'nope' }), { status: 403 }))

    await assert.rejects(new RommClient(store).setStatus(7, 'retired'), RommError)
  })
})

describe('saves and states', () => {
  test('deleting none of them asks the server nothing at all', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({}))

    await new RommClient(store).deleteSaves([])
    await new RommClient(store).deleteStates([])

    assert.equal(sent.length, 0)
  })

  test('deleting several is one call carrying the list', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({}))

    await new RommClient(store).deleteSaves([1, 2])
    await new RommClient(store).deleteStates([3])

    assert.deepEqual(
      sent.map((request) => request.body),
      [JSON.stringify({ saves: [1, 2] }), JSON.stringify({ states: [3] })]
    )
  })

  test('a save is fetched to the path it was asked for', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'game.srm')
    serve(() => new Response('save bytes'))

    await new RommClient(store).downloadSave(3, destination)

    assert.equal(readFileSync(destination, 'utf8'), 'save bytes')
  })
})

describe('downloading a ROM', () => {
  const rom = { id: 5, fs_name: 'Sonic (USA).md', fs_size_bytes: 10 } as RommRom

  test('it lands under its final name only once it is whole', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    const seen: number[] = []
    serve(() => new Response('0123456789'))

    await new RommClient(store).downloadRom(
      rom,
      destination,
      (progress) => seen.push(progress.received),
      new AbortController().signal
    )

    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
    assert.equal(existsSync(`${destination}.part`), false)
    assert.deepEqual(seen, [10])
  })

  test('a transfer that breaks is picked up where it stopped, not started again', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    const seen: number[] = []
    const sent = serve((_request, index) =>
      index === 0
        ? // Half the ROM, then the connection dies — which is what a proxy in
          // front of RomM capping a response looks like from here.
          new Response(broken('01234'))
        : new Response('56789', { status: 206 })
    )

    await new RommClient(store).downloadRom(
      rom,
      destination,
      (progress) => seen.push(progress.received),
      new AbortController().signal
    )

    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
    assert.equal(sent[1].headers.get('range'), 'bytes=5-')
    // Progress never goes backwards past what is on disk, and ends at the whole
    // ROM rather than at what the second leg carried.
    assert.equal(seen.at(-1), 10)
  })

  test('a part-file with nothing left to fetch is finished rather than asked for again', async () => {
    /**
     * RomMix can be stopped between the last byte and the rename — `verify` is
     * minutes of hashing on a large ROM, with the queue's record still in
     * place — so the next start resumes a `.part` that is already whole.
     *
     * Asking for `bytes=10-` on a ten-byte file is an unsatisfiable range, and
     * a server answering 416 is refusing rather than failing: the row goes back
     * to paused carrying no error, and every press of Resume repeats it. So the
     * request is not made at all.
     */
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    writeFileSync(`${destination}.part`, '0123456789')
    const seen: number[] = []
    const sent = serve(() => new Response('should never be asked for', { status: 416 }))

    await new RommClient(store).downloadRom(
      rom,
      destination,
      (progress) => seen.push(progress.received),
      new AbortController().signal,
      // What the queue passes for a row it has a record of. Without it the
      // part-file is of unknown provenance and is thrown away instead.
      { resume: true }
    )

    assert.deepEqual(sent, [], 'the server was asked for a file that was already on disk')
    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
    assert.equal(existsSync(`${destination}.part`), false)
    assert.equal(seen.at(-1), 10)
  })

  test('a server that ignores the range starts the ROM again rather than doubling it', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    serve((_request, index) =>
      index === 0
        ? new Response(broken('01234'))
        : // 200, not 206: the whole file again, from a server that does not do
          // ranges. Appending it to what is on disk is the corruption this
          // guards against.
          new Response('0123456789')
    )

    await new RommClient(store).downloadRom(
      rom,
      destination,
      () => undefined,
      new AbortController().signal
    )

    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
  })

  test('a transfer that keeps breaking is a failure, and leaves what arrived', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    const sent = serve(() => new Response(broken('01')))

    const failure = await new RommClient(store)
      .downloadRom(rom, destination, () => undefined, new AbortController().signal)
      .then(
        () => null,
        (cause: Error) => cause
      )

    assert.ok(failure instanceof RommError)
    // Not `terminated`, which is what the network layer calls it and what the
    // screen used to show.
    assert.match(failure.message, /RomM/)
    assert.equal(existsSync(destination), false)
    // Kept, not deleted: whether a part-downloaded ROM is worth keeping is the
    // queue's decision — see `DownloadManager.keepPartial`.
    assert.equal(readFileSync(`${destination}.part`, 'utf8'), '01')
    // Tried again rather than given up on at the first break.
    assert.ok(sent.length > 1)
  })

  test('a cancelled transfer is not picked up again', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    const controller = new AbortController()
    const sent = serve(() => {
      controller.abort()
      return new Response(broken('01'))
    })

    await assert.rejects(() =>
      new RommClient(store).downloadRom(rom, destination, () => undefined, controller.signal)
    )
    assert.equal(sent.length, 1)
  })

  test('a ROM left half-downloaded by an earlier attempt is never appended to', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    // A `.part` from some previous run, which nothing has vouched for.
    writeFileSync(`${destination}.part`, 'from another download')
    serve(() => new Response('0123456789'))

    await new RommClient(store).downloadRom(
      rom,
      destination,
      () => undefined,
      new AbortController().signal
    )

    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
  })

  test('a partial the caller vouches for is continued rather than fetched again', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    writeFileSync(`${destination}.part`, '01234')
    const seen: number[] = []
    const sent = serve(() => new Response('56789', { status: 206 }))

    await new RommClient(store).downloadRom(
      rom,
      destination,
      (progress) => seen.push(progress.received),
      new AbortController().signal,
      { resume: true }
    )

    assert.equal(sent[0].headers.get('range'), 'bytes=5-')
    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
    // The bar starts from what is already there rather than from zero.
    assert.equal(seen[0], 5)
  })

  test('a response with no body is a failure, not an empty ROM', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    serve(() => new Response(null, { status: 204 }))

    await assert.rejects(
      () =>
        new RommClient(store).downloadRom(
          rom,
          destination,
          () => undefined,
          new AbortController().signal
        ),
      RommError
    )
  })
})

describe('checking what arrived against what RomM holds', () => {
  /** The same game, with the digest RomM recorded for it. */
  const hashed = (fields: Partial<RommRom> = {}): RommRom =>
    ({
      id: 5,
      fs_name: 'Sonic (USA).md',
      fs_extension: 'md',
      fs_size_bytes: 10,
      md5_hash: '781e5e245d69b566979b86e28d23f2c7',
      files: [{ file_name: 'Sonic (USA).md' }],
      ...fields
    }) as RommRom

  test('a ROM that hashes to what RomM recorded is kept', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    serve(() => new Response('0123456789'))

    await new RommClient(store).downloadRom(
      hashed(),
      destination,
      () => undefined,
      new AbortController().signal
    )

    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
  })

  test('a ROM that does not is thrown away rather than installed', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    // The right length and the wrong bytes, which is what a file replaced on
    // the server between two halves of one transfer leaves behind.
    serve(() => new Response('9876543210'))

    await assert.rejects(
      new RommClient(store).downloadRom(
        hashed(),
        destination,
        () => undefined,
        new AbortController().signal
      ),
      RommError
    )

    // Neither the game nor anything to resume it from: appending to bytes
    // already known to be wrong could only ever produce the same file again.
    assert.equal(existsSync(destination), false)
    assert.equal(existsSync(`${destination}.part`), false)
  })

  test('the bytes are judged whole, however many transfers carried them', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sonic.md')
    serve((_request, index) =>
      index === 0 ? new Response(broken('01234')) : new Response('56789', { status: 206 })
    )

    await new RommClient(store).downloadRom(
      hashed(),
      destination,
      () => undefined,
      new AbortController().signal
    )

    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
  })

  test('each file of a game fetched one by one is judged on its own hash', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sky.dsk')
    serve(() => new Response('0123456789'))

    await new RommClient(store).downloadRomFile(
      {
        id: 841,
        rom_id: 139,
        file_name: 'sky.dsk',
        file_size_bytes: 10,
        md5_hash: '781e5e245d69b566979b86e28d23f2c7'
      } as RommRomFile,
      destination,
      () => undefined,
      new AbortController().signal
    )

    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
  })

  test('a file of a game that does not match is thrown away like any other', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'sky.dsk')
    serve(() => new Response('9876543210'))

    await assert.rejects(
      new RommClient(store).downloadRomFile(
        {
          id: 841,
          rom_id: 139,
          file_name: 'sky.dsk',
          file_size_bytes: 10,
          md5_hash: '781e5e245d69b566979b86e28d23f2c7'
        } as RommRomFile,
        destination,
        () => undefined,
        new AbortController().signal
      ),
      RommError
    )

    assert.equal(existsSync(destination), false)
    assert.equal(existsSync(`${destination}.part`), false)
  })

  test('a zipped file of a game is judged by the game inside the zip', async () => {
    const { store } = fakeStore()
    // What RomM records for an archive is the hash of its contents, while its
    // content endpoint serves the archive: holding the transfer to the digest
    // refused every zipped game in the library. See issue #61.
    const source = join(scratch(), 'source')
    mkdirSync(source, { recursive: true })
    writeFileSync(join(source, 'Adventure Island (USA).nes'), '0123456789')
    const zipped = join(scratch(), 'game.zip')
    await zipDirectory(source, zipped)
    const served = readFileSync(zipped)
    serve(() => new Response(served))
    const destination = join(scratch(), 'Adventure Island (USA).zip')

    await new RommClient(store).downloadRomFile(
      {
        id: 843,
        rom_id: 13074,
        file_name: 'Adventure Island (USA).zip',
        file_size_bytes: served.length,
        md5_hash: '781e5e245d69b566979b86e28d23f2c7'
      } as RommRomFile,
      destination,
      () => undefined,
      new AbortController().signal
    )

    // The archive itself, kept as it arrived: the check read inside it.
    assert.deepEqual(readFileSync(destination), served)
  })

  test('a zipped file holding something else is thrown away like any other', async () => {
    const { store } = fakeStore()
    const source = join(scratch(), 'source')
    mkdirSync(source, { recursive: true })
    writeFileSync(join(source, 'Adventure Island (USA).nes'), '9876543210')
    const zipped = join(scratch(), 'game.zip')
    await zipDirectory(source, zipped)
    serve(() => new Response(readFileSync(zipped)))
    const destination = join(scratch(), 'Adventure Island (USA).zip')

    await assert.rejects(
      new RommClient(store).downloadRomFile(
        {
          id: 843,
          rom_id: 13074,
          file_name: 'Adventure Island (USA).zip',
          file_size_bytes: 10,
          md5_hash: '781e5e245d69b566979b86e28d23f2c7'
        } as RommRomFile,
        destination,
        () => undefined,
        new AbortController().signal
      ),
      RommError
    )

    assert.equal(existsSync(destination), false)
    assert.equal(existsSync(`${destination}.part`), false)
  })

  test('a zip of several files is judged by its largest member', async () => {
    const { store } = fakeStore()
    const source = join(scratch(), 'source')
    mkdirSync(source, { recursive: true })
    writeFileSync(join(source, 'small.txt'), 'x')
    writeFileSync(join(source, 'big.nes'), '0123456789abcdef')
    const zipped = join(scratch(), 'game.zip')
    await zipDirectory(source, zipped)
    const served = readFileSync(zipped)
    serve(() => new Response(served))
    const destination = join(scratch(), 'game.zip')

    await new RommClient(store).downloadRomFile(
      {
        id: 844,
        rom_id: 140,
        file_name: 'game.zip',
        file_size_bytes: served.length,
        md5_hash: '4032af8d61035123906e58e067140cc5'
      } as RommRomFile,
      destination,
      () => undefined,
      new AbortController().signal
    )

    assert.deepEqual(readFileSync(destination), served)
  })

  for (const [name, head] of [
    ['game.7z', '377abcaf271c'],
    ['game.gz', '1f8b'],
    ['game.bz2', '425a68'],
    ['game.tar', `${'00'.repeat(257)}7573746172`]
  ]) {
    test(`${name}, which RomMix cannot read, is taken as it arrives`, async () => {
      const { store } = fakeStore()
      const destination = join(scratch(), name)
      const served = Buffer.concat([Buffer.from(head, 'hex'), Buffer.from('the rest of it')])
      serve(() => new Response(served))

      await new RommClient(store).downloadRomFile(
        {
          id: 845,
          rom_id: 141,
          file_name: name,
          file_size_bytes: served.length,
          md5_hash: '781e5e245d69b566979b86e28d23f2c7'
        } as RommRomFile,
        destination,
        () => undefined,
        new AbortController().signal
      )

      assert.deepEqual(readFileSync(destination), served)
    })
  }

  test('an archive by name alone is judged like any other file', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'game.7z')
    serve(() => new Response('a page from a proxy'))

    await assert.rejects(
      new RommClient(store).downloadRomFile(
        {
          id: 846,
          rom_id: 141,
          file_name: 'game.7z',
          file_size_bytes: 19,
          md5_hash: '781e5e245d69b566979b86e28d23f2c7'
        } as RommRomFile,
        destination,
        () => undefined,
        new AbortController().signal
      ),
      RommError
    )

    assert.equal(existsSync(destination), false)
  })

  test('a zip is not read into for a digest that only describes the file', async () => {
    const source = join(scratch(), 'source')
    mkdirSync(source, { recursive: true })
    writeFileSync(join(source, 'game.nes'), '0123456789')
    const zipped = join(scratch(), 'save.zip')
    await zipDirectory(source, zipped)
    const checksum = { algorithm: 'md5', expected: '781e5e245d69b566979b86e28d23f2c7' } as const

    assert.equal((await judge(zipped, checksum)).verdict, 'differs')
    assert.equal((await judge(zipped, { ...checksum, mayBeContents: true })).verdict, 'matches')
  })

  test('a ROM RomM holds archived is not judged against the hash of its contents', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'advance-wars.zip')
    // The zip, which is what the content endpoint serves — and never what the
    // hash on the ROM describes: RomM opens the archive and records what it
    // found inside. Checked, every archived game in the library was refused.
    serve(() => new Response('the zip around it'))

    await new RommClient(store).downloadRom(
      hashed({ fs_name: 'Advance Wars (Europe).zip', fs_extension: 'zip' }),
      destination,
      () => undefined,
      new AbortController().signal
    )

    assert.equal(readFileSync(destination, 'utf8'), 'the zip around it')
  })

  test('an archive is recognised by its whole ending, not by its last dot', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'game.tar.gz')
    serve(() => new Response('the tarball around it'))

    await new RommClient(store).downloadRom(
      hashed({ fs_name: 'Game (Europe).tar.gz', fs_extension: 'gz' }),
      destination,
      () => undefined,
      new AbortController().signal
    )

    assert.equal(readFileSync(destination, 'utf8'), 'the tarball around it')
  })

  test('the game unpacked out of an archive is held to the hash instead', async () => {
    const { store } = fakeStore()
    const unpacked = join(scratch(), 'Advance Wars (Europe).gba')
    writeFileSync(unpacked, '0123456789')

    await new RommClient(store).verifyUnpacked(
      hashed({ fs_name: 'Advance Wars (Europe).zip', fs_extension: 'zip' }),
      unpacked
    )

    assert.equal(existsSync(unpacked), true)
  })

  test('a game unpacked out of an archive that is not the one RomM holds goes', async () => {
    const { store } = fakeStore()
    const unpacked = join(scratch(), 'Advance Wars (Europe).gba')
    writeFileSync(unpacked, '9876543210')

    await assert.rejects(
      new RommClient(store).verifyUnpacked(
        hashed({ fs_name: 'Advance Wars (Europe).zip', fs_extension: 'zip' }),
        unpacked
      ),
      RommError
    )

    // Under the name an emulator would load it by, so it cannot be left there.
    assert.equal(existsSync(unpacked), false)
  })

  test('a game that arrived as a plain file is not hashed a second time', async () => {
    const { store } = fakeStore()
    const installed = join(scratch(), 'Sonic (USA).md')
    // Checked on the way in, against the bytes RomM served. Nothing here.
    writeFileSync(installed, 'whatever ended up here')

    await new RommClient(store).verifyUnpacked(hashed(), installed)

    assert.equal(existsSync(installed), true)
  })

  test('an archive that held more than the game is left to its files', async () => {
    const { store } = fakeStore()
    const unpacked = join(scratch(), 'disc1.bin')
    writeFileSync(unpacked, '9876543210')

    // RomM hashes such an archive by running every member through one digest in
    // path order, which is not a figure RomMix can arrive at.
    await new RommClient(store).verifyUnpacked(
      hashed({
        fs_name: 'Final Fantasy VII (Europe).zip',
        fs_extension: 'zip',
        has_multiple_files: true
      }),
      unpacked
    )

    assert.equal(existsSync(unpacked), true)
  })

  test('a game of several files is not judged against a hash of one of them', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'ff7.zip')
    // The archive RomM builds for the request is not what any of these describe.
    serve(() => new Response('not the same bytes at all'))

    await new RommClient(store).downloadRom(
      hashed({ has_multiple_files: true, fs_size_bytes: 25 }),
      destination,
      () => undefined,
      new AbortController().signal
    )

    assert.equal(existsSync(destination), true)
  })

  test('a BIOS file that is not the one on the server is not left in place', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'scph5501.bin')
    serve(() => new Response('9876543210'))

    await assert.rejects(
      new RommClient(store).downloadFirmware(
        {
          id: 3,
          file_name: 'scph5501.bin',
          md5_hash: '781e5e245d69b566979b86e28d23f2c7'
        } as RommFirmware,
        destination
      ),
      RommError
    )

    assert.equal(existsSync(destination), false)
    assert.equal(existsSync(`${destination}.part`), false)
  })

  test('the BIOS already installed survives a replacement that is refused', async () => {
    // Checking in place would mean the refused copy had overwritten a working
    // BIOS on its way to being thrown away, leaving the emulator with none —
    // off a button that offered to install one.
    const { store } = fakeStore()
    const destination = join(scratch(), 'scph5501.bin')
    writeFileSync(destination, 'the one that works')
    serve(() => new Response('9876543210'))

    await assert.rejects(
      new RommClient(store).downloadFirmware(
        {
          id: 3,
          file_name: 'scph5501.bin',
          md5_hash: '781e5e245d69b566979b86e28d23f2c7'
        } as RommFirmware,
        destination
      ),
      RommError
    )

    assert.equal(readFileSync(destination, 'utf8'), 'the one that works')
  })

  test('a BIOS RomM has not scanned is installed rather than refused', async () => {
    // A check that cannot be made is not a failure: RomM records no digest for
    // firmware it has not scanned, and refusing would leave the emulator with
    // no BIOS at all.
    const { store } = fakeStore()
    const destination = join(scratch(), 'scph5501.bin')
    serve(() => new Response('0123456789'))

    await new RommClient(store).downloadFirmware(
      { id: 3, file_name: 'scph5501.bin', md5_hash: null } as RommFirmware,
      destination
    )

    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
    assert.equal(existsSync(`${destination}.part`), false)
  })
})

describe('what is being played', () => {
  test('starting a session says so, and only that', async () => {
    const { store } = fakeStore({ clientToken: 'rmm_token' })
    const sent = serve(() => new Response(null, { status: 200 }))

    await new RommClient(store).setNowPlaying(7, true)

    assert.equal(sent[0].method, 'PUT')
    assert.match(sent[0].url, /\/api\/roms\/7\/props$/)
    assert.deepEqual(JSON.parse(sent[0].body ?? '{}'), { now_playing: true })
  })

  test('ending one lowers the flag, which nothing on the server does', async () => {
    const { store } = fakeStore({ clientToken: 'rmm_token' })
    const sent = serve(() => new Response(null, { status: 200 }))

    await new RommClient(store).setNowPlaying(7, false)

    assert.deepEqual(JSON.parse(sent[0].body ?? '{}'), { now_playing: false })
  })

  test('a server that will not take it never fails the launch it belongs to', async () => {
    const { store } = fakeStore({ clientToken: 'rmm_token' })
    serve(() => json({ detail: 'no' }, 403))

    await new RommClient(store).setNowPlaying(7, true)
  })
})

describe('reporting play time', () => {
  test('a session too short to mean anything is not reported', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({}))

    await new RommClient(store).reportPlaySession(5, new Date(), 2)

    assert.equal(sent.length, 0)
  })

  test('a session that counts is sent with the device that played it', async () => {
    const { store } = fakeStore({ deviceId: 'romm-device-9' })
    const sent = serve(() => json({}))
    const startedAt = new Date('2026-08-01T20:00:00.000Z')

    await new RommClient(store).reportPlaySession(5, startedAt, 600)

    const body = JSON.parse(sent[0].body ?? '{}') as {
      device_id: string
      sessions: { rom_id: number; start_time: string; end_time: string; duration_ms: number }[]
    }
    assert.equal(body.device_id, 'romm-device-9')
    // The duration as well as the window: RomM refuses an entry without it, and
    // refuses it with a 422 nobody sees.
    assert.deepEqual(body.sessions, [
      {
        rom_id: 5,
        start_time: '2026-08-01T20:00:00.000Z',
        end_time: '2026-08-01T20:10:00.000Z',
        duration_ms: 600000
      }
    ])
  })

  test('a server that will not take it never fails the launch it belongs to', async () => {
    const { store } = fakeStore()
    serve(() => json({ detail: 'no' }, 500))

    await new RommClient(store).reportPlaySession(5, new Date(), 600)
  })
})

describe('RetroAchievements', () => {
  test('the refresh names the user whose progress is being fetched', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({}))

    await new RommClient(store).refreshAchievements(7)

    assert.equal(sent[0].method, 'POST')
    assert.ok(sent[0].url.endsWith('/api/users/7/ra/refresh'), `it asked ${sent[0].url}`)
  })

  test('and a server that refuses says so, for the caller to shrug off', async () => {
    // The caller is a session that has already happened — see the handler in
    // `ipc/game.ts`, which logs this and carries on. What must not happen is
    // the refusal passing for success, which would be a screen quietly one
    // session out of date for ever.
    const { store } = fakeStore()
    serve(() => json({ detail: 'no' }, 500))

    await assert.rejects(() => new RommClient(store).refreshAchievements(7))
  })
})

describe('asking the server what it can do before a transfer', () => {
  const multi = {
    id: 5,
    fs_name: 'Castlevania',
    files: [
      { id: 11, rom_id: 5, file_name: 'disc.cue' },
      { id: 12, rom_id: 5, file_name: 'disc.bin' }
    ]
  } as unknown as RommRom

  test('a 206 to a one-byte range means file-by-file, resumable', async () => {
    const { store } = fakeStore()
    const sent = serve(() => new Response('0', { status: 206 }))

    const answer = await new RommClient(store).fileTransfers(multi)

    assert.deepEqual(answer, { available: true, resumable: true })
    // The *file's* id, not the game's: that endpoint serves an ordinary file on
    // the server's disk, which is the whole reason these are fetched one by one.
    assert.match(sent[0].url, /\/api\/roms\/11\/files\/content\//)
    assert.equal(sent[0].headers.get('range'), 'bytes=0-0')
  })

  test('a 200 means the endpoint works but nothing can be resumed', async () => {
    const { store } = fakeStore()
    serve(() => new Response('0', { status: 200 }))

    assert.deepEqual(await new RommClient(store).fileTransfers(multi), {
      available: true,
      resumable: false
    })
  })

  test('a 404 is a server too old to serve a game a file at a time', async () => {
    const { store } = fakeStore()
    serve(() => new Response(null, { status: 404 }))

    assert.deepEqual(await new RommClient(store).fileTransfers(multi), {
      available: false,
      resumable: false
    })
  })

  test('a refusal is a reason to leave the strategy alone, not to push through it', async () => {
    // A 403 or a 500 means the endpoint is there and has just refused one byte.
    const { store } = fakeStore()
    serve(() => new Response(null, { status: 403 }))

    assert.deepEqual(await new RommClient(store).fileTransfers(multi), {
      available: false,
      resumable: false
    })
  })

  test('a game of one file is never fetched a file at a time', async () => {
    const { store } = fakeStore()
    const sent = serve(() => new Response('0', { status: 206 }))

    const single = { id: 5, files: [{ id: 11, file_name: 'x.md' }] } as unknown as RommRom
    assert.deepEqual(await new RommClient(store).fileTransfers(single), {
      available: false,
      resumable: false
    })
    // Not even asked: there is nothing the answer could change.
    assert.equal(sent.length, 0)
  })

  test('a probe that throws answers no, which is the safe way round', async () => {
    // Believing a transfer resumable when it is not costs the whole download.
    const { store } = fakeStore()
    globalThis.fetch = (() => Promise.reject(new Error('ECONNRESET'))) as typeof globalThis.fetch

    assert.deepEqual(await new RommClient(store).fileTransfers(multi), {
      available: false,
      resumable: false
    })
    assert.equal(await new RommClient(store).supportsRange(multi), false)
  })

  test('a whole ROM is resumable only on a 206', async () => {
    const { store } = fakeStore()
    const single = { id: 5, fs_name: 'Sonic.md' } as RommRom

    serve(() => new Response('0', { status: 206 }))
    assert.equal(await new RommClient(store).supportsRange(single), true)

    serve(() => new Response('0', { status: 200 }))
    assert.equal(await new RommClient(store).supportsRange(single), false)
  })
})

describe('the queries a listing is built from', () => {
  test('a ROM listing always asks for the files, whatever else it asks for', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({ items: [], total: 0, limit: 60, offset: 0 }))

    await new RommClient(store).roms({
      search_term: 'sonic',
      platform_ids: [1, 2],
      collection_id: 7,
      virtual_collection_id: 'recent',
      favorite: true,
      last_played: true,
      order_by: 'name',
      order_dir: 'desc',
      limit: 25,
      offset: 50
    })

    const url = new URL(sent[0].url)
    // Without this a game the server holds as a folder can only be offered
    // under the folder's name, which matches nothing on disk — so it looks
    // un-downloaded however many times the library is reconciled.
    assert.equal(url.searchParams.get('with_files'), 'true')
    assert.equal(url.searchParams.get('search_term'), 'sonic')
    assert.deepEqual(url.searchParams.getAll('platform_ids'), ['1', '2'])
    assert.equal(url.searchParams.get('collection_id'), '7')
    assert.equal(url.searchParams.get('virtual_collection_id'), 'recent')
    assert.equal(url.searchParams.get('favorite'), 'true')
    assert.equal(url.searchParams.get('last_played'), 'true')
    assert.equal(url.searchParams.get('order_dir'), 'desc')
    assert.equal(url.searchParams.get('limit'), '25')
    assert.equal(url.searchParams.get('offset'), '50')
  })

  test('an empty query still asks for a page, in a defined order', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({ items: [], total: 0, limit: 60, offset: 0 }))

    await new RommClient(store).roms({})

    const url = new URL(sent[0].url)
    assert.equal(url.searchParams.get('order_by'), 'name')
    assert.equal(url.searchParams.get('order_dir'), 'asc')
    assert.equal(url.searchParams.get('with_files'), 'true')
    assert.equal(url.searchParams.has('search_term'), false)
  })

  test('a platform count is a page of one, asked for each platform', async () => {
    const { store } = fakeStore()
    // Whatever platform the query named, so the answers can be told apart.
    const sent = serve((one) => {
      const asked = new URL(one.url).searchParams.get('platform_ids')
      return json({ items: [], total: Number(asked) * 2, limit: 1, offset: 0 })
    })

    const counts = await new RommClient(store).romCounts([3, 4], 'sonic')

    assert.deepEqual(counts, { 3: 6, 4: 8 })
    for (const one of sent) {
      const url = new URL(one.url)
      assert.equal(url.searchParams.get('search_term'), 'sonic')
      // A row is what a count costs; the covers are the expensive half.
      assert.equal(url.searchParams.get('limit'), '1')
    }
  })

  test('and a platform the server did not count is left without one', async () => {
    const { store } = fakeStore()
    // RomM stopped promising a total — see `RommRomPage.total`. A chip is
    // better off with the number the platform carries than with a nought.
    serve(() => json({ items: [], total: null, limit: 1, offset: 0 }))

    assert.deepEqual(await new RommClient(store).romCounts([3], 'sonic'), {})
  })

  test('and the next search stops the counts the last one still had going', async () => {
    const { store } = fakeStore()
    // A server that answers only the second term, and holds the first until
    // whoever asked gives up on it.
    const sent: Sent[] = []
    globalThis.fetch = ((input: string, init: RequestInit = {}) => {
      const signal = init.signal ?? null
      sent.push({ url: String(input), method: 'GET', headers: new Headers(), body: null, signal })
      if (new URL(String(input)).searchParams.get('search_term') === 'sonic 2') {
        return Promise.resolve(json({ items: [], total: 1, limit: 1, offset: 0 }))
      }
      return new Promise((_, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason))
      })
    }) as typeof globalThis.fetch
    const client = new RommClient(store)
    const reachable: boolean[] = []
    client.observeReachability((answered) => reachable.push(answered))
    // More platforms than are asked for at once, so the first run has a queue
    // left to abandon.
    const platforms = Array.from({ length: 20 }, (_, index) => index + 1)

    const first = client.romCounts(platforms, 'sonic')
    const second = await client.romCounts([1], 'sonic 2')

    assert.deepEqual(second, { 1: 1 })
    // Before waiting on the first run, which a run left going never ends.
    const firstTerm = sent.filter(
      (one) => new URL(one.url).searchParams.get('search_term') === 'sonic'
    )
    assert.ok(firstTerm.every((one) => one.signal?.aborted))
    assert.deepEqual(await first, {})
    assert.ok(firstTerm.length < platforms.length)
    // Overtaken is not unreachable: offline mode would hide a library that is
    // answering.
    assert.equal(reachable.includes(false), false)
  })

  test('one game, and an asset path that is answered whether or not it is rooted', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({ id: 5 }))

    await new RommClient(store).rom(5)
    await new RommClient(store).asset('assets/cover.png')
    await new RommClient(store).asset('/assets/cover.png')

    assert.equal(sent[0].url, 'https://romm.example/api/roms/5')
    assert.equal(sent[1].url, 'https://romm.example/assets/cover.png')
    assert.equal(sent[2].url, 'https://romm.example/assets/cover.png')
  })
})

describe('firmware, saves and states', () => {
  const firmware = {
    id: 3,
    file_name: 'scph5501.bin',
    md5_hash: '781e5e245d69b566979b86e28d23f2c7'
  } as RommFirmware

  test('firmware is listed for one platform or for all of them', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json([]))

    await new RommClient(store).firmware(4)
    await new RommClient(store).firmware()

    assert.equal(sent[0].url, 'https://romm.example/api/firmware?platform_id=4')
    assert.equal(sent[1].url, 'https://romm.example/api/firmware')
  })

  test('a BIOS that matches the digest RomM holds is kept', async () => {
    const { store } = fakeStore()
    const destination = join(scratch(), 'scph5501.bin')
    serve(() => new Response('0123456789'))

    await new RommClient(store).downloadFirmware(firmware, destination)

    assert.equal(readFileSync(destination, 'utf8'), '0123456789')
  })

  test('a BIOS that is the wrong bytes is deleted rather than left to be loaded', async () => {
    // A BIOS that is wrong is a console that hangs on a black screen, and
    // nothing on the way to that names the file.
    const { store } = fakeStore()
    const destination = join(scratch(), 'scph5501.bin')
    serve(() => new Response('not the firmware'))

    await assert.rejects(
      () => new RommClient(store).downloadFirmware(firmware, destination),
      RommError
    )
    assert.equal(existsSync(destination), false)
  })

  test('a BIOS the server never scanned is taken as it comes', async () => {
    // A check that cannot be made is not a failure: refusing the file would
    // leave the emulator with no BIOS at all.
    const { store } = fakeStore()
    const destination = join(scratch(), 'scph5501.bin')
    serve(() => new Response('whatever this is'))

    await new RommClient(store).downloadFirmware(
      { ...firmware, md5_hash: null } as RommFirmware,
      destination
    )

    assert.equal(readFileSync(destination, 'utf8'), 'whatever this is')
  })

  test('an asset with no body at all is an error rather than an empty file', async () => {
    const { store } = fakeStore()
    serve(() => new Response(null, { status: 204 }))

    await assert.rejects(
      () => new RommClient(store).downloadSave(1, join(scratch(), 'save.srm')),
      RommError
    )
  })

  test('saves and states are listed and fetched per game', async () => {
    const { store } = fakeStore()
    const dir = scratch()
    const sent = serve((request) =>
      request.url.includes('/content') ? new Response('save bytes') : json([])
    )
    const client = new RommClient(store)

    await client.saves(5)
    await client.states(5)
    await client.downloadSave(11, join(dir, 'a.srm'))
    await client.downloadState(12, join(dir, 'b.state'))

    assert.equal(sent[0].url, 'https://romm.example/api/saves?rom_id=5')
    assert.equal(sent[1].url, 'https://romm.example/api/states?rom_id=5')
    assert.equal(sent[2].url, 'https://romm.example/api/saves/11/content')
    assert.equal(sent[3].url, 'https://romm.example/api/states/12/content')
    assert.equal(readFileSync(join(dir, 'a.srm'), 'utf8'), 'save bytes')
  })

  test('a save is uploaded with the device and emulator that produced it', async () => {
    const { store } = fakeStore({ deviceId: 'romm-device-9' })
    const file = join(scratch(), 'sonic.srm')
    writeFileSync(file, 'save bytes')
    const sent = serve(() => json({ id: 21 }))

    const saved = await new RommClient(store).uploadSave(5, file, 'sonic.srm', 'retroarch', null)

    assert.equal(saved.id, 21)
    const url = new URL(sent[0].url)
    assert.equal(sent[0].method, 'POST')
    assert.equal(url.searchParams.get('rom_id'), '5')
    assert.equal(url.searchParams.get('emulator'), 'retroarch')
    assert.equal(url.searchParams.get('device_id'), 'romm-device-9')
    // Overwriting is the point: the copy on the server is meant to be replaced
    // by the one the emulator just wrote.
    assert.equal(url.searchParams.get('overwrite'), 'true')
    // No slot, so nothing to keep bounded — the upload replaces a copy rather
    // than joining a history.
    assert.equal(url.searchParams.get('slot'), null)
    assert.equal(url.searchParams.get('autocleanup'), null)
  })

  test('a save sent under a slot asks for that slot to be kept bounded', async () => {
    const { store } = fakeStore({ deviceId: 'romm-device-9' })
    const file = join(scratch(), 'sonic.srm')
    writeFileSync(file, 'save bytes')
    const sent = serve(() => json({ id: 21 }))

    await new RommClient(store).uploadSave(5, file, 'sonic.srm', 'retroarch', 'autosave')

    const url = new URL(sent[0].url)
    assert.equal(url.searchParams.get('slot'), 'autosave')
    // RomM files every upload into a slot as another copy and `overwrite` does
    // not apply within one, so a push after each session would otherwise leave
    // a copy after each session with nothing ever taking one away. How many
    // survive is the server's own default, which is why no limit is sent.
    assert.equal(url.searchParams.get('autocleanup'), 'true')
    assert.equal(url.searchParams.get('autocleanup_limit'), null)
  })

  test('a save from no particular emulator says so by leaving it out', async () => {
    const { store } = fakeStore({ deviceId: 'romm-device-9' })
    const file = join(scratch(), 'sonic.srm')
    writeFileSync(file, 'save bytes')
    const sent = serve(() => json({ id: 21 }))

    await new RommClient(store).uploadSave(5, file, 'sonic.srm', null, null)

    assert.equal(new URL(sent[0].url).searchParams.has('emulator'), false)
  })

  /**
   * The device a save is uploaded under has to be one RomM issued.
   *
   * RomM resolves `device_id` against its own devices table, so the identifier
   * RomMix generates for itself is a 404 on every push until the server has
   * been asked for one. Pairing asks; a client token typed into the sign-in
   * form does not, which is why the asking cannot live there.
   */
  describe('the device a save says it came from', () => {
    // A registration names the version it is registering, and the Electron
    // stub refuses that question — see `scripts/test-resolve.mjs`. Answered
    // here rather than left to throw, because the body is what these assert;
    // it is the only thing about a registration Electron is asked for.
    const refuses = app.getVersion
    before(() => {
      app.getVersion = () => '0.13.0-test'
    })
    after(() => {
      app.getVersion = refuses
    })

    /** A server holding `devices`, that registers `created` and takes uploads. */
    function serveDevices(devices: RommDevice[], created: unknown): Sent[] {
      return serve((request) => {
        if (!request.url.includes('/api/devices')) return json({ id: 21 })
        return json(request.method === 'POST' ? created : devices)
      })
    }

    test('the device list is held for the run, but not across a change of account', async () => {
      /**
       * Two accounts on one RomM see different device lists.
       *
       * The names off this list are what every Saves row is labelled with, so
       * a cache keyed on the server alone had rows on the second account
       * carrying the first account's machine names. `registration` beside it
       * was already keyed on the token; this is the other half of the same
       * rule.
       */
      const { store } = fakeStore({ clientToken: 'rmm_first' })
      const sent = serveDevices(
        [{ id: 'romm-device-4', name: 'the sofa', hostname: null, client_device_identifier: null }],
        {}
      )
      const client = new RommClient(store)

      await client.devices()
      await client.devices()
      assert.equal(sent.filter((one) => one.url.includes('/api/devices')).length, 1)

      client.setClientToken('rmm_second')
      await client.devices()

      assert.equal(sent.filter((one) => one.url.includes('/api/devices')).length, 2)
    })

    test('a list the server would not give up is cached as empty rather than re-asked', async () => {
      // One server too old for the endpoint, or a token without `devices.read`,
      // must not become a refused request behind every row on the screen.
      const { store } = fakeStore({ clientToken: 'rmm_typed_in' })
      const sent = serve(() => json({ detail: 'no' }, 403))
      const client = new RommClient(store)

      assert.deepEqual(await client.devices(), [])
      assert.deepEqual(await client.devices(), [])

      assert.equal(sent.length, 1)
    })

    test('a machine RomM has never seen is registered before the save goes up', async () => {
      const { store, credentials } = fakeStore({ clientToken: 'rmm_typed_in' })
      const file = join(scratch(), 'sonic.srm')
      writeFileSync(file, 'save bytes')
      const sent = serveDevices([], { device_id: 'romm-device-7' })

      await new RommClient(store).uploadSave(5, file, 'sonic.srm', null, null)

      const registration = sent.find((one) => one.method === 'POST' && one.url.endsWith('/devices'))
      assert.equal(
        registration?.body,
        JSON.stringify({
          name: 'RomMix on the sofa',
          hostname: hostname(),
          client: 'rommix',
          platform: 'linux',
          client_version: app.getVersion(),
          allow_existing: true
        })
      )
      const upload = sent[sent.length - 1]
      assert.equal(new URL(upload.url).searchParams.get('device_id'), 'romm-device-7')
      // Kept, so the next push is one request rather than three.
      assert.equal(credentials.deviceId, 'romm-device-7')
    })

    test('a machine that paired before is not registered a second time', async () => {
      const { store, credentials } = fakeStore({ clientToken: 'rmm_typed_in' })
      const file = join(scratch(), 'sonic.srm')
      writeFileSync(file, 'save bytes')
      const sent = serveDevices(
        [
          {
            id: 'romm-device-4',
            name: null,
            hostname: null,
            client_device_identifier: 'this-device'
          }
        ],
        { device_id: 'a-second-row' }
      )

      await new RommClient(store).uploadSave(5, file, 'sonic.srm', null, null)

      assert.equal(
        sent.some((one) => one.method === 'POST' && one.url.endsWith('/devices')),
        false
      )
      assert.equal(credentials.deviceId, 'romm-device-4')
    })

    test('a server that will not register the machine still takes the save', async () => {
      // An old RomM, or a token issued before `devices.write` was asked for.
      // The save matters more than the label saying where it came from.
      const { store, credentials } = fakeStore({ clientToken: 'rmm_typed_in' })
      const file = join(scratch(), 'sonic.srm')
      writeFileSync(file, 'save bytes')
      const sent = serve((request) =>
        request.url.includes('/api/devices') ? json({ detail: 'no' }, 403) : json({ id: 21 })
      )

      await new RommClient(store).uploadSave(5, file, 'sonic.srm', null, null)

      const upload = sent[sent.length - 1]
      assert.equal(new URL(upload.url).searchParams.has('device_id'), false)
      assert.equal(credentials.deviceId, null)
    })

    test('a device list that failed earlier does not become a second row', async () => {
      // `devices` caches an empty list after any failure, for the run. Deciding
      // from that alone that this machine has never been registered is how a
      // second device appears beside the one that is already there.
      const { store, credentials } = fakeStore({ clientToken: 'rmm_typed_in' })
      const file = join(scratch(), 'sonic.srm')
      writeFileSync(file, 'save bytes')
      let refuse = true
      const sent = serve((request) => {
        if (!request.url.includes('/api/devices')) return json({ id: 21 })
        if (refuse) return json({ detail: 'no' }, 403)
        return json(
          request.method === 'POST'
            ? { device_id: 'a-second-row' }
            : [
                {
                  id: 'romm-device-4',
                  name: null,
                  hostname: null,
                  client_device_identifier: 'this-device'
                }
              ]
        )
      })
      const client = new RommClient(store)

      await client.devices()
      refuse = false
      await client.uploadSave(5, file, 'sonic.srm', null, null)

      assert.equal(
        sent.some((one) => one.method === 'POST' && one.url.endsWith('/devices')),
        false
      )
      assert.equal(credentials.deviceId, 'romm-device-4')
    })

    test('an id this run resolved is written down even if the sign-in repeats', async () => {
      const { store, credentials } = fakeStore({ clientToken: 'rmm_typed_in' })
      const file = join(scratch(), 'sonic.srm')
      writeFileSync(file, 'save bytes')
      serveDevices([], { device_id: 'romm-device-7' })
      const client = new RommClient(store)

      await client.uploadSave(5, file, 'sonic.srm', null, null)
      // The same token against the same server: nothing the cache is keyed on
      // has changed, so it answers without registering — and what it answers
      // still has to reach the disk, or the next launch registers again.
      client.setClientToken('rmm_typed_in')
      assert.equal(credentials.deviceId, null)

      await client.uploadSave(5, file, 'sonic.srm', null, null)

      assert.equal(credentials.deviceId, 'romm-device-7')
    })

    test('a sign-in does not inherit the device the last one registered', async () => {
      // Nothing in a token says whose it is, so a stored id cannot be assumed
      // to still be this user's — and a device belonging to another account is
      // refused exactly like one that does not exist.
      const { store, credentials } = fakeStore({
        clientToken: 'rmm_first',
        deviceId: 'romm-device-1'
      })

      new RommClient(store).setClientToken('rmm_second')

      assert.equal(credentials.deviceId, null)
    })

    test('a server that could not be reached is asked again, not settled', async () => {
      const { store } = fakeStore({ clientToken: 'rmm_typed_in' })
      const file = join(scratch(), 'sonic.srm')
      writeFileSync(file, 'save bytes')
      let down = true
      const sent = serve((request) => {
        if (down) throw new Error('ECONNREFUSED')
        if (!request.url.includes('/api/devices')) return json({ id: 21 })
        return json(request.method === 'POST' ? { device_id: 'romm-device-7' } : [])
      })
      const asked = (): number => sent.filter((one) => one.url.includes('/api/devices')).length
      const client = new RommClient(store)

      await assert.rejects(() => client.uploadSave(5, file, 'sonic.srm', null, null))
      const whileAway = asked()
      await assert.rejects(() => client.uploadSave(5, file, 'sonic.srm', null, null))

      // A server that is away is not asked again per save: a queue draining
      // into one would cost three connection attempts a file instead of one.
      assert.equal(asked(), whileAway)

      down = false
      // The save that re-establishes contact goes up without a device — what
      // it proves is that the server is back, which nothing knew beforehand.
      await client.uploadSave(5, file, 'sonic.srm', null, null)
      await client.uploadSave(5, file, 'sonic.srm', null, null)

      // The outage settled nothing: with the server answering again the
      // question is asked, rather than the run being stuck without a device.
      const upload = sent[sent.length - 1]
      assert.equal(new URL(upload.url).searchParams.get('device_id'), 'romm-device-7')
    })

    test('the machine is registered once, not behind every save', async () => {
      const { store } = fakeStore({ clientToken: 'rmm_typed_in' })
      const file = join(scratch(), 'sonic.srm')
      writeFileSync(file, 'save bytes')
      const sent = serveDevices([], { device_id: 'romm-device-7' })

      const client = new RommClient(store)
      await Promise.all([
        client.uploadSave(5, file, 'sonic.srm', null, null),
        client.uploadSave(6, file, 'sonic.srm', null, null)
      ])
      await client.uploadSave(7, file, 'sonic.srm', null, null)

      assert.equal(
        sent.filter((one) => one.method === 'POST' && one.url.endsWith('/devices')).length,
        1
      )
    })
  })

  test('a refused upload is an error, not a save quietly not sent', async () => {
    const { store } = fakeStore()
    const file = join(scratch(), 'sonic.srm')
    writeFileSync(file, 'save bytes')
    serve(() => json({ detail: 'too large' }, 413))

    await assert.rejects(
      () => new RommClient(store).uploadSave(5, file, 'sonic.srm', null, null),
      RommError
    )
  })
})

/** As much of an OpenAPI document as the checks below read. */
interface SchemaDocument {
  paths?: Record<
    string,
    Record<string, { security?: { OAuth2PasswordBearer?: string[] }[] } | undefined>
  >
}

/**
 * The calls `RommClient` actually makes, as a method and a path pattern.
 *
 * Both halves matter: RomMix reads `/api/platforms` and `/api/roms/{id}`, and
 * RomM also publishes writes on those same paths that want scopes RomMix has no
 * business holding. Written out rather than derived, because the client builds
 * most of these by template and a regex over its source would be a second parser
 * to get wrong.
 */
const CALLED: readonly { method: string; path: RegExp }[] = [
  { method: 'get', path: /^\/api\/heartbeat$/ },
  { method: 'post', path: /^\/api\/token$/ },
  { method: 'post', path: /^\/api\/auth\/device\/(init|token)$/ },
  { method: 'get', path: /^\/api\/users\/me$/ },
  { method: 'post', path: /^\/api\/users\/\{[^}]+\}\/ra\/refresh$/ },
  { method: 'get', path: /^\/api\/platforms$/ },
  { method: 'get', path: /^\/api\/roms$/ },
  { method: 'get', path: /^\/api\/roms\/\{[^}]+\}$/ },
  { method: 'get', path: /^\/api\/roms\/\{[^}]+\}\/content/ },
  { method: 'get', path: /^\/api\/roms\/\{[^}]+\}\/files\// },
  { method: 'put', path: /^\/api\/roms\/\{[^}]+\}\/props$/ },
  { method: 'get', path: /^\/api\/collections(\/virtual)?$/ },
  { method: 'post', path: /^\/api\/collections$/ },
  { method: 'post', path: /^\/api\/collections\/\{[^}]+\}\/roms$/ },
  { method: 'delete', path: /^\/api\/collections\/\{[^}]+\}\/roms$/ },
  { method: 'get', path: /^\/api\/(saves|states)$/ },
  { method: 'post', path: /^\/api\/(saves|states)$/ },
  { method: 'post', path: /^\/api\/(saves|states)\/delete$/ },
  { method: 'get', path: /^\/api\/firmware$/ },
  { method: 'get', path: /^\/api\/firmware\/\{[^}]+\}\/content/ },
  { method: 'get', path: /^\/api\/play-sessions$/ },
  { method: 'post', path: /^\/api\/play-sessions$/ },
  { method: 'get', path: /^\/api\/devices$/ },
  { method: 'post', path: /^\/api\/devices$/ }
]

/**
 * Which servers this build will talk to at all.
 *
 * The comparison, and the one fact it is read against: `schema/` is what says a
 * version is supported — see `MINIMUM_SERVER_VERSION` — so the two are checked
 * together here rather than left to agree by memory.
 */
describe('the oldest server this build can read', () => {
  test('the minimum is the oldest version schema/ holds a document for', () => {
    // Dropping a document is how a version stops being supported. Doing that
    // without moving the minimum leaves RomMix signing in to a server it has
    // stopped checking its types against, which is the silent half of the
    // failure this guards.
    const oldest = readdirSync(new URL('../../schema/', import.meta.url))
      .filter((name) => name.startsWith('romm-') && name.endsWith('.json'))
      .map((name) => name.replace(/^romm-|\.json$/g, ''))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0]

    assert.equal(MINIMUM_SERVER_VERSION, oldest)
  })

  test('every scope an endpoint RomMix calls requires is one RomMix asks for', () => {
    /**
     * The token is asked for once, with a fixed list — see `REQUIRED_SCOPES` —
     * and a scope missing from it cannot be recovered without pairing again. So a
     * 403 on one endpoint is not a failure anybody can act on from the interface:
     * it is a build that was never going to be allowed to make that call.
     *
     * Read off `schema/` rather than listed here, because the server is what
     * decides, and checked against every supported version: a scope a newer RomM
     * added to an endpoint RomMix already calls is the case this exists for.
     */
    const documents = readdirSync(new URL('../../schema/', import.meta.url))
      .filter((name) => name.startsWith('romm-') && name.endsWith('.json'))
      .map(
        (name) =>
          JSON.parse(
            readFileSync(new URL(`../../schema/${name}`, import.meta.url), 'utf8')
          ) as SchemaDocument
      )

    const missing = new Set<string>()
    for (const document of documents) {
      for (const [path, operations] of Object.entries(document.paths ?? {})) {
        for (const [method, operation] of Object.entries(operations)) {
          if (!operation) continue
          // Only the calls RomMix actually makes. The rest of RomM's surface is
          // nothing to hold this build's token to.
          if (!CALLED.some((called) => called.method === method && called.path.test(path))) continue
          for (const scheme of operation.security ?? []) {
            for (const scope of scheme.OAuth2PasswordBearer ?? []) {
              if (!REQUIRED_SCOPES.includes(scope)) missing.add(`${scope} (${path})`)
            }
          }
        }
      }
    }
    assert.deepEqual([...missing].sort(), [])
  })

  test('a version is compared as numbers, not as text', () => {
    // Both directions text gets wrong, which is the reason this function
    // exists: `'4.9.0' >= '5.0.0'` is false for the right answer, and
    // `'4.10.0' >= '4.9.0'` is false for the wrong one.
    assert.equal(atLeast('5.0.0', '5.0.0'), true)
    assert.equal(atLeast('4.9.0', '5.0.0'), false)
    assert.equal(atLeast('4.10.0', '4.9.0'), true)
    assert.equal(atLeast('5.2.0', '5.0.0'), true)
    assert.equal(atLeast('10.0.0', '9.0.0'), true)
  })

  test('a version said in fewer parts is read as zeroes', () => {
    assert.equal(atLeast('5', '5.0.0'), true)
    assert.equal(atLeast('5.0', '5.0.1'), false)
  })

  test('a version with no number in it cannot be compared at all', () => {
    // The gate asks this first, because everything below reads such a string
    // as 0.0.0 — the answer furthest from the truth for a build that is newer
    // than every release. See `RommClient.heartbeat`.
    assert.equal(isComparable('development'), false)
    assert.equal(isComparable(''), false)
    assert.equal(isComparable('5.0.0'), true)
    assert.equal(isComparable('5'), true)
    // A zero is a number, and a server saying 0.0.0 is saying something.
    assert.equal(isComparable('0.0.0'), true)
  })

  test('a pre-release counts as the version it is a candidate for', () => {
    // The forgiving direction on purpose: somebody running a candidate of the
    // minimum is nearer to supported than not, and being turned away by their
    // own server's version string is the worse failure.
    assert.equal(atLeast('5.0.0-rc.1', '5.0.0'), true)
    assert.equal(atLeast('4.9.0-rc.1', '5.0.0'), false)
  })
})

/**
 * The deadline, and the calls that must not have one.
 *
 * `REQUEST_TIMEOUT_MS` is there so that a server which accepts the connection
 * and then stops answering cannot hold the interface behind a button that has
 * already been pressed. It covers the body as well as the reply, which is what
 * makes it wrong for everything carrying bytes: on a slow link a firmware dump
 * or a large save takes longer than any deadline worth setting, and one
 * applied there is a transfer that breaks off for no reason the user can see.
 * A BIOS that cannot be installed is a console that hangs on a black screen.
 *
 * Nothing about `timeoutMs: null` fails when it is deleted. The calls go on
 * working against a fast server and against this file's, and the failure only
 * appears on somebody else's connection — so it is asserted from outside, on
 * what was handed to `fetch`.
 *
 * The resumable transfers are not here. `fetchToFile` hands `fetch` a
 * controller of its own carrying the caller's cancellation and the stall
 * timeout, so the deadline could never have been seen on one anyway, and what
 * that controller does is `transfer.ts`'s to prove — see the ROM downloads
 * above, which give up and resume.
 */
describe('what may take as long as it takes', () => {
  const firmware = {
    id: 3,
    file_name: 'scph5501.bin',
    md5_hash: null
  } as unknown as RommFirmware

  /** The requests carrying bytes, each a `timeoutMs: null` that can be lost. */
  const CARRIES_BYTES: readonly { what: string; method: string; path: RegExp }[] = [
    { what: 'the streamed asset fetch', method: 'GET', path: /^\/assets\/cover\.png$/ },
    { what: 'a save pulled down', method: 'GET', path: /^\/api\/saves\/1\/content$/ },
    { what: 'a state pulled down', method: 'GET', path: /^\/api\/states\/2\/content$/ },
    { what: 'a BIOS', method: 'GET', path: /^\/api\/firmware\/3\/content\// },
    { what: 'a save pushed up', method: 'POST', path: /^\/api\/saves\?/ },
    { what: 'a state pushed up', method: 'POST', path: /^\/api\/states\?/ }
  ]

  test('a call that carries an answer is given a deadline', async () => {
    const { store } = fakeStore()
    const sent = serve(() => json({ id: 1 }))

    await new RommClient(store).me()

    // Not that it fires — waiting one out is the whole length of it — but that
    // one was attached at all, which is the half a deletion takes away.
    assert.ok(sent[0].signal instanceof AbortSignal)
  })

  test('a platform count out of time is not the server gone, but the grid is', async (t) => {
    const { store } = fakeStore()
    // The deadline already passed, so nothing waits one out: a request handed
    // it fails the way one the server never answered does.
    const timeout = AbortSignal.timeout
    AbortSignal.timeout = () => AbortSignal.abort(new DOMException('timed out', 'TimeoutError'))
    t.after(() => {
      AbortSignal.timeout = timeout
    })
    globalThis.fetch = ((_input: string, init: RequestInit = {}) =>
      Promise.reject(init.signal?.reason)) as typeof globalThis.fetch
    const client = new RommClient(store)
    const reachable: boolean[] = []
    client.observeReachability((answered) => reachable.push(answered))

    // The counts are the queries a busy server misses first, and the screen
    // does without them.
    assert.deepEqual(await client.romCounts([3, 4], 'sonic'), {})
    assert.deepEqual(reachable, [])

    await assert.rejects(client.roms({ search_term: 'sonic' }), UnreachableError)
    assert.deepEqual(reachable, [false])
  })

  test('the calls that carry bytes are given none', async () => {
    const { store } = fakeStore()
    const dir = scratch()
    const client = new RommClient(store)
    const upload = join(dir, 'ffvii.srm')
    writeFileSync(upload, 'save bytes')

    const sent = serve((request) =>
      request.method === 'POST' && /\/api\/(saves|states)\?/.test(request.url)
        ? json({ id: 9 })
        : new Response('0123456789')
    )

    await client.asset('/assets/cover.png')
    await client.downloadSave(1, join(dir, 'pulled.srm'))
    await client.downloadState(2, join(dir, 'pulled.state'))
    await client.downloadFirmware(firmware, join(dir, 'scph5501.bin'))
    await client.uploadSave(5, upload, 'ffvii.srm', 'duckstation', null)
    await client.uploadState(5, upload, 'ffvii.state', 'duckstation')

    // Named one by one rather than swept, because an upload registers this
    // device on its way past and that call carries an answer like any other:
    // a sweep would either fail on it or have to forgive everything.
    for (const { what, method, path } of CARRIES_BYTES) {
      const requests = sent.filter(
        (one) =>
          one.method === method && path.test(new URL(one.url).pathname + new URL(one.url).search)
      )
      assert.ok(requests.length > 0, `nothing in this test sent ${what}`)
      for (const one of requests) {
        assert.equal(one.signal, null, `${what} went out with a deadline on it`)
      }
    }
  })
})

/**
 * Certificate and key for `localhost` alone, signed by themselves. One is
 * valid for decades; the other expired long ago.
 *
 * Kept here rather than made at test time, because nothing that makes one is
 * on every machine the suite runs on.
 */
const SELF_SIGNED_PEM = `-----BEGIN CERTIFICATE-----
MIIBMTCB2KADAgECAgQjmHi3MAoGCCqGSM49BAMCMBQxEjAQBgNVBAMMCWxvY2Fs
aG9zdDAeFw0yNjAxMDEwMDAwMDBaFw00OTEyMDEwMDAwMDBaMBQxEjAQBgNVBAMM
CWxvY2FsaG9zdDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABEpANN7QXqEkd+cP
JfHjBJFLp3eF1ecmwJd4Egb4JNs0g/9DMOno7+dhQyvAE6r1Bz2uDst9/04WztjH
uNbUgUKjGDAWMBQGA1UdEQQNMAuCCWxvY2FsaG9zdDAKBggqhkjOPQQDAgNIADBF
AiBzya0gsQQB0crXzfLalWIy9bsS7BH4xzchyNVAt7Ke8AIhANHMdcy55jpnq8ek
ZPmmUyYaHzelyPIJuhhctyvF1g7G
-----END CERTIFICATE-----
-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgDRVrwJcfEPV43eHJ
oUE26zpB5F7f2TpIyR8S+zde6SahRANCAARKQDTe0F6hJHfnDyXx4wSRS6d3hdXn
JsCXeBIG+CTbNIP/QzDp6O/nYUMrwBOq9Qc9rg7Lff9OFs7Yx7jW1IFC
-----END PRIVATE KEY-----`

const EXPIRED_PEM = `-----BEGIN CERTIFICATE-----
MIIBMDCB2KADAgECAgQCjFUdMAoGCCqGSM49BAMCMBQxEjAQBgNVBAMMCWxvY2Fs
aG9zdDAeFw0yMDAxMDEwMDAwMDBaFw0yMTAxMDEwMDAwMDBaMBQxEjAQBgNVBAMM
CWxvY2FsaG9zdDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABOGle8eNqblspq9g
t9fg8mb9oY6l0KRzdJpIz0KxaBYdPvENO0a231SNv6+MCr+T/u/DOThiVN7hR6z8
GJ8TOfujGDAWMBQGA1UdEQQNMAuCCWxvY2FsaG9zdDAKBggqhkjOPQQDAgNHADBE
AiAWtNbU7go/+26Ckl2dyPIE/A5ASSBDHB3FnD3DCrm/3gIgVWxhKQ55uoKQcYTT
Zk2e0jP7T9mkYysrpXWIKjahnpg=
-----END CERTIFICATE-----
-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgSoUIm3gPWWnH/SrV
IpxPyBjUywouF9SYeL63P8Ns1qShRANCAAThpXvHjam5bKavYLfX4PJm/aGOpdCk
c3SaSM9CsWgWHT7xDTtGtt9Ujb+vjAq/k/7vwzk4YlTe4Ues/BifEzn7
-----END PRIVATE KEY-----`

describe('a server with a self-signed certificate', () => {
  /**
   * A real TLS server, because what is under test is the handshake: the
   * dispatcher, the package's own `fetch`, and the codes Node gives a
   * certificate it would not trust. A stub of `fetch` would skip all three.
   */
  async function tlsServer(pem: string): Promise<{ port: number; close: () => void }> {
    const server = createServer({ cert: pem, key: pem }, (_request, response) => {
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ SYSTEM: { VERSION: '5.1.0' } }))
    })
    await new Promise<void>((resolve) => server.listen(0, resolve))
    return {
      port: (server.address() as AddressInfo).port,
      close: () => server.close()
    }
  }

  function trusting(accept: boolean): RommClient {
    const { store } = fakeStore()
    Object.assign(store.settings, { acceptSelfSigned: accept })
    return new RommClient(store)
  }

  async function failure(client: RommClient, url: string): Promise<RommError | null> {
    return client.heartbeat(url).then(
      () => null,
      (cause: RommError) => cause
    )
  }

  test('is refused, with a pointer to the setting that would let it through', async () => {
    const server = await tlsServer(SELF_SIGNED_PEM)
    try {
      const refused = await failure(trusting(false), `https://localhost:${server.port}`)
      assert.ok(refused instanceof UntrustedCertificateError)
      assert.match(refused.message, /self-signed/)
    } finally {
      server.close()
    }
  })

  test('is reached once self-signed certificates are accepted', async () => {
    const server = await tlsServer(SELF_SIGNED_PEM)
    try {
      const beat = await trusting(true).heartbeat(`https://localhost:${server.port}`)
      assert.deepEqual(beat, { version: '5.1.0' })
    } finally {
      server.close()
    }
  })

  test('but not under a name the certificate was not issued for', async () => {
    // The chain is not verified with the setting on, and Node checks the name
    // only after a chain that verified. See `stillRefused`.
    const server = await tlsServer(SELF_SIGNED_PEM)
    try {
      const refused = await failure(trusting(true), `https://127.0.0.1:${server.port}`)
      assert.ok(refused instanceof UntrustedCertificateError)
      assert.match(refused.message, /ERR_TLS_CERT_ALTNAME_INVALID/)
    } finally {
      server.close()
    }
  })

  test('and not once it has expired', async () => {
    const server = await tlsServer(EXPIRED_PEM)
    try {
      const refused = await failure(trusting(true), `https://localhost:${server.port}`)
      assert.ok(refused instanceof UntrustedCertificateError)
      assert.match(refused.message, /has expired \(CERT_HAS_EXPIRED\)/)
    } finally {
      server.close()
    }
  })
})

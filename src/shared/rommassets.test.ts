import assert from 'node:assert/strict'
import { test } from 'node:test'
import { manualPath } from './rommassets.ts'

test('a manual is served from under the resources folder RomM keeps it in', () => {
  // As RomM sends it, which the image protocol refuses as it stands.
  assert.equal(
    manualPath('roms/145/2014/manual/2014.pdf'),
    '/assets/romm/resources/roms/145/2014/manual/2014.pdf'
  )
})

test('a manual path already under the assets is not prefixed twice', () => {
  const rooted = '/assets/romm/resources/roms/145/2014/manual/2014.pdf'
  assert.equal(manualPath(rooted), rooted)
  assert.equal(manualPath(rooted.slice(1)), rooted)
})

test('a game with no manual has no path to serve', () => {
  assert.equal(manualPath(null), null)
  assert.equal(manualPath(''), null)
})

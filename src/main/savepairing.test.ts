import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { RommSave } from '@shared/types'
import { acceptsCopy, isFolderArchive } from './savepairing.ts'

function copy(fields: Partial<RommSave>): RommSave {
  return {
    id: 1,
    rom_id: 7,
    file_name: 'Pokemon X (USA).rommix-save [2026-12-08_23-05-57-206].zip',
    emulator: null,
    updated_at: '2026-12-08T23:05:57.000Z',
    ...fields
  } as RommSave
}

describe('acceptsCopy', () => {
  test('takes a matching tag', () => {
    assert.equal(acceptsCopy('azahar', copy({ emulator: 'azahar' })), true)
  })

  test('refuses another emulator even when RomMix built the archive', () => {
    assert.equal(acceptsCopy('azahar', copy({ emulator: 'citra' })), false)
  })

  test('takes an untagged archive RomMix built', () => {
    assert.equal(acceptsCopy('azahar', copy({})), true)
  })

  test('refuses an untagged file another client made', () => {
    assert.equal(acceptsCopy('azahar', copy({ file_name: '00000001.zip' })), false)
  })
})

describe('isFolderArchive', () => {
  test('knows an archive RomMix built by its name, in any channel', () => {
    assert.equal(isFolderArchive(copy({ slot: 'default' } as Partial<RommSave>)), true)
  })

  test('does not take another client zip outside the rommix channel', () => {
    assert.equal(isFolderArchive(copy({ file_name: '00000001.zip' })), false)
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Language } from '@skald-scan/shared'

import { resolveFirstImportLanguages } from '../utils/import-languages'

const { mockSourceDescriptor } = vi.hoisted(() => ({
  mockSourceDescriptor: vi.fn()
}))

vi.mock('../utils/sources', () => ({
  sourceDescriptor: mockSourceDescriptor
}))

describe('resolveFirstImportLanguages', () => {
  beforeEach(() => {
    mockSourceDescriptor.mockReset()
  })

  it('uses English for MangaDex (multi-language)', () => {
    mockSourceDescriptor.mockReturnValue({ defaultLanguages: ['en', 'fr', 'es', 'pt'] })
    expect(resolveFirstImportLanguages('mangadex')).toEqual([Language.En])
  })

  it('uses the sole locale for JapScan and Olympus', () => {
    mockSourceDescriptor.mockReturnValue({ defaultLanguages: ['fr'] })
    expect(resolveFirstImportLanguages('japscan')).toEqual([Language.Fr])

    mockSourceDescriptor.mockReturnValue({ defaultLanguages: ['es'] })
    expect(resolveFirstImportLanguages('olympusxyz')).toEqual([Language.Es])
  })

  it('falls back to English when the source is unknown', () => {
    mockSourceDescriptor.mockReturnValue(null)
    expect(resolveFirstImportLanguages('unknown')).toEqual([Language.En])
  })
})

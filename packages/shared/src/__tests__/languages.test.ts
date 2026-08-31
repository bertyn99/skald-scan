import { describe, expect, it } from 'vitest'

import { firstImportLanguages, Language } from '../constants'

describe('firstImportLanguages', () => {
  it('uses English for multi-language sources', () => {
    expect(firstImportLanguages(['en', 'fr', 'es', 'pt'])).toEqual([Language.En])
  })

  it('uses the source locale when it only publishes one', () => {
    expect(firstImportLanguages(['fr'])).toEqual([Language.Fr])
    expect(firstImportLanguages(['es'])).toEqual([Language.Es])
    expect(firstImportLanguages(['en'])).toEqual([Language.En])
  })

  it('falls back to English when defaults are empty or unknown', () => {
    expect(firstImportLanguages([])).toEqual([Language.En])
    expect(firstImportLanguages(['xx'])).toEqual([Language.En])
  })
})

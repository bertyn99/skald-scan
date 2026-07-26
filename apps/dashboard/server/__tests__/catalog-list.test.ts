import { describe, expect, it } from 'vitest'

import {
  parseCatalogGenre,
  parseCatalogListSort
} from '../utils/catalog-list'

describe('catalog-list query parsing', () => {
  it('parses sort values', () => {
    expect(parseCatalogListSort(undefined)).toBe('updated')
    expect(parseCatalogListSort('title_asc')).toBe('title_asc')
    expect(parseCatalogListSort('title_desc')).toBe('title_desc')
    expect(parseCatalogListSort('popular')).toBe('popular')
    expect(parseCatalogListSort('trending')).toBe('trending')
  })

  it('rejects invalid sort', () => {
    expect(() => parseCatalogListSort('name')).toThrow(/sort must be/)
  })

  it('normalizes genre filter', () => {
    expect(parseCatalogGenre(undefined)).toBe('')
    expect(parseCatalogGenre('  Action ')).toBe('Action')
  })
})

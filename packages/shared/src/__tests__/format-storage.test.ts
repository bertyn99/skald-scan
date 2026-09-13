import { describe, expect, it } from 'vitest'

import { formatDecimalStorage } from '../utils/format-storage'

describe('formatDecimalStorage', () => {
  it('formats bytes with decimal GB to match Cloudflare R2', () => {
    expect(formatDecimalStorage(10_550_947_128)).toBe('10.6 GB')
    expect(formatDecimalStorage(1_000_000_000)).toBe('1.0 GB')
  })

  it('formats smaller values in MB or KB', () => {
    expect(formatDecimalStorage(5_500_000)).toBe('5.5 MB')
    expect(formatDecimalStorage(12_400)).toBe('12.4 KB')
  })
})

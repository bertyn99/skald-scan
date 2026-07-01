import { describe, expect, it } from 'vitest'

import { normalizeMatchKey, pickOriginalTitle, buildMetadataMatchKey } from '../utils/match-key'

describe('normalizeMatchKey', () => {
  it('basic latin title', () => {
    expect(normalizeMatchKey('Solo Leveling')).toBe('sololeveling')
  })

  it('japanese title preserves kanji/kana', () => {
    const result = normalizeMatchKey('俺だけレベルアップな件')
    expect(result).not.toBeNull()
    // Should retain the Japanese characters, strip nothing meaningful
    expect(result!.length).toBeGreaterThan(0)
  })

  it('strips punctuation', () => {
    expect(normalizeMatchKey('Re:Zero')).toBe('rezero')
  })

  it('strips symbols', () => {
    expect(normalizeMatchKey('Solo Leveling!?')).toBe('sololeveling')
  })

  it('strips volume markers', () => {
    expect(normalizeMatchKey('Berserk Vol.1')).toBe('berserk')
  })

  it('strips edition markers', () => {
    expect(normalizeMatchKey('Official Edition Solo Leveling')).toBe('sololeveling')
  })

  it('returns null for null input', () => {
    expect(normalizeMatchKey(null)).toBeNull()
  })

  it('returns null for empty string', () => {
    expect(normalizeMatchKey('')).toBeNull()
  })

  it('returns null for whitespace-only string', () => {
    expect(normalizeMatchKey('   ')).toBeNull()
  })

  it('returns null for undefined', () => {
    expect(normalizeMatchKey(undefined)).toBeNull()
  })

  it('lowercases mixed case', () => {
    expect(normalizeMatchKey('SOLO Leveling')).toBe('sololeveling')
  })

  it('strips unicode punctuation but preserves letters', () => {
    // Katakana should survive; the exclamation mark and dash are punctuation
    const result = normalizeMatchKey('ソロ・レベリング！')
    expect(result).toBe('ソロレベリング')
  })

  it('preserves numbers', () => {
    expect(normalizeMatchKey('Berserk 10')).toBe('berserk10')
  })
})

describe('pickOriginalTitle', () => {
  it('picks Japanese title when available', () => {
    expect(pickOriginalTitle({ en: 'Solo Leveling', ja: '俺レベ' })).toEqual({
      title: '俺レベ',
      lang: 'ja'
    })
  })

  it('picks Korean title when available', () => {
    expect(pickOriginalTitle({ en: 'Solo Leveling', ko: '나 혼자만 레벨업' })).toEqual({
      title: '나 혼자만 레벨업',
      lang: 'ko'
    })
  })

  it('picks Chinese title when available', () => {
    expect(pickOriginalTitle({ en: 'Apocalypse', zh: '末日' })).toEqual({
      title: '末日',
      lang: 'zh'
    })
  })

  it('falls back to Japanese when only en and ja', () => {
    expect(pickOriginalTitle({ en: 'Test', ja: 'テスト' })).toEqual({
      title: 'テスト',
      lang: 'ja'
    })
  })

  it('falls back to single entry when no east-asian languages', () => {
    expect(pickOriginalTitle({ fr: 'Test' })).toEqual({
      title: 'Test',
      lang: 'fr'
    })
  })

  it('returns null for empty object', () => {
    expect(pickOriginalTitle({})).toEqual({
      title: null,
      lang: null
    })
  })

  it('uses hint to prefer Korean', () => {
    expect(pickOriginalTitle({ ja: 'A', ko: 'B' }, 'ko')).toEqual({
      title: 'B',
      lang: 'ko'
    })
  })

  it('falls back to ko-ro when ko script is absent', () => {
    expect(pickOriginalTitle({
      en: 'The Stellar Swordmaster',
      'ko-ro': 'Byeol eul Pumeun Swordmaster'
    })).toEqual({
      title: 'Byeol eul Pumeun Swordmaster',
      lang: 'ko-ro'
    })
  })

  it('falls through priority chain when hinted language is absent', () => {
    expect(pickOriginalTitle({ ja: 'A', en: 'B' }, 'ko')).toEqual({
      title: 'A',
      lang: 'ja'
    })
  })
})

describe('buildMetadataMatchKey', () => {
  it('requires both author and year', () => {
    expect(buildMetadataMatchKey('Hong Jacga', 2020)).toBe('hongjacga|2020')
    expect(buildMetadataMatchKey('Hong Jacga', null)).toBeNull()
    expect(buildMetadataMatchKey(null, 2020)).toBeNull()
  })

  it('normalizes author punctuation', () => {
    expect(buildMetadataMatchKey('Hong, Jacga', 2020)).toBe('hongjacga|2020')
  })

  it('unifies entries with different English titles', () => {
    const keyA = buildMetadataMatchKey('Hong Jacga', 2020)
    const keyB = buildMetadataMatchKey('Hong Jac-ga', 2020)
    expect(keyA).toBe(keyB)
  })
})

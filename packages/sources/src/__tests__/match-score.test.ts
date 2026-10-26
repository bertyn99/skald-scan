import { describe, expect, it } from 'vitest'
import { normalizeMatchKey } from '@skald-scan/shared'

import {
  buildLocalInventory,
  collectDescriptionTexts,
  foldMatchKey,
  foldedStringSim,
  scoreFallbackCandidate,
  type FallbackCandidateInput
} from '../match-score'

function candidate(overrides: Partial<FallbackCandidateInput> = {}): FallbackCandidateInput {
  return {
    sourceId: 'comick',
    sourceMangaId: 'star-embracing',
    title: 'Star-Embracing Swordmaster',
    description: null,
    coverUrl: null,
    descriptionSource: 'missing',
    ...overrides
  }
}

describe('match-score', () => {
  it('foldMatchKey stays identical to shared normalizeMatchKey', () => {
    const samples = [
      'Solo Leveling',
      '俺だけレベルアップな件',
      'Re:Zero',
      'Solo Leveling!?',
      'Berserk Vol.1',
      'Official Edition Solo Leveling',
      null,
      '',
      '   ',
      undefined,
      'SOLO Leveling',
      'ソロ・レベリング！',
      'Berserk 10',
      'Star-Fostered Swordmaster'
    ]

    for (const sample of samples) {
      expect(foldMatchKey(sample)).toBe(normalizeMatchKey(sample))
    }
  })

  it('collectDescriptionTexts reads contract description and translations', () => {
    const texts = collectDescriptionTexts('Hero synopsis', {
      titles: { en: 'Title' },
      descriptions: { en: 'English blurb', ko: 'Korean blurb' },
      altTitles: {},
      tags: {}
    })

    expect(texts).toEqual(['Hero synopsis', 'English blurb', 'Korean blurb'])
  })

  it('exact match-key scores High', () => {
    const local = buildLocalInventory({
      title: 'Solo Leveling',
      description: 'A hunter story'
    })

    const score = scoreFallbackCandidate(local, candidate({
      title: 'Solo Leveling',
      description: 'Different words entirely'
    }))

    expect(score.tier).toBe('high')
    expect(score.exactKeyMatch).toBe(true)
  })

  it('Fostered vs Embracing with similar descriptions scores Mid', () => {
    const local = buildLocalInventory({
      title: 'Star-Fostered Swordmaster',
      description: 'A swordmaster is reborn into a noble family and trains to protect his house.'
    })

    const score = scoreFallbackCandidate(local, candidate({
      title: 'Star-Embracing Swordmaster',
      description: 'A swordmaster reborn into a noble family trains to defend his household.'
    }))

    expect(score.tier).toBe('mid')
    expect(score.exactKeyMatch).toBe(false)
    expect(score.descriptionScore).toBeGreaterThan(0)
  })

  it('weak title with similar genre blurb stays Low', () => {
    const local = buildLocalInventory({
      title: 'Star-Fostered Swordmaster',
      description: 'A swordmaster is reborn into a noble family.'
    })

    const score = scoreFallbackCandidate(local, candidate({
      title: 'Academy Genius Swordmaster',
      description: 'A swordmaster is reborn into a noble family.'
    }))

    expect(score.tier).toBe('low')
  })

  it('foldedStringSim is higher than token Jaccard for Fostered vs Embracing', () => {
    const sim = foldedStringSim('Star-Fostered Swordmaster', 'Star-Embracing Swordmaster')
    expect(sim).toBeGreaterThan(0.45)
  })

  it('soft high combined without exact key stays Mid', () => {
    const local = buildLocalInventory({
      title: 'Tower of God',
      description: 'Climb the tower.'
    })

    const score = scoreFallbackCandidate(local, candidate({
      title: 'Tower of Gods',
      description: 'Climb the tower to find answers.'
    }))

    expect(score.tier).not.toBe('high')
    expect(score.exactKeyMatch).toBe(false)
  })

  it('matching Part listing scores High even when Official is stripped', () => {
    const local = buildLocalInventory({
      title: 'Ascendance of a Bookworm: Part 4 (Official)',
      description: 'Rozemyne has awoken from her two-year slumber.'
    })

    const score = scoreFallbackCandidate(local, candidate({
      sourceId: 'weebcentral',
      title: 'Ascendance of a Bookworm: Part 4',
      description: 'Rozemyne has awoken from her two-year slumber.'
    }))

    expect(score.tier).toBe('high')
    expect(score.exactKeyMatch).toBe(true)
  })

  it('rejects a Novel listing for a Part manga even when the series title overlaps', () => {
    const local = buildLocalInventory({
      title: 'Ascendance of a Bookworm: Part 4 (Official)',
      description: 'Rozemyne has awoken from her two-year slumber.'
    })

    const score = scoreFallbackCandidate(local, candidate({
      sourceId: 'mangahere',
      title: 'Ascendance of a Bookworm (Novel)',
      description: null
    }))

    expect(score.tier).toBe('low')
    expect(score.reason).toMatch(/format|novel/i)
  })

  it('rejects a different Part number for the same series', () => {
    const local = buildLocalInventory({
      title: 'Ascendance of a Bookworm: Part 4 (Official)',
      description: 'Rozemyne has awoken from her two-year slumber.'
    })

    const score = scoreFallbackCandidate(local, candidate({
      sourceId: 'weebcentral',
      title: 'Ascendance of a Bookworm: Part 1',
      description: 'The same series, earlier part.'
    }))

    expect(score.tier).toBe('low')
    expect(score.reason).toMatch(/part/i)
  })
})

import { describe, expect, it } from 'vitest'

import { chapterPageFileName, parseChapterArg, parseQualityEvalArgs } from '../quality-eval/run.ts'

describe('parseQualityEvalArgs', () => {
  it('requires --input or --chapter', () => {
    expect(() => parseQualityEvalArgs([])).toThrow(/--input/)
  })

  it('rejects --input together with --chapter', () => {
    expect(() => parseQualityEvalArgs(['--input', './corpus', '--chapter', 'mangapill:2-10001000/one-piece-chapter-1']))
      .toThrow(/not both/)
  })

  it('parses a quality sweep around ingest q76 method 6', () => {
    const options = parseQualityEvalArgs([
      '--input',
      '/tmp/corpus',
      '--qualities',
      '70,76,80',
      '--method',
      '6',
      '--out',
      '/tmp/out'
    ])

    expect(options).toEqual({
      inputDir: '/tmp/corpus',
      chapters: [],
      pages: 4,
      outputDir: '/tmp/out',
      qualities: [70, 76, 80],
      method: 6,
      skipSsimulacra2: false,
      help: false
    })
  })

  it('defaults qualities to a fine ladder around production q76 method 6', () => {
    const options = parseQualityEvalArgs(['-i', './pages'])
    expect(options.qualities).toEqual([70, 72, 74, 76, 78, 80])
    expect(options.method).toBe(6)
    expect(options.pages).toBe(4)
    expect(options.outputDir).toBe('.tmp/ingest-quality-eval')
  })

  it('parses repeatable --chapter with sourceId:chapterId', () => {
    const options = parseQualityEvalArgs([
      '--chapter',
      'mangapill:2-10001000/one-piece-chapter-1',
      '--chapter=mangahere:star_fostered_swordmaster/c031',
      '--pages',
      '6'
    ])
    expect(options.chapters).toEqual([
      { sourceId: 'mangapill', sourceChapterId: '2-10001000/one-piece-chapter-1' },
      { sourceId: 'mangahere', sourceChapterId: 'star_fostered_swordmaster/c031' }
    ])
    expect(options.pages).toBe(6)
    expect(options.inputDir).toBe('')
  })

  it('rejects malformed --chapter and out-of-range --pages', () => {
    expect(() => parseQualityEvalArgs(['--chapter', 'mangapill'])).toThrow(/<sourceId>:<sourceChapterId>/)
    expect(() => parseQualityEvalArgs(['--chapter', ':chapter'])).toThrow(/<sourceId>:<sourceChapterId>/)
    expect(() => parseQualityEvalArgs(['--chapter', 'mangapill:x', '--pages', '0'])).toThrow(/--pages/)
    expect(() => parseQualityEvalArgs(['--chapter', 'mangapill:x', '--pages', '11'])).toThrow(/--pages/)
  })

  it('builds filesystem-safe corpus file names from chapter ids', () => {
    const chapter = { sourceId: 'mangapill', sourceChapterId: '2-10001000/one-piece-chapter-1' }
    expect(chapterPageFileName(chapter, 1, 'image/jpeg'))
      .toBe('mangapill-2-10001000-one-piece-chapter-1-p001.jpg')
    expect(chapterPageFileName(chapter, 12, 'image/webp'))
      .toBe('mangapill-2-10001000-one-piece-chapter-1-p012.webp')
  })

  it('keeps everything after the first colon in the chapter id', () => {
    expect(parseChapterArg('weebcentral:a:b:c')).toEqual({
      sourceId: 'weebcentral',
      sourceChapterId: 'a:b:c'
    })
  })

  it('sets help without requiring input', () => {
    expect(parseQualityEvalArgs(['--help'])).toMatchObject({ help: true })
  })

  it('can skip SSIMULACRA2', () => {
    expect(parseQualityEvalArgs(['-i', './pages', '--skip-ssimulacra2']).skipSsimulacra2).toBe(true)
  })

  it('ignores a passthrough -- from pnpm', () => {
    expect(parseQualityEvalArgs(['--', '--help'])).toMatchObject({ help: true })
  })
})

import { describe, expect, it } from 'vitest'

import { encodePngRgba, parseSsimulacra2Stdout, scoreSsimulacra2 } from '../quality-eval/ssimulacra2.ts'

describe('parseSsimulacra2Stdout', () => {
  it('reads a lone score', () => {
    expect(parseSsimulacra2Stdout('72.416\n')).toBeCloseTo(72.416)
  })

  it('reads the last token when the binary prints extra text', () => {
    expect(parseSsimulacra2Stdout('ssimulacra2: 81.2\n')).toBeCloseTo(81.2)
  })

  it('rejects empty output', () => {
    expect(() => parseSsimulacra2Stdout('')).toThrow(/unexpected output/)
  })

  it('writes a PNG signature for RGBA rasters', () => {
    const png = encodePngRgba({
      data: new Uint8ClampedArray([10, 20, 30, 255]),
      width: 1,
      height: 1
    })
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })
})

describe('scoreSsimulacra2 missing binary', () => {
  it('returns null instead of throwing when the bin resolves through a file (ENOTDIR)', async () => {
    // /etc/hostname is a file, so spawning "<file>/ssimulacra2" reports ENOTDIR —
    // the same code WSL emits when a PATH entry is cmd.exe.
    const score = await scoreSsimulacra2(
      { data: new Uint8ClampedArray([0, 0, 0, 255]), width: 1, height: 1 },
      { data: new Uint8ClampedArray([0, 0, 0, 255]), width: 1, height: 1 },
      '/etc/hostname/ssimulacra2'
    )
    expect(score).toBeNull()
  })
})

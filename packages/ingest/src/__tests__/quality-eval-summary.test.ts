import { describe, expect, it } from 'vitest'

import { summarizeQualityEval } from '../quality-eval/run.ts'

describe('summarizeQualityEval', () => {
  it('averages bytes and scores per profile and compares against q76 method 6', () => {
    const summary = summarizeQualityEval([
      {
        image: 'a.png',
        sourceBytes: 1000,
        variants: [
          {
            profileId: 'webp-q74-method6',
            quality: 74,
            method: 6,
            bytes: 400,
            psnr: 40,
            ssim: 0.96,
            ssimulacra2: 70
          },
          {
            profileId: 'webp-q80-method6',
            quality: 80,
            method: 6,
            bytes: 500,
            psnr: 42,
            ssim: 0.98,
            ssimulacra2: 78
          }
        ]
      },
      {
        image: 'b.png',
        sourceBytes: 2000,
        variants: [
          {
            profileId: 'webp-q74-method6',
            quality: 74,
            method: 6,
            bytes: 600,
            psnr: 38,
            ssim: 0.94,
            ssimulacra2: 66
          },
          {
            profileId: 'webp-q80-method6',
            quality: 80,
            method: 6,
            bytes: 700,
            psnr: 40,
            ssim: 0.96,
            ssimulacra2: 74
          }
        ]
      }
    ])

    expect(summary).toEqual([
      {
        profileId: 'webp-q74-method6',
        quality: 74,
        method: 6,
        avgBytes: 500,
        avgPsnr: 39,
        avgSsim: 0.95,
        avgSsimulacra2: 68,
        bytesRatioVsBaseline: null,
        ssimDeltaVsBaseline: null
      },
      {
        profileId: 'webp-q80-method6',
        quality: 80,
        method: 6,
        avgBytes: 600,
        avgPsnr: 41,
        avgSsim: 0.97,
        avgSsimulacra2: 76,
        bytesRatioVsBaseline: 1.2,
        ssimDeltaVsBaseline: 0.02
      }
    ])
  })
})

import {
  APP_REPORT_USER_LIMIT_PER_DAY,
  assertAppReportWriteAllowed,
  assertProposalWriteAllowed,
  assertReportWriteAllowed,
  createInboxRateLimitStore,
  MemoryInboxRateLimitStore,
  PROPOSAL_USER_LIMIT_PER_DAY,
  REPORT_MANGA_LIMIT_PER_DAY,
  REPORT_USER_LIMIT_PER_DAY
} from '../utils/inbox-rate-limit'
import { describe, expect, it } from 'vitest'

describe('inbox rate limit', () => {
  it('allows up to the proposal daily cap then rejects', async () => {
    const store = new MemoryInboxRateLimitStore()
    for (let i = 0; i < PROPOSAL_USER_LIMIT_PER_DAY; i++) {
      await expect(assertProposalWriteAllowed(store, 'user-1')).resolves.toBeUndefined()
    }
    await expect(assertProposalWriteAllowed(store, 'user-1')).rejects.toMatchObject({
      statusCode: 429
    })
  })

  it('allows up to the report per-user cap then rejects', async () => {
    const store = new MemoryInboxRateLimitStore()
    for (let i = 0; i < REPORT_USER_LIMIT_PER_DAY; i++) {
      await expect(assertReportWriteAllowed(store, 'user-1', `manga-${i}`)).resolves.toBeUndefined()
    }
    await expect(assertReportWriteAllowed(store, 'user-1', 'manga-x')).rejects.toMatchObject({
      statusCode: 429
    })
  })

  it('allows up to the report per-manga cap then rejects', async () => {
    const store = new MemoryInboxRateLimitStore()
    for (let i = 0; i < REPORT_MANGA_LIMIT_PER_DAY; i++) {
      await expect(assertReportWriteAllowed(store, `user-${i}`, 'manga-1')).resolves.toBeUndefined()
    }
    await expect(assertReportWriteAllowed(store, 'user-extra', 'manga-1')).rejects.toMatchObject({
      statusCode: 429
    })
  })

  it('allows up to the app-report daily cap then rejects', async () => {
    const store = new MemoryInboxRateLimitStore()
    for (let i = 0; i < APP_REPORT_USER_LIMIT_PER_DAY; i++) {
      await expect(assertAppReportWriteAllowed(store, 'user-1')).resolves.toBeUndefined()
    }
    await expect(assertAppReportWriteAllowed(store, 'user-1')).rejects.toMatchObject({
      statusCode: 429
    })
  })

  it('creates a memory store when CACHE is absent', () => {
    expect(createInboxRateLimitStore()).toBeInstanceOf(MemoryInboxRateLimitStore)
  })
})

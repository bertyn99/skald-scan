import { describe, expect, it } from 'vitest'

import cancelJobHandler from '../api/admin/jobs/[jobId]/cancel.post'

import {
  createAdminEvent,
  createReaderEvent,
  expectThrowWithStatus
} from './fixtures'

describe('POST /api/admin/jobs/:jobId/cancel', () => {
  it('requires admin role', async () => {
    const event = createReaderEvent({
      params: { jobId: 'job-1' }
    })

    await expectThrowWithStatus(403)(() => cancelJobHandler(event))
  })

  it('returns 404 when the job does not exist', async () => {
    const event = createAdminEvent({
      params: { jobId: 'missing-job' }
    })

    await expectThrowWithStatus(404)(() => cancelJobHandler(event))
  })
})

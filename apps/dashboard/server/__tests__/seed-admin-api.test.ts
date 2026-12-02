import { beforeEach, describe, expect, it, vi } from 'vitest'

import seedAdminPostHandler from '../api/admin/seed-admin.post'

import {
  createAdminEvent,
  createAnonymousEvent,
  createReaderEvent,
  expectThrowWithStatus
} from './fixtures'

const { mockRunTask, mockCountEnabledAdmins } = vi.hoisted(() => ({
  mockRunTask: vi.fn(),
  mockCountEnabledAdmins: vi.fn()
}))

vi.mock('nitropack/runtime', () => ({
  runTask: mockRunTask
}))

vi.mock('../queries/auth', () => ({
  countEnabledAdmins: mockCountEnabledAdmins
}))

const seedCreated = {
  result: 'created',
  userId: 'user-new',
  email: 'admin@skald-scan.test',
  name: 'Skald Admin',
  source: 'default'
}

describe('POST /api/admin/seed-admin', () => {
  beforeEach(() => {
    mockRunTask.mockReset()
    mockCountEnabledAdmins.mockReset()
    mockRunTask.mockResolvedValue(seedCreated)
  })

  it('bootstraps by running the nitro task when no enabled admin exists', async () => {
    mockCountEnabledAdmins.mockResolvedValue(0)
    const event = createAnonymousEvent({ body: {} })

    const result = await seedAdminPostHandler(event)

    expect(mockRunTask).toHaveBeenCalledWith('seed-admin', {
      payload: {},
      context: event.context
    })
    expect(result).toEqual(seedCreated)
  })

  it('ignores request-body credentials during unauthenticated bootstrap', async () => {
    mockCountEnabledAdmins.mockResolvedValue(0)
    const event = createAnonymousEvent({
      body: {
        email: 'ops@example.com',
        password: 'ops-password',
        name: 'Ops Admin'
      }
    })

    await seedAdminPostHandler(event)

    expect(mockRunTask).toHaveBeenCalledWith('seed-admin', {
      payload: {},
      context: event.context
    })
  })

  it('forwards optional credentials when called by an authenticated admin', async () => {
    mockCountEnabledAdmins.mockResolvedValue(1)
    const event = createAdminEvent({
      body: {
        email: 'ops@example.com',
        password: 'ops-password',
        name: 'Ops Admin'
      }
    })

    await seedAdminPostHandler(event)

    expect(mockRunTask).toHaveBeenCalledWith('seed-admin', {
      payload: {
        email: 'ops@example.com',
        password: 'ops-password',
        name: 'Ops Admin'
      },
      context: event.context
    })
  })

  it('rejects anonymous callers once an admin already exists', async () => {
    mockCountEnabledAdmins.mockResolvedValue(1)
    const event = createAnonymousEvent({ body: {} })

    await expectThrowWithStatus(401)(() => seedAdminPostHandler(event))
    expect(mockRunTask).not.toHaveBeenCalled()
  })

  it('rejects readers once an admin already exists', async () => {
    mockCountEnabledAdmins.mockResolvedValue(1)
    const event = createReaderEvent({ body: {} })

    await expectThrowWithStatus(403)(() => seedAdminPostHandler(event))
    expect(mockRunTask).not.toHaveBeenCalled()
  })

  it('allows an admin to re-run the nitro task', async () => {
    mockCountEnabledAdmins.mockResolvedValue(1)
    mockRunTask.mockResolvedValue({
      ...seedCreated,
      result: 'exists'
    })
    const event = createAdminEvent({ body: {} })

    const result = await seedAdminPostHandler(event)

    expect(mockRunTask).toHaveBeenCalledWith('seed-admin', {
      payload: {},
      context: event.context
    })
    expect(result).toEqual({
      ...seedCreated,
      result: 'exists'
    })
  })

  it('maps a task error string to HTTP 500', async () => {
    mockCountEnabledAdmins.mockResolvedValue(0)
    mockRunTask.mockResolvedValue({ result: 'error: signUpEmail failed' })
    const event = createAnonymousEvent({ body: {} })

    await expectThrowWithStatus(500)(() => seedAdminPostHandler(event))
  })
})

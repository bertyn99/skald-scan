import { UserRole } from '@skald-scan/shared'
import { describe, expect, it, vi, beforeEach } from 'vitest'

import { DEFAULT_SEED_ADMIN, resolveSeedAdminCredentials } from '../seed/credentials'
import { ensureSeedAdmin } from '../seed/seed-admin'

const mockSelect = vi.fn()
const mockUpdate = vi.fn()
const mockFrom = vi.fn()
const mockWhere = vi.fn()
const mockGet = vi.fn()
const mockSet = vi.fn()
const signUpEmail = vi.fn()

vi.mock('../utils/drizzle', () => ({
  useDrizzle: () => ({
    select: mockSelect,
    update: mockUpdate
  })
}))

vi.mock('../utils/auth', () => ({
  createAuth: () => ({
    api: {
      signUpEmail
    }
  })
}))

describe('resolveSeedAdminCredentials', () => {
  it('falls back to documented dev defaults', () => {
    expect(resolveSeedAdminCredentials()).toEqual(DEFAULT_SEED_ADMIN)
  })

  it('prefers explicit source values', () => {
    expect(resolveSeedAdminCredentials({
      SEED_ADMIN_EMAIL: 'ops@example.com',
      SEED_ADMIN_PASSWORD: 'secret',
      SEED_ADMIN_NAME: 'Ops'
    })).toEqual({
      email: 'ops@example.com',
      password: 'secret',
      name: 'Ops'
    })
  })

  it('payload overrides env defaults', () => {
    expect(resolveSeedAdminCredentials({
      SEED_ADMIN_EMAIL: 'ops@example.com',
      SEED_ADMIN_PASSWORD: 'secret',
      SEED_ADMIN_NAME: 'Ops'
    }, {
      email: 'custom@example.com',
      password: 'custom-password',
      name: 'Custom Admin'
    })).toEqual({
      email: 'custom@example.com',
      password: 'custom-password',
      name: 'Custom Admin'
    })
  })
})

describe('ensureSeedAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    mockSelect.mockReturnValue({ from: mockFrom })
    mockFrom.mockReturnValue({ where: mockWhere })
    mockWhere.mockReturnValue({ get: mockGet })

    mockUpdate.mockReturnValue({ set: mockSet })
    mockSet.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) })

    signUpEmail.mockResolvedValue({ user: { id: 'user-new' } })
  })

  it('creates a new admin when the email is missing', async () => {
    mockGet.mockResolvedValue(null)

    const result = await ensureSeedAdmin({ DB: {} as never })

    expect(signUpEmail).toHaveBeenCalledWith({
      body: {
        name: DEFAULT_SEED_ADMIN.name,
        email: DEFAULT_SEED_ADMIN.email,
        password: DEFAULT_SEED_ADMIN.password
      }
    })
    expect(mockUpdate).toHaveBeenCalled()
    expect(mockSet).toHaveBeenCalledWith(expect.objectContaining({
      role: UserRole.Admin,
      emailVerified: true
    }))
    expect(result).toEqual({
      status: 'created',
      userId: 'user-new',
      email: DEFAULT_SEED_ADMIN.email
    })
  })

  it('returns exists when the seeded admin is already present', async () => {
    mockGet.mockResolvedValue({ id: 'user-admin', role: UserRole.Admin })

    const result = await ensureSeedAdmin({ DB: {} as never })

    expect(signUpEmail).not.toHaveBeenCalled()
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(result).toEqual({
      status: 'exists',
      userId: 'user-admin',
      email: DEFAULT_SEED_ADMIN.email
    })
  })

  it('promotes an existing reader account to admin', async () => {
    mockGet.mockResolvedValue({ id: 'user-reader', role: UserRole.Reader })

    const result = await ensureSeedAdmin({ DB: {} as never })

    expect(signUpEmail).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalled()
    expect(result).toEqual({
      status: 'promoted',
      userId: 'user-reader',
      email: DEFAULT_SEED_ADMIN.email
    })
  })

  it('creates admin from payload credentials', async () => {
    mockGet.mockResolvedValue(null)

    const result = await ensureSeedAdmin({ DB: {} as never }, {
      email: 'ops@example.com',
      password: 'ops-password',
      name: 'Ops Admin'
    })

    expect(signUpEmail).toHaveBeenCalledWith({
      body: {
        name: 'Ops Admin',
        email: 'ops@example.com',
        password: 'ops-password'
      }
    })
    expect(result).toEqual({
      status: 'created',
      userId: 'user-new',
      email: 'ops@example.com'
    })
  })
})

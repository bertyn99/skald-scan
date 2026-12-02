import { describe, expect, it } from 'vitest'

import { isAllowedBffRequest } from '../utils/bff-allowlist'

describe('isAllowedBffRequest', () => {
  it('allows catalog reads the reader actually uses', () => {
    expect(isAllowedBffRequest('GET', '/api/manga')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/manga/m1')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/manga/m1/cover')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/manga/m1/chapters/c1/download')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/discover')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/home')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/cover/external')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/health')).toBe(true)
  })

  it('allows Member Library, Like, progress, and session endpoints', () => {
    expect(isAllowedBffRequest('GET', '/api/my-library')).toBe(true)
    expect(isAllowedBffRequest('POST', '/api/my-library/m1')).toBe(true)
    expect(isAllowedBffRequest('DELETE', '/api/my-library/m1')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/me/engagement')).toBe(true)
    expect(isAllowedBffRequest('POST', '/api/manga/m1/like')).toBe(true)
    expect(isAllowedBffRequest('DELETE', '/api/manga/m1/like')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/reading-progress')).toBe(true)
    expect(isAllowedBffRequest('PUT', '/api/reading-progress')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/reading-progress/m1')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/users/me')).toBe(true)
    expect(isAllowedBffRequest('PUT', '/api/users/me/preferences')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/reading-preferences')).toBe(true)
    expect(isAllowedBffRequest('PUT', '/api/reading-preferences')).toBe(true)
    expect(isAllowedBffRequest('DELETE', '/api/reading-preferences/m1')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/proposals')).toBe(true)
    expect(isAllowedBffRequest('POST', '/api/proposals')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/reports')).toBe(true)
    expect(isAllowedBffRequest('POST', '/api/reports')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/app-reports')).toBe(true)
    expect(isAllowedBffRequest('POST', '/api/app-reports')).toBe(true)
  })

  it('allows Better Auth under /api/auth', () => {
    expect(isAllowedBffRequest('POST', '/api/auth/sign-in/email')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/auth/session')).toBe(true)
  })

  it('ignores query strings when matching', () => {
    expect(isAllowedBffRequest('GET', '/api/manga?q=solo&lang=en')).toBe(true)
    expect(isAllowedBffRequest('GET', '/api/me/engagement?mangaIds=m1,m2')).toBe(true)
  })

  it('denies Admin Catalog operations and other dashboard-only surfaces', () => {
    expect(isAllowedBffRequest('POST', '/api/manga')).toBe(false)
    expect(isAllowedBffRequest('PUT', '/api/manga/m1')).toBe(false)
    expect(isAllowedBffRequest('DELETE', '/api/manga/m1')).toBe(false)
    expect(isAllowedBffRequest('POST', '/api/manga/m1/cover')).toBe(false)
    expect(isAllowedBffRequest('POST', '/api/manga/m1/sync')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/sources/search')).toBe(false)
    expect(isAllowedBffRequest('POST', '/api/sources/import')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/storage/browse')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/admin/users')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/auth/admin/list-users')).toBe(false)
    expect(isAllowedBffRequest('POST', '/api/auth/admin/set-role')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/admin/homepage')).toBe(false)
    expect(isAllowedBffRequest('PUT', '/api/admin/homepage')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/admin/inbox')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/admin/proposals')).toBe(false)
    expect(isAllowedBffRequest('POST', '/api/admin/proposals/p1/accept')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/admin/reports')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/admin/app-reports')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/mangadex/search')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/')).toBe(false)
  })

  it('rejects path traversal and encoded dot-segment bypasses', () => {
    expect(isAllowedBffRequest('GET', '/api/auth/../admin/users')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/manga/%2e%2e/admin/users')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/manga//cover')).toBe(false)
    expect(isAllowedBffRequest('GET', '/api/manga/foo\\bar')).toBe(false)
  })
})

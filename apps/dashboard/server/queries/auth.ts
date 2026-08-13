import {
  UserRole,
  sessions,
  users,
  type User
} from '@skald-scan/shared'
import { and, count, eq, gt, sql } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

export type AuthUserIdentity = Pick<User, 'id' | 'role'>
export type AuthUserAdminRow = Pick<User, 'id' | 'role' | 'disabled'>
export type AuthUserPublicRow = Pick<User, 'id' | 'email' | 'name' | 'role'>
export type AuthUserUpdatedRow = Pick<User, 'id' | 'email' | 'name' | 'role' | 'disabled'>
export type AdminUserListRow = Pick<User, 'id' | 'email' | 'name' | 'role' | 'imageUrl' | 'createdAt'>


export async function findUserByEmail(
  db: DrizzleD1Database,
  email: string
): Promise<AuthUserIdentity | null> {
  const row = await db.query.users.findFirst({
    where: { email },
    columns: { id: true, role: true }
  })
  return row ?? null
}

export async function findUserAdminById(
  db: DrizzleD1Database,
  userId: string
): Promise<AuthUserAdminRow | null> {
  const row = await db.query.users.findFirst({
    where: { id: userId },
    columns: { id: true, role: true, disabled: true }
  })
  return row ?? null
}

export async function findUserPublicById(
  db: DrizzleD1Database,
  userId: string
): Promise<AuthUserPublicRow | null> {
  const row = await db.query.users.findFirst({
    where: { id: userId },
    columns: { id: true, email: true, name: true, role: true }
  })
  return row ?? null
}

export async function findUserUpdatedById(
  db: DrizzleD1Database,
  userId: string
): Promise<AuthUserUpdatedRow | null> {
  const row = await db.query.users.findFirst({
    where: { id: userId },
    columns: { id: true, email: true, name: true, role: true, disabled: true }
  })
  return row ?? null
}

export async function listAdminUsers(
  db: DrizzleD1Database,
  limit: number
): Promise<AdminUserListRow[]> {
  return db.query.users.findMany({
    columns: {
      id: true,
      email: true,
      name: true,
      role: true,
      imageUrl: true,
      createdAt: true
    },
    orderBy: { createdAt: 'desc' },
    limit
  })
}

export async function countUsers(db: DrizzleD1Database): Promise<number> {
  const row = await db.select({ count: count() }).from(users).get()
  return Number(row?.count) || 0
}

export async function countEnabledAdmins(db: DrizzleD1Database): Promise<number> {
  const row = await db.select({ count: count() })
    .from(users)
    .where(and(eq(users.role, UserRole.Admin), eq(users.disabled, false)))
    .get()
  return Number(row?.count) || 0
}

export async function countDistinctActiveSessionUsers(
  db: DrizzleD1Database,
  since: Date
): Promise<number> {
  const row = await db.select({ count: sql<number>`count(distinct ${sessions.userId})` })
    .from(sessions)
    .where(gt(sessions.expiresAt, since))
    .get()
  return Number(row?.count) || 0
}

export async function updateUserPreferredLanguage(
  db: DrizzleD1Database,
  userId: string,
  preferredLanguage: string
): Promise<void> {
  await db.update(users).set({ preferredLanguage }).where(eq(users.id, userId))
}

export async function updateUserDisabled(
  db: DrizzleD1Database,
  userId: string,
  disabled: boolean
): Promise<void> {
  await db.update(users).set({ disabled }).where(eq(users.id, userId))
}

export async function updateUserRole(
  db: DrizzleD1Database,
  userId: string,
  role: UserRole
): Promise<void> {
  await db.update(users).set({ role }).where(eq(users.id, userId))
}

export async function promoteUserToAdmin(
  db: DrizzleD1Database,
  userId: string
): Promise<void> {
  await db.update(users)
    .set({
      role: UserRole.Admin,
      emailVerified: true,
      updatedAt: new Date()
    })
    .where(eq(users.id, userId))
}

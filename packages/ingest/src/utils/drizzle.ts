import { authRelations } from '@skald-scan/shared/auth-relations'
import { drizzle, type DrizzleD1Database as DrizzleD1Client } from 'drizzle-orm/d1'

export type D1Binding = Parameters<typeof drizzle>[0]
export type DrizzleD1Database = DrizzleD1Client<typeof authRelations>

const drizzleByBinding = new WeakMap<D1Binding, DrizzleD1Database>()

export function useDrizzle(binding: D1Binding): DrizzleD1Database {
  let db = drizzleByBinding.get(binding)

  if (!db) {
    // Auth-only relations for Better Auth relations-v2 (`db.query`); catalog stays SQL-builder.
    db = drizzle(binding, { relations: authRelations })
    drizzleByBinding.set(binding, db)
  }

  return db
}

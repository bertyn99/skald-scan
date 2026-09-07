import { authRelations } from '@skald-scan/shared/auth-relations'
import { drizzle, type DrizzleD1Database as DrizzleD1Client } from 'drizzle-orm/d1'

export type D1DatabaseBinding = Parameters<typeof drizzle>[0]
export type DrizzleD1Database = DrizzleD1Client<typeof authRelations>
/** Worker D1 binding, or a drizzle client already built (sqlite-proxy HTTP). */
export type D1Binding = D1DatabaseBinding | DrizzleD1Database

const drizzleByBinding = new WeakMap<D1DatabaseBinding, DrizzleD1Database>()

function isD1DatabaseBinding(binding: D1Binding): binding is D1DatabaseBinding {
  return typeof (binding as D1DatabaseBinding).prepare === 'function'
}

export function useDrizzle(binding: D1Binding): DrizzleD1Database {
  if (!isD1DatabaseBinding(binding)) {
    return binding
  }

  let db = drizzleByBinding.get(binding)

  if (!db) {
    // Auth-only relations for Better Auth relations-v2 (`db.query`); catalog stays SQL-builder.
    db = drizzle(binding, { relations: authRelations })
    drizzleByBinding.set(binding, db)
  }

  return db
}

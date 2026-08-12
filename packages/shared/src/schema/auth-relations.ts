import { defineRelations } from 'drizzle-orm'

import { accounts, sessions, users, verifications } from './auth'

/** Auth tables only — catalog/library stay SQL-builder (ADR 0002 / YGG-19). */
export const authSchema = {
  users,
  sessions,
  accounts,
  verifications
}

export const authRelations = defineRelations(authSchema, (r) => ({
  users: {
    sessions: r.many.sessions(),
    accounts: r.many.accounts()
  },
  sessions: {
    user: r.one.users({
      from: r.sessions.userId,
      to: r.users.id
    })
  },
  accounts: {
    user: r.one.users({
      from: r.accounts.userId,
      to: r.users.id
    })
  }
}))

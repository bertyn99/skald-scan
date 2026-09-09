import { defineEventHandler } from 'h3'

import { readValidatedBody, requireAdminRole } from '../../../utils/storage'
import { inviteUserBodySchema } from '../../../schemas/body'

type InviteResponse = {
  email: string
  token: string
  expiresAt: number
  signupUrl: string
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000

export default defineEventHandler(async (event): Promise<InviteResponse> => {
  await requireAdminRole(event)

  const { email } = await readValidatedBody(event, inviteUserBodySchema)

  // V1: generate a one-time invite token without DB storage or email sending.
  // V2: persist to an invites table and dispatch via email gateway.
  const token = crypto.randomUUID()
  const expiresAt = Date.now() + INVITE_TTL_MS

  return {
    email,
    token,
    expiresAt,
    signupUrl: `/auth/sign-in?invite=${token}`
  }
})

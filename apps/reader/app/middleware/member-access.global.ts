import type { MemberAccessMode } from '~/utils/member-access'

export default defineNuxtRouteMiddleware((to) => {
  const mode = (to.meta.memberAccess as MemberAccessMode | undefined) ?? 'guestOk'
  switch (mode) {
    case 'guestOk':
      return
    case 'requireMember':
      useMemberAccess()
      return
    default: {
      const _exhaustive: never = mode
      throw new Error(`Unhandled member access mode: ${String(_exhaustive)}`)
    }
  }
})

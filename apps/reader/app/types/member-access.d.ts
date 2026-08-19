import type { MemberAccessMode } from '~/utils/member-access'

declare module 'nuxt/schema' {
  interface PageMeta {
    memberAccess?: MemberAccessMode
  }
}

export {}

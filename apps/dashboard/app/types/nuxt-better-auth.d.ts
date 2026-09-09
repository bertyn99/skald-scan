import '#nuxt-better-auth'

declare module '#nuxt-better-auth' {
  interface AuthUser {
    role?: 'admin' | 'reader'
    disabled?: boolean | null
    preferredLanguage?: string | null
  }
}

export {}

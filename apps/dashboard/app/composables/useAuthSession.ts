// Re-exported type shared with admin UI. The auth client itself is provided
// by useAuthClient() in composables/useAuthClient.ts so SSR fetches have an
// absolute base URL.
export type AuthUser = {
  id: string
  email: string
  name?: string | null
  role: 'admin' | 'reader'
}

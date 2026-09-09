import { Language, isLanguageCode, parseAcceptLanguage } from '@skald-scan/shared'
import { readonly } from 'vue'

import { dashboardApi } from '~/utils/dashboardApi'

// Single source of truth for the reader's preferred manga language.
//
// Resolution priority on init():
//   1. ?lang= route query (handled by the page, not here)
//   2. user.preferredLanguage from useUserSession() (authenticated users;
//      fetched with fetchSession({ force: true }) so a preference change on
//      device A propagates to device B instead of being shadowed by a stale
//      cookie)
//   3. skald-lang cookie (anonymous users)
//   4. Accept-Language header (SSR only; browsers send it)
//   5. Language.En (final fallback)
const COOKIE_NAME = 'skald-lang'
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365

export const isValidLanguageCodeReader = isLanguageCode

export function useReaderLanguage() {
  const language = useState<string>('reader-lang', () => Language.En)
  const initialized = useState<boolean>('reader-lang-init', () => false)

  async function init(): Promise<void> {
    if (initialized.value) return

    // Nuxt composables must be called before the first await in this function.
    const cookie = useCookie<string | null>(COOKIE_NAME)
    const { requireMember } = useMemberAccess()
    const { user, fetchSession } = useUserSession()
    const headers = useRequestHeaders(['accept-language'])

    // Authenticated users: always refresh the session so a preference change
    // on another device wins over a stale local cookie.
    if (requireMember()) {
      try {
        await fetchSession({ force: true })
        const preferred = user.value?.preferredLanguage
        if (preferred && isLanguageCode(preferred)) {
          language.value = preferred
          initialized.value = true
          return
        }
      } catch {
        // fall through to cookie
      }
    }

    // Anonymous (or session fetch failed): cookie wins.
    if (cookie.value && isLanguageCode(cookie.value)) {
      language.value = cookie.value
      initialized.value = true
      return
    }

    // SSR-side Accept-Language ({} on the client — cookie path above covers that).
    const fromHeader = parseAcceptLanguage(headers['accept-language'])
    if (fromHeader) language.value = fromHeader

    initialized.value = true
  }

  async function setLanguage(next: string): Promise<void> {
    if (!isLanguageCode(next)) return
    language.value = next

    // Persist to cookie for anonymous users and SSR-side hydration.
    const cookie = useCookie<string>(COOKIE_NAME, {
      maxAge: COOKIE_MAX_AGE,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/'
    })
    cookie.value = next

    // Best-effort persist to the user profile. Anonymous users keep the cookie
    // as the source of truth on next load. Network errors are swallowed.
    const { requireMember, authHeaders } = useMemberAccess()
    const { fetchSession } = useUserSession()
    if (requireMember()) {
      await $fetch(dashboardApi('/users/me/preferences'), {
        method: 'PUT',
        headers: authHeaders.value,
        body: { language: next }
      }).catch(() => {})
      await fetchSession({ force: true }).catch(() => {})
    }
  }

  return { language: readonly(language), init, setLanguage }
}

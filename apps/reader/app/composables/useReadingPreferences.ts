import { ReadingMode, ImageQuality } from '@skald-scan/shared'
import type { ReadingPreference } from '@skald-scan/shared'

import { dashboardApi } from '~/utils/dashboardApi'

interface EffectivePrefs {
  readingMode: ReadingMode
  quality: ImageQuality
  precacheEnabled: boolean
}

const DEFAULT_PREFS: EffectivePrefs = {
  readingMode: ReadingMode.ContinuousVertical,
  quality: ImageQuality.Standard,
  precacheEnabled: false
}

const GUEST_KEY = 'skald-reading-prefs'

/**
 * Reading preferences composable with per-series overrides.
 *
 * - Authenticated users: global default (mangaId=null) + per-series overrides
 *   fetched from `GET /api/reading-preferences`. Updates via PUT, deletes via
 *   DELETE. `currentPrefs` resolves series-override → global → hardcoded
 *   default.
 * - Guests: single preference object in localStorage. No per-series overrides.
 */
export function useReadingPreferences(mangaId?: () => string) {
  const { authedFetch } = useAuthedFetch()
  const { requireMember } = useMemberAccess()

  const globalPrefs = useState<ReadingPreference | null>('reading-prefs-global', () => null)
  const seriesOverrides = useState<Record<string, ReadingPreference>>('reading-prefs-series', () => ({}))
  const loading = useState<boolean>('reading-prefs-loading', () => false)

  const mId = mangaId ? computed(mangaId) : ref<string | null>(null)

  const seriesPrefs = computed(() => {
    const id = mId.value
    if (!id) return null
    return seriesOverrides.value[id] ?? null
  })

  const currentPrefs = computed<EffectivePrefs>(() => {
    const source = seriesPrefs.value ?? globalPrefs.value
    if (source) {
      return {
        readingMode: source.readingMode as ReadingMode,
        quality: source.quality as ImageQuality,
        precacheEnabled: source.precacheEnabled
      }
    }
    return DEFAULT_PREFS
  })

  async function fetch() {
    loading.value = true

    // Guest — restore from localStorage
    if (!requireMember()) {
      try {
        const stored = localStorage.getItem(GUEST_KEY)
        if (stored) {
          const data = JSON.parse(stored) as Partial<EffectivePrefs>
          let readingMode = (data.readingMode ?? DEFAULT_PREFS.readingMode) as ReadingMode
          if (readingMode === ReadingMode.RtlPaged) {
            readingMode = ReadingMode.ContinuousVertical
          }
          globalPrefs.value = {
            id: 'guest',
            userId: 'guest',
            mangaId: null,
            readingMode,
            quality: data.quality ?? DEFAULT_PREFS.quality,
            precacheEnabled: data.precacheEnabled ?? DEFAULT_PREFS.precacheEnabled,
            createdAt: new Date(0),
            updatedAt: new Date(0)
          }
          if (readingMode !== data.readingMode) {
            localStorage.setItem(GUEST_KEY, JSON.stringify({
              readingMode,
              quality: data.quality ?? DEFAULT_PREFS.quality,
              precacheEnabled: data.precacheEnabled ?? DEFAULT_PREFS.precacheEnabled
            }))
          }
        }
      } catch {
        // localStorage unavailable or corrupt
      }
      loading.value = false
      return
    }

    // Authenticated — fetch from server
    try {
      const data = await authedFetch<{ items: ReadingPreference[] }>(
        dashboardApi('/reading-preferences'),
        { method: 'GET' }
      )
      const overrides: Record<string, ReadingPreference> = {}
      for (const item of data.items) {
        if (item.mangaId === null) {
          globalPrefs.value = item
        } else if (item.mangaId) {
          overrides[item.mangaId] = item
        }
      }
      seriesOverrides.value = overrides
    } catch {
      // Silent fail
    }
    loading.value = false
  }

  async function updatePrefs(
    prefs: Partial<EffectivePrefs>,
    seriesOverride = false
  ) {
    const next: EffectivePrefs = {
      readingMode: prefs.readingMode ?? currentPrefs.value.readingMode,
      quality: prefs.quality ?? currentPrefs.value.quality,
      precacheEnabled: prefs.precacheEnabled ?? currentPrefs.value.precacheEnabled
    }

    // Guest — localStorage (single object, no per-series)
    if (!requireMember()) {
      try {
        localStorage.setItem(GUEST_KEY, JSON.stringify(next))
        globalPrefs.value = {
          id: 'guest',
          userId: 'guest',
          mangaId: null,
          readingMode: next.readingMode,
          quality: next.quality,
          precacheEnabled: next.precacheEnabled,
          createdAt: new Date(0),
          updatedAt: new Date()
        }
      } catch {
        // localStorage full or unavailable
      }
      return
    }

    // Authenticated — PUT to server
    const body: {
      readingMode: string
      quality: string
      precacheEnabled: boolean
      mangaId?: string
    } = {
      readingMode: next.readingMode,
      quality: next.quality,
      precacheEnabled: next.precacheEnabled
    }
    if (seriesOverride && mId.value) {
      body.mangaId = mId.value
    }

    try {
      const data = await authedFetch<{ success: boolean, preference: ReadingPreference }>(
        dashboardApi('/reading-preferences'),
        { method: 'PUT', body }
      )
      if (data.preference) {
        if (data.preference.mangaId === null) {
          globalPrefs.value = data.preference
        } else if (data.preference.mangaId) {
          seriesOverrides.value = {
            ...seriesOverrides.value,
            [data.preference.mangaId]: data.preference
          }
        }
      }
    } catch {
      // Silent fail
    }
  }

  async function deleteSeriesPrefs() {
    const id = mId.value
    if (!id || !requireMember()) return

    try {
      await authedFetch(
        dashboardApi(`/reading-preferences/${encodeURIComponent(id)}`),
        { method: 'DELETE' }
      )
      const { [id]: _removed, ...rest } = seriesOverrides.value
      seriesOverrides.value = rest
    } catch {
      // Silent fail
    }
  }

  return {
    currentPrefs,
    globalPrefs,
    seriesPrefs,
    loading,
    fetch,
    updatePrefs,
    deleteSeriesPrefs
  }
}

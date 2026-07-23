export type EmberTheme = 'dark' | 'light' | 'amber' | 'contrast'

const STORAGE_KEY = 'skald-ember-theme'
const THEMES: EmberTheme[] = ['dark', 'light', 'amber', 'contrast']

function isEmberTheme(value: unknown): value is EmberTheme {
  return typeof value === 'string' && (THEMES as string[]).includes(value)
}

function applyDomTheme(theme: EmberTheme) {
  if (!import.meta.client) {
    return
  }

  const root = document.documentElement
  root.setAttribute('data-theme', theme)

  // Amber / contrast are dark surfaces; keep Nuxt UI `.dark` utilities aligned.
  if (theme === 'light') {
    root.classList.remove('dark')
  } else {
    root.classList.add('dark')
  }
}

/**
 * Ember Raven theme preference (dark / light / amber / contrast).
 * Syncs `data-theme` + Nuxt Color Mode so semantic utilities stay consistent.
 */
export function useEmberTheme() {
  const colorMode = useColorMode()
  const theme = useState<EmberTheme>('ember-theme', () => 'dark')

  function setTheme(next: EmberTheme) {
    theme.value = next
    applyDomTheme(next)

    if (import.meta.client) {
      localStorage.setItem(STORAGE_KEY, next)
    }

    // Keep @nuxtjs/color-mode preference in sync for light/dark components.
    colorMode.preference = next === 'light' ? 'light' : 'dark'
  }

  function initTheme() {
    if (!import.meta.client) {
      return
    }

    const stored = localStorage.getItem(STORAGE_KEY)
    const next = isEmberTheme(stored) ? stored : 'dark'
    setTheme(next)
  }

  return {
    theme: readonly(theme),
    themes: THEMES,
    setTheme,
    initTheme
  }
}

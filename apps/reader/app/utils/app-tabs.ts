export const APP_TABS = [
  { label: 'Home', to: '/', icon: 'i-lucide-house' },
  { label: 'Browse', to: '/browse', icon: 'i-lucide-compass' },
  { label: 'Library', to: '/library', icon: 'i-lucide-star' },
  { label: 'Profile', to: '/profile', icon: 'i-lucide-user' }
] as const

export type AppTab = (typeof APP_TABS)[number]
export type AppTabTo = AppTab['to']

export function isAppTabActive(path: string, tabTo: AppTabTo): boolean {
  switch (tabTo) {
    case '/':
      return path === '/'
    case '/browse':
      return path.startsWith('/browse')
        || path.startsWith('/search')
        || path.startsWith('/manga')
    case '/library':
      return path.startsWith('/library')
    case '/profile':
      return path.startsWith('/profile')
        || path.startsWith('/shelf')
        || path.startsWith('/downloads')
        || path.startsWith('/propose')
        || path.startsWith('/reports')
        || path.startsWith('/auth')
    default: {
      const _exhaustive: never = tabTo
      return _exhaustive
    }
  }
}

export function showAppTabBar(path: string): boolean {
  return !path.startsWith('/read/') && !path.startsWith('/auth/')
}

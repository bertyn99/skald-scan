import type { NavigationMenuItem } from '@nuxt/ui'

export function useAdminNav() {
  const route = useRoute()
  const { data: inbox } = useFetch<{ pendingProposals: number, pendingReports: number, pendingAppReports: number }>(
    '/api/admin/inbox',
    { default: () => ({ pendingProposals: 0, pendingReports: 0, pendingAppReports: 0 }) }
  )

  const inboxBadge = computed(() => {
    const total = (inbox.value?.pendingProposals ?? 0)
      + (inbox.value?.pendingReports ?? 0)
      + (inbox.value?.pendingAppReports ?? 0)
    return total > 0 ? total : undefined
  })

  const mainItems = computed<NavigationMenuItem[]>(() => [
    {
      label: 'Overview',
      icon: 'i-lucide-layout-dashboard',
      to: '/',
      active: route.path === '/'
    },
    {
      label: 'Library',
      icon: 'i-lucide-library',
      to: '/library',
      active: route.path.startsWith('/library')
    },
    {
      label: 'Homepage',
      icon: 'i-lucide-layout-template',
      to: '/homepage',
      active: route.path.startsWith('/homepage')
    },
    {
      label: 'Upload',
      icon: 'i-lucide-upload',
      to: '/upload',
      active: route.path === '/upload'
    },
    {
      label: 'Import',
      icon: 'i-lucide-download',
      to: '/import',
      active: route.path.startsWith('/import')
    },
    {
      label: 'Sources',
      icon: 'i-lucide-globe',
      to: '/sources',
      active: route.path.startsWith('/sources')
    },
    {
      label: 'Jobs',
      icon: 'i-lucide-list-checks',
      to: '/jobs',
      active: route.path.startsWith('/jobs')
    },
    {
      label: 'Inbox',
      icon: 'i-lucide-inbox',
      to: '/inbox',
      active: route.path.startsWith('/inbox'),
      badge: inboxBadge.value
    },
    {
      label: 'Settings',
      icon: 'i-lucide-settings',
      to: '/settings',
      active: route.path.startsWith('/settings')
    },
    {
      label: 'Users',
      icon: 'i-lucide-users',
      to: '/users',
      active: route.path.startsWith('/users')
    }
  ])

  return { mainItems }
}

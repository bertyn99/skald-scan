<script setup lang="ts">
import type { DropdownMenuItem, NavigationMenuItem } from '@nuxt/ui'
import { showAppTabBar } from '~/utils/app-tabs'

const route = useRoute()
const { user, loggedIn, ready, fetchSession } = useUserSession()
const { signOut } = useAuthSession()
const { isMember } = useMemberAccess()
const { initTheme } = useEmberTheme()
const { toggleSearch } = useSearchCommand()
const { openReport } = useAppBugReport()
const siteSettingsOpen = useState('site-settings-open', () => false)
const tabBarVisible = computed(() => showAppTabBar(route.path))

onMounted(() => {
  initTheme()
  if (!ready.value) {
    fetchSession()
  }
})

defineShortcuts({
  meta_k: () => {
    toggleSearch()
  }
})

const displayName = computed(() =>
  user.value?.name || user.value?.email?.split('@')[0] || 'Account'
)

const accountRole = computed(() => user.value?.role || 'reader')

const navItems = computed<NavigationMenuItem[]>(() => [
  {
    label: 'Browse',
    icon: 'i-lucide-compass',
    to: '/browse',
    active: route.path.startsWith('/browse') || route.path.startsWith('/search')
  },
  {
    label: 'Library',
    icon: 'i-lucide-star',
    to: '/library',
    active: route.path.startsWith('/library')
  }
])

function openSiteSettings() {
  siteSettingsOpen.value = true
}

const menuItems = computed<DropdownMenuItem[][]>(() => [
  [{
    label: displayName.value,
    description: user.value?.email,
    avatar: {
      alt: displayName.value,
      color: 'primary'
    },
    type: 'label'
  }],
  [
    {
      label: 'Profile',
      icon: 'i-lucide-user',
      to: '/profile'
    },
    {
      label: 'Your reports',
      icon: 'i-lucide-flag',
      to: '/reports'
    },
    {
      label: 'Settings',
      icon: 'i-lucide-settings',
      onSelect: () => openSiteSettings()
    }
  ],
  [
    { label: 'Library', icon: 'i-lucide-star', to: '/library' },
    { label: 'Continue', icon: 'i-lucide-bookmark', to: '/shelf' },
    { label: 'Downloads', icon: 'i-lucide-download', to: '/downloads' }
  ],
  [{
    label: 'Report a bug',
    icon: 'i-lucide-bug',
    onSelect: () => openReport()
  }],
  [{
    label: 'Sign Out',
    icon: 'i-lucide-log-out',
    color: 'error',
    onSelect: () => signOut()
  }]
])
</script>

<template>
  <div class="min-h-[100dvh] flex flex-col bg-default text-default">
    <a
      href="#main-content"
      class="skip-link"
    >
      Skip to main content
    </a>

    <UHeader
      title="Skald Scan"
      to="/"
      :toggle="false"
    >
      <template #title>
        <span class="flex items-center gap-2 min-h-11">
          <img
            src="/ember-raven-logo-v6.svg"
            alt=""
            class="size-7 sm:size-8"
            width="32"
            height="32"
          >
          <span class="font-display font-bold text-base sm:text-lg tracking-wide">
            <span class="text-highlighted">Skald</span>
            <span class="text-primary"> Scan</span>
          </span>
        </span>
      </template>

      <UNavigationMenu
        :items="navItems"
        variant="link"
        highlight
        highlight-color="primary"
        class="hidden lg:flex"
      />

      <template #right>
        <div class="flex items-center gap-0.5 sm:gap-1">
          <UButton
            icon="i-lucide-search"
            color="neutral"
            variant="ghost"
            square
            aria-label="Search titles"
            class="min-h-11 min-w-11"
            @click="toggleSearch"
          />

          <div class="hidden lg:flex items-center gap-0.5 sm:gap-1">
            <UButton
              icon="i-lucide-settings"
              color="neutral"
              variant="ghost"
              square
              aria-label="Site settings"
              class="min-h-11 min-w-11"
              @click="openSiteSettings"
            />

            <USkeleton
              v-if="!ready && isMember"
              class="size-8 rounded-sm"
            />

            <UDropdownMenu
              v-else-if="loggedIn"
              :items="menuItems"
              :content="{ align: 'end', side: 'bottom', sideOffset: 8 }"
              :ui="{ content: 'w-56' }"
            >
              <UButton
                color="neutral"
                variant="ghost"
                aria-label="Account menu"
                class="gap-2 px-1.5"
              >
                <UAvatar
                  :alt="displayName"
                  color="primary"
                  size="sm"
                  :ui="{ root: 'clip-cut-sm rounded-sm' }"
                />
                <span class="hidden sm:flex flex-col items-start text-left leading-tight">
                  <span class="text-sm font-medium text-highlighted">
                    {{ displayName }}
                  </span>
                  <span class="font-mono text-[10px] text-toned lowercase">
                    {{ accountRole }}
                  </span>
                </span>
                <UIcon
                  name="i-lucide-chevron-down"
                  class="hidden sm:block size-3.5 text-toned"
                />
              </UButton>
            </UDropdownMenu>

            <UButton
              v-else
              to="/auth/sign-in"
              color="neutral"
              variant="ghost"
              square
              aria-label="Sign in"
            >
              <UAvatar
                icon="i-lucide-user"
                color="neutral"
                size="sm"
                :ui="{ root: 'clip-cut-sm rounded-sm' }"
              />
            </UButton>
          </div>
        </div>
      </template>
    </UHeader>

    <ReaderSearchCommandPalette />

    <ReaderSiteSettingsPanel
      :open="siteSettingsOpen"
      @close="siteSettingsOpen = false"
    />

    <main
      id="main-content"
      class="flex-1 flex flex-col"
      :class="tabBarVisible ? 'pb-[var(--app-tabbar-offset)] lg:pb-0' : ''"
      tabindex="-1"
    >
      <slot />
    </main>

    <ReaderAppTabBar />

    <footer class="hidden lg:block border-t border-default py-8 mt-auto">
      <UContainer class="flex flex-col sm:flex-row gap-4 sm:items-center sm:justify-between">
        <div class="flex items-center gap-3">
          <img
            src="/ember-raven-logo-v6.svg"
            alt=""
            class="size-6 opacity-70"
            width="24"
            height="24"
          >
          <div>
            <p class="font-display text-sm font-semibold text-highlighted">
              Skald Scan
            </p>
            <p class="font-mono text-[10px] uppercase tracking-widest text-dimmed">
              Ember Raven archive
            </p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <p class="text-sm text-muted">
            &copy; {{ new Date().getFullYear() }} Skald Scan
          </p>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            class="font-mono uppercase tracking-wider"
            @click="openReport"
          >
            Report a bug
          </UButton>
        </div>
      </UContainer>
    </footer>
  </div>
</template>

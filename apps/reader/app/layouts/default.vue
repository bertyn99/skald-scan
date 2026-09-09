<script setup lang="ts">
import type { DropdownMenuItem, NavigationMenuItem } from '@nuxt/ui'

const route = useRoute()
const { user, loggedIn, ready, fetchSession } = useUserSession()
const { signOut } = useAuthSession()
const { isMember } = useMemberAccess()
const { initTheme } = useEmberTheme()
const { toggleSearch } = useSearchCommand()
const siteSettingsOpen = useState('site-settings-open', () => false)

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
    label: 'Sign Out',
    icon: 'i-lucide-log-out',
    color: 'error',
    onSelect: () => signOut()
  }]
])
</script>

<template>
  <div class="min-h-[100dvh] flex flex-col bg-default text-default">
    <UHeader title="Skald Scan">
      <template #title>
        <NuxtLink
          to="/"
          class="flex items-center gap-2.5 group"
        >
          <img
            src="/ember-raven-logo-v6.svg"
            alt=""
            class="size-8 transition-transform duration-200 group-hover:scale-105"
            width="32"
            height="32"
          >
          <span class="font-display font-bold text-lg tracking-wide">
            <span class="text-highlighted">Skald</span>
            <span class="text-primary"> Scan</span>
          </span>
        </NuxtLink>
      </template>

      <UNavigationMenu
        :items="navItems"
        variant="link"
        highlight
        highlight-color="primary"
        class="hidden lg:flex"
      />

      <template #right>
        <div class="flex items-center gap-1">
          <UButton
            icon="i-lucide-search"
            color="neutral"
            variant="ghost"
            square
            aria-label="Search titles"
            class="hidden sm:inline-flex"
            @click="toggleSearch"
          />

          <UButton
            icon="i-lucide-settings"
            color="neutral"
            variant="ghost"
            square
            aria-label="Site settings"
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
      </template>

      <template #body>
        <UNavigationMenu
          :items="navItems"
          orientation="vertical"
          class="w-full"
        />
      </template>
    </UHeader>

    <ReaderSearchCommandPalette />

    <ReaderSiteSettingsPanel
      :open="siteSettingsOpen"
      @close="siteSettingsOpen = false"
    />

    <main class="flex-1 flex flex-col">
      <slot />
    </main>

    <footer class="border-t border-default py-8 mt-auto">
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
        <p class="text-sm text-muted">
          &copy; {{ new Date().getFullYear() }} Skald Scan
        </p>
      </UContainer>
    </footer>
  </div>
</template>

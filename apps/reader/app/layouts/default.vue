<script setup lang="ts">
import type { DropdownMenuItem, NavigationMenuItem } from '@nuxt/ui'

const route = useRoute()
const { token, signOut, user } = useAuthSession()
const { initTheme } = useEmberTheme()
const siteSettingsOpen = ref(false)

onMounted(() => {
  initTheme()
})

const navItems = computed<NavigationMenuItem[]>(() => [
  {
    label: 'Browse',
    icon: 'i-lucide-compass',
    to: '/browse',
    active: route.path.startsWith('/browse')
  },
  {
    label: 'Favorites',
    icon: 'i-lucide-star',
    to: '/library',
    active: route.path.startsWith('/library')
  },
  {
    label: 'Search',
    icon: 'i-lucide-search',
    to: '/search',
    active: route.path.startsWith('/search')
  }
])

const menuItems = computed<DropdownMenuItem[][]>(() => {
  if (token.value) {
    return [
      [{
        label: user.value?.name || user.value?.email || 'Account',
        type: 'label'
      }],
      [
        { label: 'Favorites', icon: 'i-lucide-star', to: '/library' },
        { label: 'Continue', icon: 'i-lucide-bookmark', to: '/shelf' },
        { label: 'Downloads', icon: 'i-lucide-download', to: '/downloads' }
      ],
      [{
        label: 'Sign Out',
        icon: 'i-lucide-log-out',
        color: 'error',
        onSelect: () => signOut()
      }]
    ]
  }
  return [
    [
      { label: 'Sign In', icon: 'i-lucide-log-in', to: '/auth/sign-in' },
      { label: 'Sign Up', icon: 'i-lucide-user-plus', to: '/auth/sign-up' }
    ]
  ]
})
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
          <ReaderRavenButton
            variant="ghost"
            color="neutral"
            icon="i-lucide-settings"
            square
            aria-label="Site settings"
            @click="siteSettingsOpen = true"
          />

          <UDropdownMenu :items="menuItems">
            <UButton
              variant="ghost"
              color="neutral"
              icon="i-lucide-user"
              square
              aria-label="Account menu"
            />
          </UDropdownMenu>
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

<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

const { token, signOut } = useAuthSession()

const menuItems = computed<DropdownMenuItem[][]>(() => {
  if (token.value) {
    return [
      [{ label: 'Library', icon: 'i-lucide-library', to: '/library' }],
      [{ label: 'Shelf', icon: 'i-lucide-bookmark', to: '/shelf' }],
      [{ label: 'Sign Out', icon: 'i-lucide-log-out', color: 'error', onSelect: () => signOut() }]
    ]
  }
  return [
    [{ label: 'Sign In', icon: 'i-lucide-log-in', to: '/auth/sign-in' }],
    [{ label: 'Sign Up', icon: 'i-lucide-user-plus', to: '/auth/sign-up' }]
  ]
})
</script>

<template>
  <div class="min-h-screen flex flex-col bg-default text-default">
    <header class="border-b border-default sticky top-0 z-50 bg-default/75 backdrop-blur">
      <UContainer class="h-16 flex items-center justify-between">
        <div class="flex items-center gap-4">
          <NuxtLink
            to="/"
            class="font-display font-bold text-xl flex items-center gap-2 text-primary"
          >
            <UIcon
              name="i-lucide-book-open"
              class="w-6 h-6"
            />
            Skald Scan
          </NuxtLink>
        </div>

        <nav class="flex items-center gap-2">
          <UButton
            to="/library"
            variant="ghost"
            color="neutral"
            icon="i-lucide-library"
            active-class="text-primary"
          >
            Library
          </UButton>
          <UButton
            to="/search"
            variant="ghost"
            color="neutral"
            icon="i-lucide-search"
            active-class="text-primary"
          >
            Search
          </UButton>
          <UDropdownMenu :items="menuItems">
            <UButton
              variant="ghost"
              color="neutral"
              icon="i-lucide-user"
              square
            />
          </UDropdownMenu>
        </nav>
      </UContainer>
    </header>

    <main class="flex-1 flex flex-col">
      <slot />
    </main>

    <footer class="border-t border-default py-6 mt-auto">
      <UContainer class="flex justify-between items-center text-sm text-muted">
        <div>&copy; {{ new Date().getFullYear() }} Skald Scan</div>
      </UContainer>
    </footer>
  </div>
</template>

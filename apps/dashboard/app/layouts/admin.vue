<script setup lang="ts">
const { mainItems } = useAdminNav()
const { user, signOut } = useUserSession()
const colorMode = useColorMode()

const displayName = computed(() =>
  user.value?.name || user.value?.email?.split('@')[0] || 'Admin'
)

function toggleColorMode() {
  colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'
}
</script>

<template>
  <UDashboardGroup unit="rem">
    <UDashboardSidebar
      id="admin-sidebar"
      collapsible
      :ui="{
        root: 'bg-elevated border-default',
        footer: 'border-t border-default'
      }"
    >
      <template #header="{ collapsed }">
        <NuxtLink
          to="/"
          class="flex items-center gap-2.5 min-w-0 text-highlighted"
          :class="collapsed ? 'justify-center w-full' : ''"
        >
          <img
            src="/ember-raven-logo.svg"
            alt=""
            class="size-7 shrink-0 drop-shadow-[0_0_8px_rgba(217,119,6,0.35)]"
            width="28"
            height="28"
          >
          <div
            v-if="!collapsed"
            class="min-w-0 leading-tight"
          >
            <span class="block font-display font-bold tracking-[0.12em] uppercase text-sm truncate">
              Skald Scan
            </span>
            <span class="block font-mono text-[10px] uppercase tracking-[0.2em] text-toned truncate">
              Ops console
            </span>
          </div>
        </NuxtLink>
      </template>

      <UNavigationMenu
        :items="mainItems"
        orientation="vertical"
        :ui="{
          link: 'rounded-sm font-display text-sm tracking-wide'
        }"
      />

      <template #footer="{ collapsed }">
        <div
          class="flex items-center gap-2"
          :class="collapsed ? 'justify-center' : 'justify-between'"
        >
          <UButton
            :icon="colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
            color="neutral"
            variant="ghost"
            size="sm"
            square
            :aria-label="colorMode.value === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'"
            @click="toggleColorMode"
          />
          <span
            v-if="!collapsed"
            class="font-mono text-[10px] uppercase tracking-[0.18em] text-toned"
          >
            Ember Raven
          </span>
        </div>
      </template>
    </UDashboardSidebar>

    <UDashboardPanel id="admin-main">
      <template #header>
        <UDashboardNavbar
          :ui="{
            root: 'border-b border-default bg-default/80 backdrop-blur-md'
          }"
        >
          <template #leading>
            <UDashboardSidebarCollapse />
          </template>
          <template #trailing>
            <div class="flex items-center gap-2">
              <span class="hidden sm:inline font-mono text-[10px] uppercase tracking-[0.2em] text-toned truncate max-w-48">
                {{ displayName }}
              </span>
              <UButton
                icon="i-lucide-log-out"
                color="neutral"
                variant="ghost"
                size="sm"
                square
                aria-label="Sign out"
                @click="signOut()"
              />
            </div>
          </template>
        </UDashboardNavbar>
      </template>

      <template #body>
        <div class="relative min-h-full">
          <div
            class="pointer-events-none absolute inset-0 opacity-[0.04] text-toned dot-grid"
            aria-hidden="true"
          />
          <div class="relative">
            <slot />
            <AdminTaskDock />
          </div>
        </div>
      </template>
    </UDashboardPanel>
  </UDashboardGroup>
</template>

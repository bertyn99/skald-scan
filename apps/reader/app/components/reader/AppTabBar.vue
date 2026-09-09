<script setup lang="ts">
import { APP_TABS, isAppTabActive, showAppTabBar } from '~/utils/app-tabs'

const route = useRoute()
const visible = computed(() => showAppTabBar(route.path))
</script>

<template>
  <nav
    v-if="visible"
    class="app-tabbar fixed inset-x-0 bottom-0 z-[60] grid grid-cols-4 lg:hidden"
    aria-label="Primary"
  >
    <NuxtLink
      v-for="tab in APP_TABS"
      :key="tab.to"
      :to="tab.to"
      class="app-tabbar-item"
      :aria-current="isAppTabActive(route.path, tab.to) ? 'page' : undefined"
    >
      <UIcon
        :name="tab.icon"
        class="size-5"
      />
      <span>{{ tab.label }}</span>
    </NuxtLink>
  </nav>
</template>

<template>
  <Transition name="slide-down">
    <div
      v-if="!isOnline"
      class="fixed top-0 left-0 right-0 z-[100] bg-warning text-inverted text-center text-sm py-2 px-4 pt-[max(0.5rem,env(safe-area-inset-top))]"
    >
      You are offline.
      <NuxtLink
        to="/downloads"
        class="underline font-semibold"
      >
        Open your downloads
      </NuxtLink>
    </div>
  </Transition>
</template>

<script setup lang="ts">
const { isOnline } = useOfflineCache()
</script>

<style scoped>
.slide-down-enter-active,
.slide-down-leave-active {
  transition: transform 0.3s ease;
}
.slide-down-enter-from,
.slide-down-leave-to {
  transform: translateY(-100%);
}
</style>

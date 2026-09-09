<template>
  <div
    v-if="showUpdate || showInstall"
    class="fixed z-[110] max-w-sm space-y-2 inset-x-4 bottom-[calc(var(--app-tabbar-offset)+1rem)] lg:inset-x-auto lg:left-auto lg:right-4 lg:bottom-4"
  >
    <UAlert
      v-if="showUpdate"
      color="primary"
      variant="solid"
      icon="i-lucide-refresh-cw"
      title="Update available"
      description="A new version of Skald Scan is ready."
      :actions="[
        { label: 'Reload', onClick: applyUpdate },
        { label: 'Later', color: 'neutral', variant: 'ghost', onClick: dismissUpdate }
      ]"
    />
    <UAlert
      v-if="showInstall"
      color="neutral"
      variant="solid"
      icon="i-lucide-smartphone"
      title="Install Skald Scan"
      description="Add to your home screen for offline reading."
      :actions="[
        { label: 'Install', onClick: installApp },
        { label: 'Not now', color: 'neutral', variant: 'ghost', onClick: dismissInstall }
      ]"
    />
  </div>
</template>

<script setup lang="ts">
const { $pwa } = useNuxtApp()
const { refreshCachedChapters } = useOfflineCache()

const dismissedUpdate = ref(false)
const dismissedInstall = ref(false)

const showUpdate = computed(() => Boolean($pwa?.needRefresh) && !dismissedUpdate.value)
const showInstall = computed(() => Boolean($pwa?.showInstallPrompt) && !dismissedInstall.value)

async function applyUpdate() {
  await $pwa?.updateServiceWorker(true)
  await refreshCachedChapters()
  dismissedUpdate.value = true
}

function dismissUpdate() {
  dismissedUpdate.value = true
}

async function installApp() {
  await $pwa?.install()
  dismissedInstall.value = true
}

function dismissInstall() {
  dismissedInstall.value = true
}
</script>

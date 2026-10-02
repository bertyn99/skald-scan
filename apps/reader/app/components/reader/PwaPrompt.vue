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
      title="New version available"
      description="Update Skald Scan to get the latest reader."
      :actions="[
        { label: 'Later', color: 'neutral', variant: 'ghost', onClick: dismissUpdate },
        { label: 'Update', onClick: applyUpdate }
      ]"
    />
    <UAlert
      v-if="showInstall"
      color="neutral"
      variant="solid"
      icon="i-lucide-smartphone"
      title="Install Skald Scan"
      description="Add to your home screen for offline reading."
      :close="alertCloseButton"
      :actions="[
        { label: 'Install', onClick: installApp }
      ]"
      @update:open="onInstallOpen"
    />
  </div>
</template>

<script setup lang="ts">
const INSTALL_DISMISSED_KEY = 'skald-pwa-install-dismissed'

const { $pwa } = useNuxtApp()
const { refreshCachedChapters } = useOfflineCache()

const dismissedUpdate = ref(false)
const dismissedInstall = ref(false)

const alertCloseButton = {
  'color': 'neutral' as const,
  'variant': 'ghost' as const,
  'square': true,
  'aria-label': 'Dismiss'
}

const showUpdate = computed(() => Boolean($pwa?.needRefresh) && !dismissedUpdate.value)
const showInstall = computed(() => Boolean($pwa?.showInstallPrompt) && !dismissedInstall.value)

onMounted(() => {
  try {
    dismissedInstall.value = localStorage.getItem(INSTALL_DISMISSED_KEY) === '1'
  } catch {
    // localStorage unavailable
  }
})

watch(() => $pwa?.needRefresh, (need) => {
  if (need) dismissedUpdate.value = false
})

async function applyUpdate() {
  await $pwa?.updateServiceWorker(true)
  await refreshCachedChapters()
}

function dismissUpdate() {
  dismissedUpdate.value = true
}

async function installApp() {
  await $pwa?.install()
  dismissInstall()
}

function dismissInstall() {
  dismissedInstall.value = true
  try {
    localStorage.setItem(INSTALL_DISMISSED_KEY, '1')
  } catch {
    // localStorage unavailable
  }
}

function onInstallOpen(open: boolean) {
  if (!open) {
    dismissInstall()
  }
}
</script>

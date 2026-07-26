<template>
  <Teleport to="body">
    <Transition name="slide-right">
      <div
        v-if="open"
        class="fixed inset-0 z-[200]"
      >
        <button
          type="button"
          class="absolute inset-0 bg-inverted/40 backdrop-blur-[2px]"
          aria-label="Close settings"
          @click="emit('close')"
        />
        <aside
          class="absolute top-0 right-0 bottom-0 w-full max-w-sm bg-elevated border-l border-default flex flex-col clip-cut-sm shadow-2xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="site-settings-title"
        >
          <div class="flex items-center justify-between px-4 py-3 border-b border-default">
            <h2
              id="site-settings-title"
              class="font-display text-sm text-primary uppercase tracking-wider"
            >
              Site settings
            </h2>
            <UButton
              variant="ghost"
              color="neutral"
              size="sm"
              icon="i-lucide-x"
              square
              aria-label="Close settings"
              @click="emit('close')"
            />
          </div>

          <div class="flex-1 overflow-y-auto px-4 py-5 space-y-6">
            <section class="space-y-3">
              <div>
                <p class="text-xs text-muted uppercase tracking-wider">
                  Appearance
                </p>
                <p class="mt-1 text-sm text-muted">
                  Color theme for the whole site. Saved on this device.
                </p>
              </div>
              <ReaderThemeSwitcher layout="settings" />
            </section>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open) {
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<style scoped>
.slide-right-enter-active,
.slide-right-leave-active {
  transition: opacity 0.25s ease;
}

.slide-right-enter-active aside,
.slide-right-leave-active aside {
  transition: transform 0.3s ease;
}

.slide-right-enter-from,
.slide-right-leave-to {
  opacity: 0;
}

.slide-right-enter-from aside,
.slide-right-leave-to aside {
  transform: translateX(100%);
}
</style>

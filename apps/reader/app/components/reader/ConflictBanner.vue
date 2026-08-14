<template>
  <Transition name="slide-down">
    <div
      v-if="conflictData"
      class="fixed top-0 left-0 right-0 z-[102] bg-warning text-inverted px-4 py-3 clip-cut-sm"
    >
      <div class="flex items-center justify-between gap-4 max-w-4xl mx-auto">
        <div class="flex items-center gap-3 text-sm">
          <UIcon
            name="lucide:alert-triangle"
            class="size-5 shrink-0"
          />
          <div>
            <p class="font-semibold">
              Reading position conflict
            </p>
            <p class="opacity-80">
              Server has page {{ conflictData.lastPageRead + 1 }}
              <span v-if="conflictData.deviceLabel"> on {{ conflictData.deviceLabel }}</span>
              · {{ formattedTime }}
            </p>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <RavenButton
            size="sm"
            variant="soft"
            color="neutral"
            @click="emit('resolve', false)"
          >
            Keep mine
          </RavenButton>
          <RavenButton
            size="sm"
            variant="solid"
            color="primary"
            @click="emit('resolve', true)"
          >
            Use server
          </RavenButton>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
const conflictData = useState<{
  chapterId: string
  lastPageRead: number
  scrollPosition: number | null
  deviceLabel: string | null
  updatedAt: string
} | null>('progress-conflict', () => null)

const emit = defineEmits<{
  resolve: [useServer: boolean]
}>()

const formattedTime = computed(() => {
  if (!conflictData.value) return ''
  return new Intl.DateTimeFormat('en', {
    timeStyle: 'short',
    dateStyle: 'short'
  }).format(new Date(conflictData.value.updatedAt))
})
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

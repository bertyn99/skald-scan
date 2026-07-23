<template>
  <div
    ref="container"
    class="w-full"
    :style="{ aspectRatio: loaded && !failed ? undefined : '3/4' }"
  >
    <img
      v-if="inViewport && !failed"
      :key="activeSrc"
      :src="activeSrc"
      :alt="`Page ${pageNumber}`"
      class="w-full h-auto block"
      loading="lazy"
      decoding="async"
      @load="onLoad"
      @error="onError"
    >
    <div
      v-else-if="failed"
      class="w-full min-h-48 flex flex-col items-center justify-center gap-2 bg-elevated text-muted"
    >
      <UIcon
        name="i-lucide-image-off"
        class="size-8"
      />
      <span class="font-mono text-xs">Page {{ pageNumber }} failed to load</span>
    </div>
    <div
      v-else
      class="w-full h-full flex items-center justify-center bg-elevated"
    >
      <span class="text-dimmed text-sm font-mono">{{ pageNumber }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  src: string
  pageNumber: number
}>()

const emit = defineEmits<{
  visible: [page: number]
}>()

const container = ref<HTMLElement | null>(null)
const loaded = ref(false)
const failed = ref(false)
const inViewport = ref(false)
const useOriginal = ref(false)

const activeSrc = computed(() => {
  if (!useOriginal.value) {
    return props.src
  }
  if (import.meta.client) {
    try {
      const url = new URL(props.src, window.location.origin)
      url.search = ''
      return `${url.pathname}${url.hash}`
    } catch {
      // fall through
    }
  }
  const base = props.src.split('?')[0]
  return base ?? props.src
})

let observer: IntersectionObserver | null = null

function onLoad() {
  loaded.value = true
  failed.value = false
}

function onError() {
  if (!useOriginal.value && props.src.includes('?')) {
    useOriginal.value = true
    loaded.value = false
    return
  }
  loaded.value = true
  failed.value = true
}

watch(() => props.src, () => {
  loaded.value = false
  failed.value = false
  useOriginal.value = false
})

onMounted(() => {
  if (!container.value) return

  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          inViewport.value = true
          emit('visible', props.pageNumber)
        } else if (!entry.isIntersecting && Math.abs(entry.boundingClientRect.top) > window.innerHeight * 3) {
          inViewport.value = false
        }
      }
    },
    {
      rootMargin: '200% 0px',
      threshold: 0.1
    }
  )

  observer.observe(container.value)
})

onUnmounted(() => {
  observer?.disconnect()
})
</script>

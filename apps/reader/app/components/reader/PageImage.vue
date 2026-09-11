<template>
  <div
    class="w-full page-slot"
    :style="slotStyle"
  >
    <NuxtImg
      v-if="showImage && !failed && !useOriginal"
      :key="src"
      :src="src"
      provider="skaldPages"
      :alt="`Page ${pageNumber}`"
      class="w-full h-auto block"
      :width="width"
      :quality="quality"
      :sizes="sizes"
      densities="x1"
      :modifiers="cdnModifiers"
      :preload="preload"
      :fetchpriority="priority"
      loading="eager"
      decoding="async"
      @load="onLoad"
      @error="onError"
    />
    <img
      v-else-if="showImage && !failed"
      :key="`${src}:orig`"
      :src="src"
      :alt="`Page ${pageNumber}`"
      class="w-full h-auto block"
      loading="eager"
      decoding="async"
      :fetchpriority="priority"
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
import { whenever } from '@vueuse/core'

const props = withDefaults(defineProps<{
  src: string
  pageNumber: number
  active?: boolean
  priority?: 'high' | 'low'
  width?: number
  quality?: number
  sizes?: string
  preload?: boolean | { fetchPriority: 'high' | 'low' | 'auto' }
}>(), {
  active: false,
  priority: 'low'
})

const loaded = shallowRef(false)
const failed = shallowRef(false)
const keepLoaded = shallowRef(false)
const useOriginal = shallowRef(false)

const showImage = computed(() => props.active || keepLoaded.value)
const cdnModifiers = computed(() => (
  props.width != null ? { maxWidth: props.width } : undefined
))

const slotStyle = computed(() => {
  if (loaded.value && !failed.value) {
    return undefined
  }
  return { aspectRatio: '3 / 4' }
})

function onLoad() {
  loaded.value = true
  failed.value = false
  keepLoaded.value = true
}

function onError() {
  if (!useOriginal.value) {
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
  keepLoaded.value = props.active
})

whenever(() => props.active, () => {
  keepLoaded.value = true
})
</script>

<style scoped>
.page-slot {
  content-visibility: auto;
  contain-intrinsic-size: auto 75vw;
}
</style>

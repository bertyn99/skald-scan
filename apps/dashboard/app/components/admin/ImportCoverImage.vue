<template>
  <div
    class="rounded-md overflow-hidden bg-muted shrink-0 ring ring-default"
    :class="sizeClass"
  >
    <img
      v-if="displayUrl && !failed"
      :src="displayUrl"
      :alt="alt"
      class="w-full h-full object-cover"
      loading="lazy"
      @error="failed = true"
    >
    <div
      v-else
      class="w-full h-full flex items-center justify-center"
    >
      <UIcon
        name="i-lucide-image"
        :class="iconClass"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  coverUrl?: string | null
  alt: string
  size?: 'sm' | 'md'
}>(), {
  size: 'md'
})

const failed = ref(false)

watch(() => props.coverUrl, () => {
  failed.value = false
})

const displayUrl = computed(() => externalCoverProxyUrl(props.coverUrl))

const sizeClass = computed(() =>
  props.size === 'sm' ? 'w-14 h-20' : 'w-16 h-24'
)

const iconClass = computed(() =>
  props.size === 'sm' ? 'size-4 text-muted' : 'size-5 text-muted'
)
</script>

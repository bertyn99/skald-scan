<template>
  <div class="flex items-center gap-3 min-w-0">
    <div class="w-10 h-14 rounded-sm overflow-hidden bg-muted shrink-0 ring ring-default">
      <img
        v-if="src && !failed"
        :src="src"
        :alt="title"
        class="w-full h-full object-cover"
        loading="lazy"
        @error="failed = true"
      >
      <div
        v-else
        class="w-full h-full flex items-center justify-center"
      >
        <UIcon
          name="i-lucide-book-open"
          class="size-4 text-muted"
        />
      </div>
    </div>
    <NuxtLink
      v-if="link"
      :to="`/library/${mangaId}`"
      class="min-w-0 flex-1 text-sm font-medium text-highlighted truncate hover:text-primary"
    >
      {{ title }}
    </NuxtLink>
    <p
      v-else
      class="min-w-0 flex-1 text-sm font-medium text-highlighted truncate"
    >
      {{ title }}
    </p>
    <div class="flex items-center gap-1 shrink-0">
      <slot name="actions" />
    </div>
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  mangaId: string
  title: string
  coverUrl: string | null
  link?: boolean
}>(), {
  link: true
})

const failed = ref(false)
const src = computed(() => mangaCoverUrl(props.mangaId, props.coverUrl))

watch(() => props.coverUrl, () => {
  failed.value = false
})
</script>

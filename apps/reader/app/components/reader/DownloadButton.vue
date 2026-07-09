<template>
  <ReaderRavenButton
    variant="ghost"
    color="neutral"
    class="text-white hover:bg-white/10"
    :icon="caching ? 'i-lucide-loader-circle' : 'i-lucide-download'"
    size="sm"
    :loading="downloading || caching"
    @click="download"
  />
</template>

<script setup lang="ts">
const props = defineProps<{
  mangaId: string
  chapterId: string
}>()

const { cacheChapter, isCached } = useOfflineCache()

const downloading = ref(false)
const caching = ref(false)

async function download() {
  downloading.value = true
  try {
    // 1. Download CBZ file
    const response = await fetch(`/api/proxy/manga/${props.mangaId}/chapters/${props.chapterId}/download`)
    if (!response.ok) throw new Error('Download failed')

    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${props.chapterId}.cbz`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)

    // 2. Also cache pages in-app for offline reading (non-blocking)
    if (!isCached(props.mangaId, props.chapterId)) {
      caching.value = true
      cacheChapter(props.mangaId, props.chapterId).finally(() => {
        caching.value = false
      })
    }
  } catch (error) {
    const toast = useToast()
    toast.add({
      title: 'Download failed',
      description: error instanceof Error ? error.message : 'Please try again.',
      color: 'error',
      icon: 'i-lucide-alert-circle'
    })
    downloading.value = false
  }
}
</script>

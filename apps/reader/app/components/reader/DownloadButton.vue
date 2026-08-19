<template>
  <ReaderRavenButton
    v-if="loggedIn"
    v-bind="$attrs"
    variant="ghost"
    :color="onDark ? 'neutral' : 'neutral'"
    :class="buttonClass"
    :icon="caching ? 'i-lucide-loader-circle' : 'i-lucide-download'"
    size="sm"
    :loading="downloading || caching"
    :aria-label="cached ? 'Chapter available offline' : 'Download chapter for offline'"
    @click.stop="download"
  >
    <span
      v-if="showLabel"
      class="hidden sm:inline"
    >{{ cached ? 'Offline' : 'Download' }}</span>
  </ReaderRavenButton>
  <ReaderRavenButton
    v-else
    v-bind="$attrs"
    variant="ghost"
    :color="onDark ? 'neutral' : 'neutral'"
    :class="buttonClass"
    icon="i-lucide-download"
    size="sm"
    aria-label="Sign in to download for offline"
    :to="signInUrl"
    @click.stop
  >
    <span
      v-if="showLabel"
      class="hidden sm:inline"
    >Download</span>
  </ReaderRavenButton>
</template>

<script setup lang="ts">
import { dashboardApi } from '~/utils/dashboardApi'

const props = withDefaults(defineProps<{
  mangaId: string
  chapterId: string
  /** Reader fullscreen overlay (white icon on black) */
  onDark?: boolean
  showLabel?: boolean
}>(), {
  onDark: false,
  showLabel: false
})

const route = useRoute()
const { loggedIn } = useAuthSession()
const { cacheChapter, isCached } = useOfflineCache()

const downloading = ref(false)
const caching = ref(false)

const cached = computed(() => isCached(props.mangaId, props.chapterId))

const signInUrl = computed(() =>
  `/auth/sign-in?redirect=${encodeURIComponent(route.fullPath)}`
)

const buttonClass = computed(() => {
  if (props.onDark) {
    return 'text-white hover:bg-white/10'
  }
  return 'text-default hover:bg-muted ring-1 ring-inset ring-default'
})

async function download() {
  if (!loggedIn.value) return

  downloading.value = true
  try {
    const response = await fetch(dashboardApi(`/manga/${props.mangaId}/chapters/${props.chapterId}/download`))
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

    if (!isCached(props.mangaId, props.chapterId)) {
      caching.value = true
      try {
        await cacheChapter(props.mangaId, props.chapterId)
      } catch (error) {
        const toast = useToast()
        toast.add({
          title: 'Offline save failed',
          description: error instanceof Error ? error.message : 'Please try again.',
          color: 'error',
          icon: 'i-lucide-alert-circle'
        })
      } finally {
        caching.value = false
      }
    }
  } catch (error) {
    const toast = useToast()
    toast.add({
      title: 'Download failed',
      description: error instanceof Error ? error.message : 'Please try again.',
      color: 'error',
      icon: 'i-lucide-alert-circle'
    })
  } finally {
    downloading.value = false
  }
}
</script>

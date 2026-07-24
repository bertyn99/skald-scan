<script lang="ts">
export interface SourceRow {
  id: string
  sourceId: string
  sourceName: string
  sourceMangaId: string
  sourceUrl: string | null
  originalTitle: string
  syncPriority: number | null
  autoSyncEnabled: boolean
  syncStatus: 'idle' | 'syncing' | 'error'
  lastSyncedAt: number | null
  lastError: string | null
  remoteChapterCount: number | null
  languages: string[] | null
  lastMetadataRefreshAt: number | null
}
</script>

<script setup lang="ts">
const props = defineProps<{
  mangaId: string
  sources: SourceRow[]
  pending: boolean
}>()

const emit = defineEmits<{
  changed: []
}>()

const toast = useToast()
const discovering = ref(false)
const pruning = ref(false)
const syncingSourceId = ref<string | null>(null)
const fallbackJobId = ref<string | null>(null)
const fallbackStatus = ref<'idle' | 'queued' | 'processing' | 'completed' | 'failed'>('idle')
const fallbackCandidates = ref<import('./FallbackCandidateReview.vue').FallbackCandidate[]>([])
const fallbackAutoLinked = ref<import('./FallbackCandidateReview.vue').FallbackCandidate[]>([])
const libraryDescription = ref<string | null>(null)
const linkingKey = ref<string | null>(null)

let pollTimer: ReturnType<typeof setTimeout> | null = null

function stopPolling() {
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
}

async function pollFallbackJob(jobId: string) {
  try {
    const result = await $fetch<{
      status: 'queued' | 'processing' | 'completed' | 'failed'
      autoLinked: import('./FallbackCandidateReview.vue').FallbackCandidate[]
      candidates: import('./FallbackCandidateReview.vue').FallbackCandidate[]
      libraryDescription: string | null
      error?: string
    }>(`/api/manga/${props.mangaId}/fallback-candidates`, {
      query: { jobId }
    })

    fallbackStatus.value = result.status
    fallbackAutoLinked.value = result.autoLinked ?? []
    fallbackCandidates.value = result.candidates ?? []
    libraryDescription.value = result.libraryDescription

    if (result.status === 'queued' || result.status === 'processing') {
      pollTimer = setTimeout(() => pollFallbackJob(jobId), 2000)
      return
    }

    discovering.value = false
    stopPolling()

    if (result.status === 'failed') {
      toast.add({
        title: 'Fallback discovery failed',
        description: result.error ?? 'Job failed',
        color: 'error'
      })
      return
    }

    if (result.autoLinked.length > 0) {
      toast.add({
        title: `Linked ${result.autoLinked.length} source${result.autoLinked.length === 1 ? '' : 's'} automatically`,
        color: 'success'
      })
      emit('changed')
    } else if (result.candidates.length > 0) {
      toast.add({
        title: `${result.candidates.length} suggestion${result.candidates.length === 1 ? '' : 's'} to review`,
        color: 'success'
      })
    } else {
      toast.add({
        title: 'No alternative sources found',
        color: 'neutral'
      })
    }
  } catch (err) {
    discovering.value = false
    stopPolling()
    toast.add({
      title: 'Failed to load fallback results',
      description: (err as Error).message,
      color: 'error'
    })
  }
}

onBeforeUnmount(() => {
  stopPolling()
})

async function syncSource(sourceRowId: string) {
  syncingSourceId.value = sourceRowId
  try {
    await $fetch(`/api/manga/${props.mangaId}/sources/${sourceRowId}/sync`, { method: 'POST' })
    toast.add({ title: 'Source sync queued', color: 'success' })
    emit('changed')
  } catch (err) {
    toast.add({ title: 'Sync failed', description: (err as Error).message, color: 'error' })
  } finally {
    syncingSourceId.value = null
  }
}

async function moveSourceUp(sourceRowId: string) {
  const sources = props.sources
  const idx = sources.findIndex(s => s.id === sourceRowId)
  if (idx < 0) return
  const current = sources[idx]!
  if (current.syncPriority === null || current.syncPriority === 0) return
  try {
    await $fetch(`/api/manga/${props.mangaId}/sources/${sourceRowId}`, {
      method: 'PUT',
      body: { syncPriority: current.syncPriority - 1 }
    })
    emit('changed')
  } catch (err) {
    toast.add({ title: 'Failed to reorder', description: (err as Error).message, color: 'error' })
  }
}

async function moveSourceDown(sourceRowId: string) {
  const sources = props.sources
  const idx = sources.findIndex(s => s.id === sourceRowId)
  if (idx < 0) return
  const current = sources[idx]!
  if (current.syncPriority === null) return
  try {
    await $fetch(`/api/manga/${props.mangaId}/sources/${sourceRowId}`, {
      method: 'PUT',
      body: { syncPriority: current.syncPriority + 1 }
    })
    emit('changed')
  } catch (err) {
    toast.add({ title: 'Failed to reorder', description: (err as Error).message, color: 'error' })
  }
}

async function enableSourceSync(sourceRowId: string) {
  const maxPriority = props.sources.reduce((max, s) => {
    return s.syncPriority !== null && s.syncPriority > max ? s.syncPriority : max
  }, 0)
  try {
    await $fetch(`/api/manga/${props.mangaId}/sources/${sourceRowId}`, {
      method: 'PUT',
      body: { syncPriority: maxPriority + 1 }
    })
    toast.add({ title: 'Sync enabled', color: 'success' })
    emit('changed')
  } catch (err) {
    toast.add({ title: 'Failed to enable sync', description: (err as Error).message, color: 'error' })
  }
}

async function toggleAutoSync(sourceRowId: string, enabled: boolean) {
  try {
    await $fetch(`/api/manga/${props.mangaId}/sources/${sourceRowId}`, {
      method: 'PUT',
      body: { autoSyncEnabled: enabled }
    })
    toast.add({ title: enabled ? 'Auto-sync enabled' : 'Auto-sync disabled', color: 'success' })
    emit('changed')
  } catch (err) {
    toast.add({ title: 'Failed to toggle auto-sync', description: (err as Error).message, color: 'error' })
  }
}

async function findAlternatives() {
  discovering.value = true
  fallbackStatus.value = 'processing'
  fallbackCandidates.value = []
  fallbackAutoLinked.value = []
  libraryDescription.value = null
  stopPolling()

  try {
    const result = await $fetch<{ jobId: string }>(`/api/manga/${props.mangaId}/fallback`, { method: 'POST' })
    fallbackJobId.value = result.jobId
    await pollFallbackJob(result.jobId)
  } catch (err) {
    discovering.value = false
    toast.add({ title: 'Fallback discovery failed', description: (err as Error).message, color: 'error' })
  }
}

async function linkCandidate(candidate: import('./FallbackCandidateReview.vue').FallbackCandidate) {
  const key = `${candidate.sourceId}:${candidate.sourceMangaId}`
  linkingKey.value = key
  try {
    await $fetch(`/api/manga/${props.mangaId}/sources/link`, {
      method: 'POST',
      body: {
        sourceId: candidate.sourceId,
        sourceMangaId: candidate.sourceMangaId
      }
    })
    fallbackCandidates.value = fallbackCandidates.value.filter(
      item => `${item.sourceId}:${item.sourceMangaId}` !== key
    )
    toast.add({ title: 'Source linked', color: 'success' })
    emit('changed')
  } catch (err) {
    toast.add({ title: 'Failed to link source', description: (err as Error).message, color: 'error' })
  } finally {
    linkingKey.value = null
  }
}

async function pruneDuplicates() {
  pruning.value = true
  try {
    const result = await $fetch<{ pruned: number, titlesNormalized?: number }>(
      `/api/manga/${props.mangaId}/prune-duplicate-chapters`,
      { method: 'POST' }
    )
    toast.add({
      title: result.pruned > 0
        ? `Removed ${result.pruned} duplicate chapter${result.pruned === 1 ? '' : 's'}`
        : 'No duplicate chapters found',
      description: result.titlesNormalized
        ? `Normalized ${result.titlesNormalized} chapter title${result.titlesNormalized === 1 ? '' : 's'}`
        : undefined,
      color: 'success'
    })
    emit('changed')
  } catch (err) {
    toast.add({
      title: 'Failed to clean duplicates',
      description: (err as Error).message,
      color: 'error'
    })
  } finally {
    pruning.value = false
  }
}
</script>

<template>
  <section class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <div>
        <h2 class="text-base font-semibold text-highlighted">
          Sources
        </h2>
        <p class="text-sm text-muted mt-0.5">
          {{ sources.length }} source{{ sources.length === 1 ? '' : 's' }} linked to this title
        </p>
      </div>
      <div class="flex items-center gap-2">
        <UButton
          v-if="sources.length > 1"
          size="sm"
          variant="outline"
          color="neutral"
          icon="i-lucide-layers-2"
          label="Clean duplicates"
          :loading="pruning"
          :disabled="pruning || discovering"
          @click="pruneDuplicates"
        />
        <UButton
          size="sm"
          variant="outline"
          color="neutral"
          icon="i-lucide-search"
          label="Find alternatives"
          :loading="discovering"
          :disabled="discovering"
          @click="findAlternatives"
        />
      </div>
    </div>

    <UCard
      v-if="pending"
      variant="subtle"
    >
      <div class="space-y-3">
        <USkeleton class="h-12 w-full" />
        <USkeleton class="h-12 w-full" />
      </div>
    </UCard>

    <UCard
      v-else-if="sources.length === 0"
      variant="subtle"
    >
      <div class="text-center py-6 space-y-2">
        <UIcon
          name="i-lucide-globe"
          class="size-8 text-muted mx-auto"
        />
        <p class="text-sm text-muted">
          No sources linked yet
        </p>
        <UButton
          size="sm"
          variant="outline"
          color="primary"
          icon="i-lucide-search"
          label="Find alternative sources"
          :loading="discovering"
          @click="findAlternatives"
        />
      </div>
    </UCard>

    <UCard
      v-else
      variant="subtle"
    >
      <div class="divide-y divide-default">
        <AdminSourceRow
          v-for="source in sources"
          :key="source.id"
          :source-name="source.sourceName"
          :source-id="source.sourceId"
          :source-url="source.sourceUrl"
          :sync-priority="source.syncPriority"
          :auto-sync-enabled="source.autoSyncEnabled"
          :sync-status="source.syncStatus"
          :last-synced-at="source.lastSyncedAt"
          :last-error="source.lastError"
          :remote-chapter-count="source.remoteChapterCount"
          :languages="source.languages"
          :syncing="syncingSourceId === source.id"
          @sync="syncSource(source.id)"
          @move-up="moveSourceUp(source.id)"
          @move-down="moveSourceDown(source.id)"
          @enable-sync="enableSourceSync(source.id)"
          @toggle-auto-sync="(enabled: boolean) => toggleAutoSync(source.id, enabled)"
        />
      </div>
    </UCard>

    <AdminLibraryDetailFallbackCandidateReview
      :manga-id="mangaId"
      :library-description="libraryDescription"
      :candidates="fallbackCandidates"
      :linking-key="linkingKey"
      @link="linkCandidate"
    />
  </section>
</template>

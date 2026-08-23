<script lang="ts">
export interface SourceRow {
  id: string
  sourceId: string
  sourceName: string
  kind: 'content' | 'metadata'
  defaultLanguages: string[]
  identityTrusted: boolean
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
  languagesOverride: boolean
  lastMetadataRefreshAt: number | null
}
</script>

<script setup lang="ts">
import type { FallbackCandidate } from '~/utils/manga-ops'

const props = defineProps<{
  mangaId: string
  sources: SourceRow[]
  pending: boolean
}>()

const emit = defineEmits<{
  changed: []
}>()

const toast = useToast()
const mangaOps = useMangaOps()
const discovering = ref(false)
const pruning = ref(false)
const syncingSourceId = ref<string | null>(null)
const fallbackCandidates = ref<FallbackCandidate[]>([])
const libraryDescription = ref<string | null>(null)
const linkingKey = ref<string | null>(null)

let pollActive = true

onBeforeUnmount(() => {
  pollActive = false
})

async function syncSource(sourceRowId: string) {
  syncingSourceId.value = sourceRowId
  try {
    await mangaOps.syncSource(props.mangaId, sourceRowId)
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
    await mangaOps.patchSource(props.mangaId, sourceRowId, {
      syncPriority: current.syncPriority - 1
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
    await mangaOps.patchSource(props.mangaId, sourceRowId, {
      syncPriority: current.syncPriority + 1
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
    await mangaOps.patchSource(props.mangaId, sourceRowId, { syncPriority: maxPriority + 1 })
    toast.add({ title: 'Sync enabled', color: 'success' })
    emit('changed')
  } catch (err) {
    toast.add({ title: 'Failed to enable sync', description: (err as Error).message, color: 'error' })
  }
}

async function toggleAutoSync(sourceRowId: string, enabled: boolean) {
  try {
    await mangaOps.patchSource(props.mangaId, sourceRowId, { autoSyncEnabled: enabled })
    toast.add({ title: enabled ? 'Auto-sync enabled' : 'Auto-sync disabled', color: 'success' })
    emit('changed')
  } catch (err) {
    toast.add({ title: 'Failed to toggle auto-sync', description: (err as Error).message, color: 'error' })
  }
}

async function findAlternatives() {
  discovering.value = true
  fallbackCandidates.value = []
  libraryDescription.value = null

  try {
    const snapshot = await mangaOps.runFallback(props.mangaId, {
      shouldContinue: () => pollActive,
      onSnapshot: (result) => {
        fallbackCandidates.value = result.candidates ?? []
        libraryDescription.value = result.libraryDescription
      }
    })

    if (!pollActive) {
      discovering.value = false
      return
    }

    discovering.value = false

    switch (snapshot.status) {
      case 'failed':
        toast.add({
          title: 'Fallback discovery failed',
          description: snapshot.error ?? 'Job failed',
          color: 'error'
        })
        return
      case 'queued':
      case 'processing':
        return
      case 'completed':
        if (snapshot.autoLinked.length > 0) {
          toast.add({
            title: `Linked ${snapshot.autoLinked.length} source${snapshot.autoLinked.length === 1 ? '' : 's'} automatically`,
            color: 'success'
          })
          emit('changed')
        } else if (snapshot.candidates.length > 0) {
          toast.add({
            title: `${snapshot.candidates.length} suggestion${snapshot.candidates.length === 1 ? '' : 's'} to review`,
            color: 'success'
          })
        } else {
          toast.add({
            title: 'No alternative sources found',
            color: 'neutral'
          })
        }
        return
      default: {
        const _exhaustive: never = snapshot.status
        throw new Error(`Unhandled fallback status: ${String(_exhaustive)}`)
      }
    }
  } catch (err) {
    discovering.value = false
    toast.add({ title: 'Fallback discovery failed', description: (err as Error).message, color: 'error' })
  }
}

async function linkCandidate(candidate: FallbackCandidate) {
  const key = `${candidate.sourceId}:${candidate.sourceMangaId}`
  linkingKey.value = key
  try {
    await mangaOps.linkSource(props.mangaId, candidate.sourceId, candidate.sourceMangaId)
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
    const result = await mangaOps.pruneDuplicates(props.mangaId)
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
          :kind="source.kind"
          :identity-trusted="source.identityTrusted"
          :default-languages="source.defaultLanguages"
          :languages-override="source.languagesOverride"
          :source-url="source.sourceUrl"
          :sync-priority="source.syncPriority"
          :auto-sync-enabled="source.autoSyncEnabled"
          :sync-status="source.syncStatus"
          :last-synced-at="source.lastSyncedAt"
          :last-error="source.lastError"
          :remote-chapter-count="source.remoteChapterCount"
          :languages="source.languages"
          :last-metadata-refresh-at="source.lastMetadataRefreshAt"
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
      :discovering="discovering"
      @link="linkCandidate"
    />
  </section>
</template>

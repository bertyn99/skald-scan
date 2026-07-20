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
const syncingSourceId = ref<string | null>(null)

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
  try {
    await $fetch(`/api/manga/${props.mangaId}/fallback`, { method: 'POST' })
    toast.add({ title: 'Searching for alternative sources...', color: 'success' })
    setTimeout(() => emit('changed'), 2000)
  } catch (err) {
    toast.add({ title: 'Fallback discovery failed', description: (err as Error).message, color: 'error' })
  } finally {
    discovering.value = false
  }
}
</script>

<template>
  <section class="space-y-4">
    <div class="flex items-center justify-between">
      <div>
        <h2 class="text-base font-semibold text-highlighted">
          Sources
        </h2>
        <p class="text-sm text-muted mt-0.5">
          {{ sources.length }} source{{ sources.length === 1 ? '' : 's' }} linked to this title
        </p>
      </div>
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
  </section>
</template>

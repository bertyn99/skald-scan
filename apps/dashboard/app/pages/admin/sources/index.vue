<template>
  <UPage>
    <UPageHeader
      title="Sources"
      description="Health and status of all manga sources across your library."
      :ui="{ title: 'font-display tracking-wide' }"
    >
      <template #headline>
        <span class="font-mono text-[10px] uppercase tracking-[0.22em] text-primary">
          Providers
        </span>
      </template>
    </UPageHeader>

    <UPageBody class="space-y-6">
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <UCard
          variant="subtle"
          class="corners"
        >
          <div class="flex items-center gap-3">
            <div class="flex size-10 items-center justify-center bg-primary/10 clip-cut-sm">
              <UIcon
                name="i-lucide-globe"
                class="size-5 text-primary"
              />
            </div>
            <div>
              <p class="font-mono text-2xl font-bold tabular-nums text-highlighted">
                {{ healthData?.totalSources ?? '-' }}
              </p>
              <p class="font-mono text-[10px] uppercase tracking-[0.16em] text-toned">
                Total sources
              </p>
            </div>
          </div>
        </UCard>
        <UCard
          variant="subtle"
          class="corners"
        >
          <div class="flex items-center gap-3">
            <div class="flex size-10 items-center justify-center bg-error/10 clip-cut-sm">
              <UIcon
                name="i-lucide-alert-triangle"
                class="size-5 text-error"
              />
            </div>
            <div>
              <p class="font-mono text-2xl font-bold tabular-nums text-highlighted">
                {{ healthData?.totalErrors ?? '-' }}
              </p>
              <p class="font-mono text-[10px] uppercase tracking-[0.16em] text-toned">
                Sources with errors
              </p>
            </div>
          </div>
        </UCard>
        <UCard
          variant="subtle"
          class="corners"
        >
          <div class="flex items-center gap-3">
            <div class="flex size-10 items-center justify-center bg-success/10 clip-cut-sm">
              <UIcon
                name="i-lucide-book-open"
                class="size-5 text-success"
              />
            </div>
            <div>
              <p class="font-mono text-2xl font-bold tabular-nums text-highlighted">
                {{ totalManga }}
              </p>
              <p class="font-mono text-[10px] uppercase tracking-[0.16em] text-toned">
                Manga tracked
              </p>
            </div>
          </div>
        </UCard>
      </div>

      <UCard variant="subtle">
        <div class="space-y-3">
          <div>
            <h3 class="text-sm font-semibold">
              Fallback Discovery
            </h3>
            <p class="text-xs text-muted mt-0.5">
              Search across all 13 sources for alternative providers for a specific manga.
            </p>
          </div>
          <div class="flex items-center gap-2">
            <UInput
              v-model="discoveryMangaId"
              icon="i-lucide-search"
              placeholder="Manga ID (e.g. abc-123)"
              class="flex-1"
            />
            <UButton
              color="primary"
              icon="i-lucide-compass"
              :loading="discovering"
              :disabled="!discoveryMangaId.trim()"
              @click="runDiscovery"
            >
              Find Sources
            </UButton>
          </div>
          <UAlert
            v-if="discoveryResult"
            :color="discoveryResult.error ? 'error' : 'success'"
            variant="subtle"
            :icon="discoveryResult.error ? 'i-lucide-alert-circle' : 'i-lucide-check-circle'"
            :title="discoveryResult.title"
            :description="discoveryResult.message"
            :actions="discoveryResult.libraryLink ? [{ label: 'Open manga', to: discoveryResult.libraryLink, color: 'neutral', variant: 'outline' }] : undefined"
          />
        </div>
      </UCard>

      <div
        v-if="pending"
        class="space-y-3"
      >
        <USkeleton
          v-for="i in 5"
          :key="i"
          class="h-20 w-full rounded-lg"
        />
      </div>

      <UAlert
        v-else-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-alert-circle"
        title="Failed to load source health"
        :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => refresh() }]"
      />

      <div
        v-else-if="healthData"
        class="space-y-3"
      >
        <UCard
          v-for="source in healthData.sources"
          :key="source.sourceId"
          variant="subtle"
        >
          <div class="flex items-center justify-between gap-4">
            <div class="flex items-center gap-3 min-w-0">
              <div class="flex flex-col gap-1 min-w-0">
                <div class="flex items-center gap-2">
                  <span class="text-sm font-semibold">{{ source.sourceName }}</span>
                  <UBadge
                    v-if="source.errorCount > 0"
                    color="error"
                    variant="subtle"
                    size="xs"
                  >
                    {{ source.errorCount }} error{{ source.errorCount === 1 ? '' : 's' }}
                  </UBadge>
                  <UBadge
                    v-if="source.syncingCount > 0"
                    color="primary"
                    variant="subtle"
                    size="xs"
                  >
                    {{ source.syncingCount }} syncing
                  </UBadge>
                </div>
                <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                  <span class="tabular-nums">{{ source.totalManga }} manga</span>
                  <span
                    v-if="source.primaryCount > 0"
                    class="tabular-nums"
                  >{{ source.primaryCount }} primary</span>
                  <span
                    v-if="source.autoSyncCount > 0"
                    class="tabular-nums"
                  >{{ source.autoSyncCount }} auto-sync</span>
                  <span
                    v-if="source.lastSyncedAt"
                    class="tabular-nums"
                  >
                    Last: {{ formatDate(source.lastSyncedAt) }}
                  </span>
                </div>
                <p
                  v-if="source.lastError"
                  class="text-xs text-error truncate"
                >
                  {{ source.lastError }}
                </p>
              </div>
            </div>
            <div class="shrink-0">
              <div
                class="size-3 rounded-full"
                :class="healthDotClass(source)"
                :title="healthTooltip(source)"
              />
            </div>
          </div>
        </UCard>
      </div>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: 'admin' })

useHead({ title: 'Sources — Skald Scan Dashboard' })

const toast = useToast()

const discoveryMangaId = ref('')
const discovering = ref(false)
const discoveryResult = ref<{ title: string, message: string, error: boolean, libraryLink?: string } | null>(null)

async function runDiscovery() {
  const mangaId = discoveryMangaId.value.trim()
  if (!mangaId) return
  discovering.value = true
  discoveryResult.value = null
  try {
    const res = await $fetch<{ jobId: string }>(`/api/manga/${mangaId}/fallback`, { method: 'POST' })
    discoveryResult.value = {
      title: 'Discovery started',
      message: `Job ${res.jobId} is searching for alternative sources. Check the manga detail page for results.`,
      error: false,
      libraryLink: `/admin/library/${mangaId}`
    }
    toast.add({
      title: 'Fallback discovery started',
      description: 'Alternative sources will appear on the manga detail page.',
      color: 'success',
      icon: 'i-lucide-compass'
    })
    refresh()
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Discovery failed'
    discoveryResult.value = { title: 'Discovery failed', message, error: true }
    toast.add({
      title: 'Discovery failed',
      description: message,
      color: 'error',
      icon: 'i-lucide-alert-circle'
    })
  } finally {
    discovering.value = false
  }
}

interface SourceHealth {
  sourceId: string
  sourceName: string
  totalManga: number
  primaryCount: number
  autoSyncCount: number
  errorCount: number
  syncingCount: number
  lastError: string | null
  lastSyncedAt: number | null
}

const { data: healthData, pending, error, refresh } = await useFetch<{
  sources: SourceHealth[]
  totalSources: number
  totalErrors: number
}>('/api/admin/sources/health')

const totalManga = computed(() =>
  healthData.value?.sources.reduce((sum, s) => sum + s.totalManga, 0) ?? 0
)

function healthDotClass(source: SourceHealth): string {
  if (source.errorCount > 0) return 'bg-error'
  if (source.syncingCount > 0) return 'bg-primary animate-pulse'
  if (source.totalManga === 0) return 'bg-muted'
  return 'bg-success'
}

function healthTooltip(source: SourceHealth): string {
  if (source.errorCount > 0) return `${source.errorCount} manga with sync errors`
  if (source.syncingCount > 0) return `${source.syncingCount} manga currently syncing`
  if (source.totalManga === 0) return 'No manga linked to this source'
  return 'Healthy'
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}
</script>

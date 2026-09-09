<template>
  <UPage>
    <UPageHeader
      title="Sources"
      description="Provider health, sync status, and upstream circuit state."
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
            <UTooltip
              :text="healthData
                ? `${healthData.contentSourceCount} content, ${healthData.metadataSourceCount} metadata`
                : 'Registered providers'"
            >
              <div class="flex size-10 items-center justify-center bg-primary/10 clip-cut-sm cursor-default">
                <UIcon
                  name="i-lucide-globe"
                  class="size-5 text-primary"
                />
              </div>
            </UTooltip>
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
            <UTooltip text="Sources with linked manga in sync error state">
              <div class="flex size-10 items-center justify-center bg-error/10 clip-cut-sm cursor-default">
                <UIcon
                  name="i-lucide-alert-triangle"
                  class="size-5 text-error"
                />
              </div>
            </UTooltip>
            <div>
              <p class="font-mono text-2xl font-bold tabular-nums text-highlighted">
                {{ healthData?.totalErrors ?? '-' }}
              </p>
              <p class="font-mono text-[10px] uppercase tracking-[0.16em] text-toned">
                Sync errors
              </p>
            </div>
          </div>
        </UCard>
        <UCard
          variant="subtle"
          class="corners"
        >
          <div class="flex items-center gap-3">
            <UTooltip text="Manga with at least one linked source row">
              <div class="flex size-10 items-center justify-center bg-success/10 clip-cut-sm cursor-default">
                <UIcon
                  name="i-lucide-book-open"
                  class="size-5 text-success"
                />
              </div>
            </UTooltip>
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
          <div class="flex items-center gap-2">
            <h3 class="text-sm font-semibold">
              Fallback discovery
            </h3>
            <UTooltip text="Search content sources for alternative chapter providers on a manga detail page.">
              <button
                type="button"
                class="inline-flex text-muted hover:text-default"
                aria-label="About fallback discovery"
              >
                <UIcon
                  name="i-lucide-info"
                  class="size-3.5"
                />
              </button>
            </UTooltip>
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
              Find sources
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
          class="h-16 w-full rounded-lg"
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
        class="space-y-6"
      >
        <section
          v-for="section in sourceSections"
          :key="section.key"
          class="space-y-3"
        >
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2 min-w-0">
              <h3 class="text-sm font-semibold">
                {{ section.title }}
              </h3>
              <UTooltip :text="section.description">
                <button
                  type="button"
                  class="inline-flex text-muted hover:text-default shrink-0"
                  :aria-label="section.title"
                >
                  <UIcon
                    name="i-lucide-info"
                    class="size-3.5"
                  />
                </button>
              </UTooltip>
            </div>
            <UBadge
              color="neutral"
              variant="subtle"
              size="xs"
              class="tabular-nums"
            >
              {{ section.sources.length }}
            </UBadge>
          </div>

          <UCard
            v-for="source in section.sources"
            :key="source.sourceId"
            variant="subtle"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0 flex-1 space-y-2">
                <div class="flex items-center gap-2 min-w-0">
                  <p class="text-sm font-semibold truncate">
                    {{ source.sourceName }}
                  </p>
                  <div class="flex items-center gap-1 shrink-0">
                    <UTooltip :text="kindTooltip(source)">
                      <span
                        class="inline-flex size-6 items-center justify-center rounded-md border border-default/60"
                        :class="source.kind === 'metadata' ? 'text-info' : 'text-muted'"
                      >
                        <UIcon
                          :name="source.kind === 'metadata' ? 'i-lucide-tags' : 'i-lucide-download'"
                          class="size-3.5"
                        />
                      </span>
                    </UTooltip>

                    <UTooltip
                      v-if="source.identityTrusted"
                      text="Identity trusted for import search and auto-linking"
                    >
                      <span class="inline-flex size-6 items-center justify-center rounded-md border border-primary/30 text-primary">
                        <UIcon
                          name="i-lucide-badge-check"
                          class="size-3.5"
                        />
                      </span>
                    </UTooltip>

                    <UTooltip
                      v-if="source.circuit.isOpen"
                      :text="circuitTooltip(source)"
                    >
                      <span class="inline-flex size-6 items-center justify-center rounded-md bg-warning/15 text-warning">
                        <UIcon
                          name="i-lucide-timer"
                          class="size-3.5"
                        />
                      </span>
                    </UTooltip>

                    <UTooltip
                      v-else-if="source.circuit.failureCount > 0"
                      :text="circuitTooltip(source)"
                    >
                      <span class="inline-flex size-6 items-center justify-center rounded-md border border-warning/40 text-warning">
                        <UIcon
                          name="i-lucide-unplug"
                          class="size-3.5"
                        />
                      </span>
                    </UTooltip>

                    <UTooltip
                      v-if="source.errorCount > 0"
                      :text="`${source.errorCount} linked manga with sync errors`"
                    >
                      <span class="inline-flex size-6 items-center justify-center rounded-md bg-error/15 text-error">
                        <UIcon
                          name="i-lucide-circle-x"
                          class="size-3.5"
                        />
                      </span>
                    </UTooltip>

                    <UTooltip
                      v-if="source.syncingCount > 0"
                      :text="`${source.syncingCount} manga currently syncing`"
                    >
                      <span class="inline-flex size-6 items-center justify-center rounded-md bg-primary/15 text-primary">
                        <UIcon
                          name="i-lucide-loader-circle"
                          class="size-3.5 animate-spin"
                        />
                      </span>
                    </UTooltip>
                  </div>
                </div>

                <div class="flex flex-wrap items-center gap-1">
                  <UTooltip :text="languagesTooltip(source)">
                    <span class="inline-flex h-6 items-center gap-1 rounded-md border border-default/60 px-1.5 text-[10px] font-mono tabular-nums text-muted">
                      <UIcon
                        name="i-lucide-languages"
                        class="size-3"
                      />
                      {{ source.defaultLanguages.map(l => l.toUpperCase()).join(' ') }}
                    </span>
                  </UTooltip>

                  <UTooltip :text="`${source.totalManga} manga linked`">
                    <span class="inline-flex h-6 items-center gap-1 rounded-md border border-default/60 px-1.5 text-[10px] font-mono tabular-nums text-muted">
                      <UIcon
                        name="i-lucide-library"
                        class="size-3"
                      />
                      {{ source.totalManga }}
                    </span>
                  </UTooltip>

                  <UTooltip
                    v-if="source.primaryCount > 0"
                    :text="`${source.primaryCount} primary source rows`"
                  >
                    <span class="inline-flex h-6 items-center gap-1 rounded-md border border-default/60 px-1.5 text-[10px] font-mono tabular-nums text-muted">
                      <UIcon
                        name="i-lucide-star"
                        class="size-3"
                      />
                      {{ source.primaryCount }}
                    </span>
                  </UTooltip>

                  <UTooltip
                    v-if="source.autoSyncCount > 0"
                    :text="`${source.autoSyncCount} rows with auto-sync enabled`"
                  >
                    <span class="inline-flex h-6 items-center gap-1 rounded-md border border-default/60 px-1.5 text-[10px] font-mono tabular-nums text-muted">
                      <UIcon
                        name="i-lucide-refresh-cw"
                        class="size-3"
                      />
                      {{ source.autoSyncCount }}
                    </span>
                  </UTooltip>

                  <UTooltip
                    v-if="source.lastSyncedAt"
                    :text="`Last sync ${formatDate(source.lastSyncedAt)}`"
                  >
                    <span class="inline-flex h-6 items-center gap-1 rounded-md border border-default/60 px-1.5 text-[10px] font-mono tabular-nums text-muted">
                      <UIcon
                        name="i-lucide-clock"
                        class="size-3"
                      />
                      {{ formatDateShort(source.lastSyncedAt) }}
                    </span>
                  </UTooltip>

                  <UTooltip :text="`Circuit cooldown after ${source.circuit.threshold} failures: ${formatBackoff(source.circuit.cooldownMs)}`">
                    <span class="inline-flex h-6 items-center gap-1 rounded-md border border-default/60 px-1.5 text-[10px] font-mono tabular-nums text-muted">
                      <UIcon
                        name="i-lucide-hourglass"
                        class="size-3"
                      />
                      {{ formatBackoff(source.circuit.cooldownMs) }}
                    </span>
                  </UTooltip>
                </div>

                <UTooltip
                  v-if="source.lastError"
                  :text="source.lastError"
                >
                  <p class="text-xs text-error truncate cursor-default">
                    {{ source.lastError }}
                  </p>
                </UTooltip>
              </div>

              <UTooltip :text="healthTooltip(source)">
                <div
                  class="size-3 rounded-full shrink-0 mt-1.5 cursor-default"
                  :class="healthDotClass(source)"
                />
              </UTooltip>
            </div>
          </UCard>
        </section>
      </div>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
definePageMeta({ layout: 'admin', auth: { user: { role: 'admin' } } })

useHead({ title: 'Sources — Skald Scan Dashboard' })

const toast = useToast()
const mangaOps = useMangaOps()

const discoveryMangaId = ref('')
const discovering = ref(false)
const discoveryResult = ref<{ title: string, message: string, error: boolean, libraryLink?: string } | null>(null)

async function runDiscovery() {
  const mangaId = discoveryMangaId.value.trim()
  if (!mangaId) return
  discovering.value = true
  discoveryResult.value = null
  try {
    const res = await mangaOps.startFallback(mangaId)
    discoveryResult.value = {
      title: 'Discovery started',
      message: `Job ${res.jobId} is searching for alternative sources. Check the manga detail page for results.`,
      error: false,
      libraryLink: `/library/${mangaId}`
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

interface SourceCircuitHealth {
  failureCount: number
  threshold: number
  cooldownMs: number
  isOpen: boolean
  blockedUntil: number | null
  retryAfterMs: number | null
}

interface SourceHealth {
  sourceId: string
  sourceName: string
  kind: 'content' | 'metadata'
  defaultLanguages: string[]
  identityTrusted: boolean
  circuit: SourceCircuitHealth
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
  contentSourceCount: number
  metadataSourceCount: number
  totalErrors: number
}>('/api/admin/sources/health')

const totalManga = computed(() =>
  healthData.value?.sources.reduce((sum, s) => sum + s.totalManga, 0) ?? 0
)

const sourceSections = computed(() => {
  const sources = healthData.value?.sources ?? []
  return [
    {
      key: 'content',
      title: 'Content sources',
      description: 'Chapter listings and page downloads for linked manga.',
      sources: sources.filter(source => source.kind === 'content')
    },
    {
      key: 'metadata',
      title: 'Metadata sources',
      description: 'Titles, tags, and enrichment only. Not used for chapter downloads.',
      sources: sources.filter(source => source.kind === 'metadata')
    }
  ].filter(section => section.sources.length > 0)
})

function kindTooltip(source: SourceHealth): string {
  return source.kind === 'metadata'
    ? 'Metadata source: enrichment only, no chapter downloads'
    : 'Content source: chapters and pages'
}

function languagesTooltip(source: SourceHealth): string {
  return `Default languages: ${source.defaultLanguages.map(l => l.toUpperCase()).join(', ')}`
}

function circuitTooltip(source: SourceHealth): string {
  if (source.circuit.isOpen) {
    return `Circuit open. Retry in ${formatBackoff(source.circuit.retryAfterMs)} (${source.circuit.failureCount}/${source.circuit.threshold} failures)`
  }
  if (source.circuit.failureCount > 0) {
    return `${source.circuit.failureCount}/${source.circuit.threshold} upstream failures before ${formatBackoff(source.circuit.cooldownMs)} cooldown`
  }
  return `Circuit healthy. Cooldown ${formatBackoff(source.circuit.cooldownMs)} after ${source.circuit.threshold} failures`
}

function healthDotClass(source: SourceHealth): string {
  if (source.circuit.isOpen) return 'bg-warning animate-pulse'
  if (source.errorCount > 0) return 'bg-error'
  if (source.syncingCount > 0) return 'bg-primary animate-pulse'
  if (source.totalManga === 0) return 'bg-muted'
  return 'bg-success'
}

function healthTooltip(source: SourceHealth): string {
  if (source.circuit.isOpen) {
    return `Circuit open. Retry in ${formatBackoff(source.circuit.retryAfterMs)}`
  }
  if (source.circuit.failureCount > 0) {
    return `${source.circuit.failureCount}/${source.circuit.threshold} upstream failures`
  }
  if (source.errorCount > 0) return `${source.errorCount} manga with sync errors`
  if (source.syncingCount > 0) return `${source.syncingCount} manga currently syncing`
  if (source.kind === 'metadata') return 'Metadata-only source'
  if (source.totalManga === 0) return 'No manga linked'
  return 'Healthy'
}

function formatBackoff(ms: number | null): string {
  if (ms == null || ms <= 0) return '0s'
  if (ms >= 60_000) {
    const minutes = Math.floor(ms / 60_000)
    const seconds = Math.ceil((ms % 60_000) / 1000)
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
  }
  return `${Math.ceil(ms / 1000)}s`
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function formatDateShort(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric'
  })
}
</script>

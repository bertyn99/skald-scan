<template>
  <UPage>
    <UPageHeader
      title="Jobs"
      description="Monitor control and download queue workers, recent job history, and manga sync failures."
    />

    <UPageBody class="space-y-6">
      <div v-if="pending" class="space-y-4">
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <USkeleton class="h-36 rounded-lg" />
          <USkeleton class="h-36 rounded-lg" />
        </div>
        <USkeleton class="h-64 rounded-lg" />
      </div>

      <UAlert
        v-else-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-alert-circle"
        title="Failed to load jobs"
        description="Queue history and sync errors are unavailable right now."
        :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => refresh() }]"
      />

      <template v-else>
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <UCard
            v-for="queueCard in queueCards"
            :key="queueCard.key"
            variant="subtle"
          >
            <template #header>
              <div class="flex items-center justify-between gap-3">
                <div class="flex items-center gap-2">
                  <UIcon
                    :name="queueCard.icon"
                    class="size-5 text-primary"
                  />
                  <div>
                    <h2 class="font-semibold">
                      {{ queueCard.label }} queue
                    </h2>
                    <p class="text-xs text-muted">
                      {{ queueCard.description }}
                    </p>
                  </div>
                </div>
                <UBadge
                  :color="queueCard.activeCount > 0 ? 'warning' : 'success'"
                  variant="subtle"
                >
                  {{ queueCard.activeCount }} active
                </UBadge>
              </div>
            </template>

            <div class="grid grid-cols-3 gap-3">
              <div
                v-for="stat in queueCard.stats"
                :key="stat.key"
                class="rounded-md bg-elevated/50 px-3 py-2"
              >
                <p class="text-xs text-muted">
                  {{ stat.label }}
                </p>
                <p class="text-xl font-semibold tabular-nums">
                  {{ stat.value }}
                </p>
              </div>
            </div>
          </UCard>
        </div>

        <p
          v-if="summaryNote"
          class="text-xs text-muted"
        >
          {{ summaryNote }}
        </p>

        <UCard variant="subtle">
          <template #header>
            <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 class="font-semibold">
                  Recent jobs
                </h2>
                <p class="text-xs text-muted mt-0.5">
                  Latest {{ jobs.length }} entries from processed job history.
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <USelect
                  v-model="queueFilter"
                  :items="queueFilterItems"
                  class="w-40"
                />
                <USelect
                  v-model="statusFilter"
                  :items="statusFilterItems"
                  class="w-40"
                />
                <UButton
                  variant="outline"
                  color="neutral"
                  icon="i-lucide-refresh-cw"
                  :loading="pending"
                  @click="refresh()"
                >
                  Refresh
                </UButton>
              </div>
            </div>
          </template>

          <UEmpty
            v-if="jobs.length === 0"
            icon="i-lucide-list-checks"
            title="No jobs match these filters"
            description="Try clearing the queue or status filter."
            variant="subtle"
          />

          <UTable
            v-else
            :data="jobs"
            :columns="columns"
          />
        </UCard>

        <UCard
          v-if="syncErrors.length"
          variant="subtle"
        >
          <template #header>
            <div class="flex items-center justify-between gap-3">
              <div>
                <h2 class="font-semibold">
                  Manga sync errors
                </h2>
                <p class="text-xs text-muted mt-0.5">
                  Source rows reporting a last sync failure.
                </p>
              </div>
              <UBadge
                color="error"
                variant="subtle"
              >
                {{ syncErrors.length }}
              </UBadge>
            </div>
          </template>

          <ul class="space-y-3">
            <li
              v-for="item in syncErrors"
              :key="`${item.mangaId}-${item.sourceId}`"
              class="rounded-md border border-default px-3 py-2"
            >
              <div class="flex flex-wrap items-center gap-2 text-sm">
                <NuxtLink
                  :to="`/admin/library/${item.mangaId}`"
                  class="font-medium text-primary hover:underline"
                >
                  {{ item.mangaId }}
                </NuxtLink>
                <UBadge
                  color="neutral"
                  variant="subtle"
                  size="xs"
                >
                  {{ item.sourceId }}
                </UBadge>
                <UBadge
                  v-if="item.syncStatus"
                  :color="item.syncStatus === 'error' ? 'error' : 'warning'"
                  variant="subtle"
                  size="xs"
                >
                  {{ item.syncStatus }}
                </UBadge>
              </div>
              <p class="text-sm text-muted mt-1 break-words">
                {{ item.lastError }}
              </p>
            </li>
          </ul>
        </UCard>
      </template>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { h, resolveComponent } from 'vue'

definePageMeta({ layout: 'admin', middleware: 'admin' })

useHead({ title: 'Jobs — Skald Scan Dashboard' })

type JobStatus = 'processing' | 'completed' | 'failed'
type JobQueue = 'control' | 'download'

type JobRow = {
  jobId: string
  status: JobStatus
  type: string
  typeLabel: string
  queue: JobQueue
  queueLabel: string
  mangaId: string | null
  chapterId: string | null
  detail: string | null
  error: string | null
  processedAt: number | null
  claimedAt: number | null
}

type JobsResponse = {
  summary: Record<JobQueue, Record<JobStatus, number>>
  summarySampleSize: number
  jobs: JobRow[]
  syncErrors: Array<{
    mangaId: string
    sourceId: string
    lastError: string | null
    syncStatus: string | null
  }>
}

const UBadge = resolveComponent('UBadge')
const NuxtLink = resolveComponent('NuxtLink')

const queueFilter = ref<'all' | JobQueue>('all')
const statusFilter = ref<'all' | JobStatus>('all')

const jobsQuery = computed(() => ({
  ...(queueFilter.value !== 'all' ? { queue: queueFilter.value } : {}),
  ...(statusFilter.value !== 'all' ? { status: statusFilter.value } : {})
}))

const { data, pending, error, refresh } = await useFetch<JobsResponse>('/api/admin/jobs', {
  query: jobsQuery,
  watch: [jobsQuery]
})

const jobs = computed(() => data.value?.jobs ?? [])
const syncErrors = computed(() => data.value?.syncErrors ?? [])

const summaryNote = computed(() => {
  const sampleSize = data.value?.summarySampleSize ?? 0
  if (sampleSize === 0) {
    return undefined
  }
  return `Queue totals are computed from the ${sampleSize} most recent jobs.`
})

const queueFilterItems = [
  { label: 'All queues', value: 'all' },
  { label: 'Control', value: 'control' },
  { label: 'Download', value: 'download' }
]

const statusFilterItems = [
  { label: 'All statuses', value: 'all' },
  { label: 'Processing', value: 'processing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Failed', value: 'failed' }
]

const queueCards = computed(() => {
  const summary = data.value?.summary
  if (!summary) {
    return []
  }

  return [
    {
      key: 'control',
      label: 'Control',
      description: 'Import, chapter sync, and fallback discovery',
      icon: 'i-lucide-workflow',
      activeCount: summary.control.processing,
      stats: [
        { key: 'processing', label: 'Processing', value: summary.control.processing },
        { key: 'completed', label: 'Completed', value: summary.control.completed },
        { key: 'failed', label: 'Failed', value: summary.control.failed }
      ]
    },
    {
      key: 'download',
      label: 'Download',
      description: 'Page downloads and ZIP extraction',
      icon: 'i-lucide-download',
      activeCount: summary.download.processing,
      stats: [
        { key: 'processing', label: 'Processing', value: summary.download.processing },
        { key: 'completed', label: 'Completed', value: summary.download.completed },
        { key: 'failed', label: 'Failed', value: summary.download.failed }
      ]
    }
  ]
})

function statusColor(status: JobStatus): 'warning' | 'success' | 'error' {
  switch (status) {
    case 'processing':
      return 'warning'
    case 'completed':
      return 'success'
    case 'failed':
      return 'error'
    default: {
      const unhandled: never = status
      throw new Error(`Unknown job status: ${unhandled}`)
    }
  }
}

function queueColor(queue: JobQueue): 'primary' | 'info' {
  return queue === 'control' ? 'primary' : 'info'
}

function formatTimestamp(ts: number | null): string {
  if (!ts) {
    return '—'
  }
  return new Date(ts).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const columns: TableColumn<JobRow>[] = [
  {
    accessorKey: 'typeLabel',
    header: 'Type',
    cell: ({ row }) => h('div', { class: 'space-y-1' }, [
      h('p', { class: 'font-medium' }, row.original.typeLabel),
      row.original.detail
        ? h('p', { class: 'text-xs text-muted' }, row.original.detail)
        : null
    ])
  },
  {
    accessorKey: 'queueLabel',
    header: 'Queue',
    cell: ({ row }) => h(UBadge, {
      color: queueColor(row.original.queue),
      variant: 'subtle',
      size: 'xs'
    }, () => row.original.queueLabel)
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => h(UBadge, {
      color: statusColor(row.original.status),
      variant: 'subtle',
      size: 'xs'
    }, () => row.original.status)
  },
  {
    accessorKey: 'mangaId',
    header: 'Manga',
    cell: ({ row }) => row.original.mangaId
      ? h(NuxtLink, {
          to: `/admin/library/${row.original.mangaId}`,
          class: 'text-primary hover:underline text-sm'
        }, () => row.original.mangaId)
      : h('span', { class: 'text-muted' }, '—')
  },
  {
    accessorKey: 'error',
    header: 'Error',
    cell: ({ row }) => row.original.error
      ? h('span', { class: 'text-sm text-error line-clamp-2' }, row.original.error)
      : h('span', { class: 'text-muted' }, '—')
  },
  {
    accessorKey: 'processedAt',
    header: 'Processed',
    cell: ({ row }) => h('span', { class: 'text-muted tabular-nums text-sm' }, formatTimestamp(row.original.processedAt))
  },
  {
    accessorKey: 'jobId',
    header: 'Job ID',
    cell: ({ row }) => h('span', { class: 'font-mono text-xs text-muted' }, row.original.jobId)
  }
]
</script>

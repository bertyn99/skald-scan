<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { h, resolveComponent } from 'vue'

import type { JobQueueFilter, JobRow, JobStatusFilter } from '~/types/admin-jobs'
import {
  formatJobTimestamp,
  jobTypeIcon,
  QUEUE_FILTER_ITEMS,
  queueColor,
  resultToneColor,
  shortId,
  STATUS_FILTER_ITEMS,
  statusColor
} from '~/utils/admin-jobs'

const props = defineProps<{
  jobs: JobRow[]
  refreshing?: boolean
}>()

const emit = defineEmits<{
  refresh: []
  jobCancelled: []
}>()

const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')
const UTooltip = resolveComponent('UTooltip')
const UIcon = resolveComponent('UIcon')
const NuxtLink = resolveComponent('NuxtLink')

const toast = useToast()
const mangaOps = useMangaOps()

const queueFilter = ref<JobQueueFilter>('all')
const statusFilter = ref<JobStatusFilter>('all')

const detailsModalOpen = ref(false)
const detailsTarget = ref<JobRow | null>(null)
const cancelModalOpen = ref(false)
const cancelTarget = ref<JobRow | null>(null)
const cancellingJobId = ref<string | null>(null)

const filteredJobs = computed(() => props.jobs.filter((job) => {
  if (queueFilter.value !== 'all' && job.queue !== queueFilter.value) {
    return false
  }
  if (statusFilter.value !== 'all' && job.status !== statusFilter.value) {
    return false
  }
  return true
}))

function openDetailsModal(job: JobRow) {
  detailsTarget.value = job
  detailsModalOpen.value = true
}

function openCancelModal(job: JobRow) {
  cancelTarget.value = job
  cancelModalOpen.value = true
}

function openCancelFromDetails() {
  if (!detailsTarget.value) {
    return
  }
  detailsModalOpen.value = false
  openCancelModal(detailsTarget.value)
}

async function confirmCancelJob() {
  if (!cancelTarget.value) {
    return
  }

  const jobId = cancelTarget.value.jobId
  cancellingJobId.value = jobId

  try {
    const result = await mangaOps.cancelJob(jobId)

    toast.add({
      title: 'Job stopped',
      description: result.chapterReleased
        ? 'Chapter released from processing. You can sync or redownload it.'
        : 'Job marked as failed.',
      color: 'success'
    })
    cancelModalOpen.value = false
    cancelTarget.value = null
    emit('jobCancelled')
  } catch (error) {
    toast.add({
      title: 'Failed to stop job',
      description: error instanceof Error ? error.message : 'Unknown error',
      color: 'error'
    })
  } finally {
    cancellingJobId.value = null
  }
}

const columns: TableColumn<JobRow>[] = [
  {
    id: 'type',
    header: '',
    cell: ({ row }) => h(UTooltip, { text: row.original.typeLabel }, {
      default: () => h(UButton, {
        'icon': jobTypeIcon(row.original.type),
        'color': 'neutral',
        'variant': 'ghost',
        'size': 'xs',
        'aria-label': row.original.typeLabel
      })
    })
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
    cell: ({ row }) => h('div', { class: 'flex items-center gap-1.5' }, [
      h(UBadge, {
        color: statusColor(row.original.status),
        variant: 'subtle',
        size: 'xs'
      }, () => row.original.status),
      row.original.error
        ? h(UTooltip, { text: row.original.error }, {
            default: () => h(UIcon, {
              name: 'i-lucide-alert-circle',
              class: 'size-4 text-error shrink-0'
            })
          })
        : null
    ])
  },
  {
    accessorKey: 'detail',
    header: 'Result',
    cell: ({ row }) => row.original.detail
      ? h(UBadge, {
          color: resultToneColor(row.original.resultTone) ?? 'neutral',
          variant: 'subtle',
          size: 'xs',
          class: 'max-w-56 truncate'
        }, () => row.original.detail)
      : h('span', { class: 'text-muted' }, '—')
  },
  {
    accessorKey: 'mangaId',
    header: 'Manga',
    cell: ({ row }) => row.original.mangaId
      ? h(UTooltip, { text: row.original.mangaId }, {
          default: () => h(NuxtLink, {
            to: `/library/${row.original.mangaId}`,
            class: 'text-primary hover:underline text-sm font-mono'
          }, () => shortId(row.original.mangaId!))
        })
      : h('span', { class: 'text-muted' }, '—')
  },
  {
    accessorKey: 'processedAt',
    header: 'Processed',
    cell: ({ row }) => h('span', { class: 'text-muted tabular-nums text-sm' }, formatJobTimestamp(row.original.processedAt))
  },
  {
    id: 'actions',
    header: '',
    cell: ({ row }) => h('div', { class: 'flex items-center justify-end gap-1' }, [
      h(UButton, {
        'size': 'xs',
        'color': 'neutral',
        'variant': 'ghost',
        'icon': 'i-lucide-eye',
        'aria-label': 'View job details',
        'onClick': () => openDetailsModal(row.original)
      }),
      row.original.status === 'processing'
        ? h(UButton, {
            'size': 'xs',
            'color': 'error',
            'variant': 'ghost',
            'icon': 'i-lucide-square',
            'aria-label': 'Stop job',
            'onClick': () => openCancelModal(row.original)
          })
        : null
    ])
  }
]
</script>

<template>
  <UCard variant="subtle">
    <template #header>
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 class="font-semibold">
            Recent jobs
          </h2>
          <p class="text-xs text-muted mt-0.5">
            Showing {{ filteredJobs.length }} of {{ jobs.length }} loaded entries.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <USelect
            v-model="queueFilter"
            :items="[...QUEUE_FILTER_ITEMS]"
            class="w-40"
          />
          <USelect
            v-model="statusFilter"
            :items="[...STATUS_FILTER_ITEMS]"
            class="w-40"
          />
          <UButton
            variant="outline"
            color="neutral"
            icon="i-lucide-refresh-cw"
            :loading="refreshing"
            @click="emit('refresh')"
          >
            Refresh
          </UButton>
        </div>
      </div>
    </template>

    <UEmpty
      v-if="filteredJobs.length === 0"
      icon="i-lucide-list-checks"
      title="No jobs match these filters"
      description="Try clearing the queue or status filter."
      variant="subtle"
    />

    <UTable
      v-else
      :data="filteredJobs"
      :columns="columns"
    />
  </UCard>

  <UModal
    v-model:open="detailsModalOpen"
    :title="detailsTarget ? detailsTarget.typeLabel : 'Job details'"
  >
    <template #body>
      <dl
        v-if="detailsTarget"
        class="space-y-3 text-sm"
      >
        <div class="flex flex-wrap gap-x-6 gap-y-2">
          <div>
            <dt class="text-muted text-xs">
              Status
            </dt>
            <dd class="mt-0.5">
              <UBadge
                :color="statusColor(detailsTarget.status)"
                variant="subtle"
                size="xs"
              >
                {{ detailsTarget.status }}
              </UBadge>
            </dd>
          </div>
          <div>
            <dt class="text-muted text-xs">
              Queue
            </dt>
            <dd class="mt-0.5">
              <UBadge
                :color="queueColor(detailsTarget.queue)"
                variant="subtle"
                size="xs"
              >
                {{ detailsTarget.queueLabel }}
              </UBadge>
            </dd>
          </div>
          <div>
            <dt class="text-muted text-xs">
              Processed
            </dt>
            <dd class="mt-0.5 tabular-nums">
              {{ formatJobTimestamp(detailsTarget.processedAt) }}
            </dd>
          </div>
          <div>
            <dt class="text-muted text-xs">
              Claimed
            </dt>
            <dd class="mt-0.5 tabular-nums">
              {{ formatJobTimestamp(detailsTarget.claimedAt) }}
            </dd>
          </div>
        </div>

        <div>
          <dt class="text-muted text-xs">
            Job ID
          </dt>
          <dd class="mt-0.5 font-mono text-xs break-all">
            {{ detailsTarget.jobId }}
          </dd>
        </div>

        <div v-if="detailsTarget.mangaId">
          <dt class="text-muted text-xs">
            Manga
          </dt>
          <dd class="mt-0.5">
            <NuxtLink
              :to="`/library/${detailsTarget.mangaId}`"
              class="text-primary hover:underline font-mono text-xs break-all"
            >
              {{ detailsTarget.mangaId }}
            </NuxtLink>
          </dd>
        </div>

        <div v-if="detailsTarget.chapterId">
          <dt class="text-muted text-xs">
            Chapter
          </dt>
          <dd class="mt-0.5 font-mono text-xs break-all">
            {{ detailsTarget.chapterId }}
          </dd>
        </div>

        <div v-if="detailsTarget.detail">
          <dt class="text-muted text-xs">
            Result
          </dt>
          <dd class="mt-0.5">
            <UBadge
              :color="resultToneColor(detailsTarget.resultTone) ?? 'neutral'"
              variant="subtle"
              size="xs"
            >
              {{ detailsTarget.detail }}
            </UBadge>
          </dd>
        </div>

        <div
          v-if="detailsTarget.pagesListed != null || detailsTarget.pagesStored != null"
          class="flex flex-wrap gap-x-6 gap-y-2"
        >
          <div>
            <dt class="text-muted text-xs">
              Pages listed
            </dt>
            <dd class="mt-0.5 tabular-nums">
              {{ detailsTarget.pagesListed ?? '—' }}
            </dd>
          </div>
          <div>
            <dt class="text-muted text-xs">
              Pages stored
            </dt>
            <dd class="mt-0.5 tabular-nums">
              {{ detailsTarget.pagesStored ?? '—' }}
            </dd>
          </div>
        </div>

        <div v-if="detailsTarget.error">
          <dt class="text-muted text-xs">
            Error
          </dt>
          <dd class="mt-0.5 text-error wrap-break-word whitespace-pre-wrap">
            {{ detailsTarget.error }}
          </dd>
        </div>
      </dl>
    </template>
    <template #footer>
      <UButton
        variant="outline"
        color="neutral"
        @click="detailsModalOpen = false"
      >
        Close
      </UButton>
      <UButton
        v-if="detailsTarget?.status === 'processing'"
        color="error"
        icon="i-lucide-square"
        @click="openCancelFromDetails"
      >
        Stop job
      </UButton>
    </template>
  </UModal>

  <UModal
    v-model:open="cancelModalOpen"
    title="Stop processing job"
  >
    <template #body>
      <p class="text-sm text-toned">
        Stop job
        <span class="font-mono text-xs">{{ cancelTarget?.jobId }}</span>?
        This marks the job as failed so it no longer appears active.
      </p>
      <p
        v-if="cancelTarget?.chapterId"
        class="text-sm text-muted mt-2"
      >
        The linked chapter will be released from
        <strong>processing</strong> so you can sync or redownload it again.
      </p>
    </template>
    <template #footer>
      <UButton
        variant="outline"
        color="neutral"
        @click="cancelModalOpen = false"
      >
        Keep running
      </UButton>
      <UButton
        color="error"
        icon="i-lucide-square"
        :loading="cancellingJobId !== null"
        @click="confirmCancelJob"
      >
        Stop job
      </UButton>
    </template>
  </UModal>
</template>

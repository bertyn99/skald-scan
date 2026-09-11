<template>
  <UPage>
    <UPageHeader
      title="Inbox"
      description="Member Catalog Proposals, Catalog Reports, and App Reports. Accept reuses Import — it does not auto-ingest."
    />

    <UPageBody class="space-y-6">
      <UTabs
        v-model="tab"
        :items="tabItems"
        class="w-full"
      >
        <template #proposals>
          <div class="pt-4 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <USelect
                v-model="proposalStatus"
                :items="proposalStatusItems"
                value-key="value"
                class="w-44"
                aria-label="Proposal status"
              />
              <UButton
                color="neutral"
                variant="outline"
                icon="i-lucide-refresh-cw"
                :loading="proposalsPending"
                @click="refreshProposals()"
              >
                Refresh
              </UButton>
            </div>

            <UAlert
              v-if="proposalsError"
              color="error"
              variant="subtle"
              title="Could not load proposals"
              :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => refreshProposals() }]"
            />
            <UEmpty
              v-else-if="proposalRows.length === 0 && !proposalsPending"
              icon="i-lucide-inbox"
              title="No proposals"
              description="When Members request a missing title, it appears here."
              variant="subtle"
            />
            <ul
              v-else
              class="space-y-3"
            >
              <li
                v-for="item in proposalRows"
                :key="item.id"
                class="border border-default rounded-lg p-4 space-y-3 bg-elevated"
              >
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="min-w-0 space-y-1">
                    <p class="font-display font-semibold text-highlighted">
                      {{ item.title }}
                    </p>
                    <p class="text-sm text-muted">
                      {{ item.proposedBy.name || item.proposedBy.email }}
                      · {{ item.supporterCount }} supporter{{ item.supporterCount === 1 ? '' : 's' }}
                      · {{ formatDate(item.createdAt) }}
                    </p>
                    <p
                      v-if="item.note"
                      class="text-sm text-toned"
                    >
                      {{ item.note }}
                    </p>
                  </div>
                  <UBadge
                    :color="proposalColor(item.status)"
                    variant="subtle"
                    class="font-mono uppercase"
                  >
                    {{ item.status }}
                  </UBadge>
                </div>
                <div
                  v-if="item.status === CatalogProposalStatus.Pending"
                  class="flex flex-wrap gap-2"
                >
                  <UButton
                    :to="`/import?q=${encodeURIComponent(item.title)}`"
                    color="primary"
                    icon="i-lucide-download"
                    size="sm"
                  >
                    Open in Import
                  </UButton>
                  <UButton
                    color="neutral"
                    variant="outline"
                    size="sm"
                    @click="openReview('accept', item)"
                  >
                    Mark imported
                  </UButton>
                  <UButton
                    color="neutral"
                    variant="outline"
                    size="sm"
                    @click="openReview('link', item)"
                  >
                    Link existing
                  </UButton>
                  <UButton
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    @click="openReview('decline', item)"
                  >
                    Decline
                  </UButton>
                </div>
                <p
                  v-else-if="item.linkedMangaId"
                  class="text-sm"
                >
                  Linked to
                  <NuxtLink
                    :to="`/library/${item.linkedMangaId}`"
                    class="text-primary hover:underline"
                  >
                    {{ item.linkedMangaTitle || item.linkedMangaId }}
                  </NuxtLink>
                </p>
              </li>
            </ul>
          </div>
        </template>

        <template #reports>
          <div class="pt-4 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <USelect
                v-model="reportStatus"
                :items="reportStatusItems"
                value-key="value"
                class="w-44"
                aria-label="Catalog report status"
              />
              <UButton
                color="neutral"
                variant="outline"
                icon="i-lucide-refresh-cw"
                :loading="reportsPending"
                @click="refreshReports()"
              >
                Refresh
              </UButton>
            </div>

            <UAlert
              v-if="reportsError"
              color="error"
              variant="subtle"
              title="Could not load reports"
              :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => refreshReports() }]"
            />
            <UEmpty
              v-else-if="reportRows.length === 0 && !reportsPending"
              icon="i-lucide-flag"
              title="No catalog reports"
              description="Problems Members flag on hosted titles appear here."
              variant="subtle"
            />
            <ul
              v-else
              class="space-y-3"
            >
              <li
                v-for="item in reportRows"
                :key="item.id"
                class="border border-default rounded-lg p-4 space-y-3 bg-elevated"
              >
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="min-w-0 space-y-1">
                    <p class="font-display font-semibold text-highlighted">
                      {{ item.mangaTitle || item.mangaId }}
                    </p>
                    <p class="text-sm text-muted">
                      {{ reportKindLabel(item.kind) }}
                      · {{ item.reportedBy.name || item.reportedBy.email }}
                      · {{ formatDate(item.createdAt) }}
                    </p>
                    <p
                      v-if="item.note"
                      class="text-sm text-toned"
                    >
                      {{ item.note }}
                    </p>
                  </div>
                  <UBadge
                    :color="reportColor(item.status)"
                    variant="subtle"
                    class="font-mono uppercase"
                  >
                    {{ item.status }}
                  </UBadge>
                </div>
                <div
                  v-if="item.status === CatalogReportStatus.Pending"
                  class="flex flex-wrap gap-2"
                >
                  <UButton
                    :to="`/library/${item.mangaId}`"
                    color="primary"
                    size="sm"
                  >
                    Open manga
                  </UButton>
                  <UButton
                    color="neutral"
                    variant="outline"
                    size="sm"
                    @click="resolveReport(item.id)"
                  >
                    Mark resolved
                  </UButton>
                  <UButton
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    @click="declineReport(item.id)"
                  >
                    Decline
                  </UButton>
                </div>
              </li>
            </ul>
          </div>
        </template>

        <template #app>
          <div class="pt-4 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <USelect
                v-model="appReportStatus"
                :items="reportStatusItems"
                value-key="value"
                class="w-44"
                aria-label="App report status"
              />
              <UButton
                color="neutral"
                variant="outline"
                icon="i-lucide-refresh-cw"
                :loading="appReportsPending"
                @click="refreshAppReports()"
              >
                Refresh
              </UButton>
            </div>

            <UAlert
              v-if="appReportsError"
              color="error"
              variant="subtle"
              title="Could not load app reports"
              :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => refreshAppReports() }]"
            />
            <UEmpty
              v-else-if="appReportRows.length === 0 && !appReportsPending"
              icon="i-lucide-bug"
              title="No app reports"
              description="Layout, broken-control, and other reader bugs appear here."
              variant="subtle"
            />
            <ul
              v-else
              class="space-y-3"
            >
              <li
                v-for="item in appReportRows"
                :key="item.id"
                class="border border-default rounded-lg p-4 space-y-3 bg-elevated"
              >
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="min-w-0 space-y-1">
                    <p class="font-display font-semibold text-highlighted">
                      {{ appKindLabel(item.kind) }}
                    </p>
                    <p class="text-sm text-muted">
                      {{ item.pagePath }}
                      · {{ item.reportedBy.name || item.reportedBy.email }}
                      · {{ formatDate(item.createdAt) }}
                    </p>
                    <p class="text-sm text-toned">
                      {{ item.note }}
                    </p>
                    <p
                      v-if="item.viewport || item.userAgent"
                      class="font-mono text-[10px] uppercase tracking-wider text-muted break-all"
                    >
                      <span v-if="item.viewport">{{ item.viewport }}</span>
                      <span v-if="item.userAgent"> · {{ truncateAgent(item.userAgent) }}</span>
                    </p>
                  </div>
                  <UBadge
                    :color="appReportColor(item.status)"
                    variant="subtle"
                    class="font-mono uppercase"
                  >
                    {{ item.status }}
                  </UBadge>
                </div>
                <div
                  v-if="item.status === AppReportStatus.Pending"
                  class="flex flex-wrap gap-2"
                >
                  <UButton
                    color="neutral"
                    variant="outline"
                    size="sm"
                    @click="resolveAppReport(item.id)"
                  >
                    Mark resolved
                  </UButton>
                  <UButton
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    @click="declineAppReport(item.id)"
                  >
                    Decline
                  </UButton>
                </div>
              </li>
            </ul>
          </div>
        </template>
      </UTabs>
    </UPageBody>

    <UModal v-model:open="reviewOpen">
      <template #content>
        <div class="p-5 space-y-4">
          <h2 class="font-display font-semibold">
            {{ reviewTitle }}
          </h2>
          <UFormField
            v-if="reviewMode === 'link' || reviewMode === 'accept'"
            :label="reviewMode === 'accept' ? 'Imported manga' : 'Existing manga'"
            required
          >
            <USelectMenu
              v-model="reviewMangaId"
              v-model:search-term="mangaSearchTerm"
              :items="mangaSearchItems"
              value-key="value"
              label-key="label"
              :loading="mangaSearchLoading"
              ignore-filter
              placeholder="Search library titles"
              :search-input="{
                icon: 'i-lucide-search',
                placeholder: 'Search by title',
                loading: mangaSearchLoading
              }"
              :ui="{ content: 'min-w-fit' }"
              class="w-full"
            >
              <template #item-label="{ item }">
                <span>{{ item.label }}</span>
                <span class="block text-xs text-muted">
                  {{ item.status }} · {{ item.chapterCount }} ch
                </span>
              </template>
            </USelectMenu>
          </UFormField>
          <UFormField label="Note">
            <UTextarea
              v-model="reviewNote"
              :rows="3"
              class="w-full"
            />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              @click="reviewOpen = false"
            >
              Cancel
            </UButton>
            <UButton
              color="primary"
              :loading="reviewing"
              :disabled="!canSubmitReview"
              @click="submitReview"
            >
              Confirm
            </UButton>
          </div>
        </div>
      </template>
    </UModal>
  </UPage>
</template>

<script setup lang="ts">
import type { TabsItem } from '@nuxt/ui'
import {
  AppReportKind,
  AppReportStatus,
  CatalogProposalStatus,
  CatalogReportKind,
  CatalogReportStatus,
  type AdminAppReportsResponse,
  type AdminCatalogProposal,
  type AdminCatalogProposalsResponse,
  type AdminCatalogReportsResponse,
  type MangaListItem
} from '@skald-scan/shared'
import { refDebounced } from '@vueuse/core'

definePageMeta({ layout: 'admin', auth: { user: { role: 'admin' } } })

useHead({ title: 'Inbox — Skald Scan Dashboard' })

const toast = useToast()
const tab = ref('proposals')
const proposalStatus = ref<'pending' | 'all'>('pending')
const reportStatus = ref<'pending' | 'all'>('pending')
const appReportStatus = ref<'pending' | 'all'>('pending')

const tabItems = computed<TabsItem[]>(() => [
  { label: 'Proposals', value: 'proposals', slot: 'proposals' },
  { label: 'Catalog', value: 'reports', slot: 'reports' },
  { label: 'App', value: 'app', slot: 'app' }
])

const proposalStatusItems = [
  { label: 'Pending', value: 'pending' },
  { label: 'All', value: 'all' }
]

const reportStatusItems = [
  { label: 'Pending', value: 'pending' },
  { label: 'All', value: 'all' }
]

const proposalQuery = computed(() => ({
  status: proposalStatus.value === 'all' ? undefined : proposalStatus.value
}))
const reportQuery = computed(() => ({
  status: reportStatus.value === 'all' ? undefined : reportStatus.value
}))
const appReportQuery = computed(() => ({
  status: appReportStatus.value === 'all' ? undefined : appReportStatus.value
}))

const {
  data: proposalsResponse,
  pending: proposalsPending,
  error: proposalsError,
  refresh: refreshProposals
} = await useFetch<AdminCatalogProposalsResponse>('/api/admin/proposals', {
  query: proposalQuery
})

const {
  data: reportsResponse,
  pending: reportsPending,
  error: reportsError,
  refresh: refreshReports
} = await useFetch<AdminCatalogReportsResponse>('/api/admin/reports', {
  query: reportQuery
})

const {
  data: appReportsResponse,
  pending: appReportsPending,
  error: appReportsError,
  refresh: refreshAppReports
} = await useFetch<AdminAppReportsResponse>('/api/admin/app-reports', {
  query: appReportQuery
})

const proposalRows = computed(() => proposalsResponse.value?.proposals ?? [])
const reportRows = computed(() => reportsResponse.value?.reports ?? [])
const appReportRows = computed(() => appReportsResponse.value?.reports ?? [])

type ReviewMode = 'decline' | 'link' | 'accept'
const reviewOpen = ref(false)
const reviewMode = ref<ReviewMode>('decline')
const reviewTarget = ref<AdminCatalogProposal | null>(null)
const reviewMangaId = ref('')
const reviewNote = ref('')
const reviewing = ref(false)

type MangaSearchItem = {
  label: string
  value: string
  status: string
  chapterCount: number
}

const mangaSearchTerm = ref('')
const mangaSearchTermDebounced = refDebounced(mangaSearchTerm, 250)
const mangaSearchItems = ref<MangaSearchItem[]>([])
const mangaSearchLoading = ref(false)

function toMangaSearchItem(row: MangaListItem): MangaSearchItem {
  return {
    label: row.title,
    value: row.id,
    status: row.status,
    chapterCount: row.chapterCount
  }
}

async function fetchMangaSearchItems(query: string) {
  const q = query.trim()
  if (!q) {
    mangaSearchItems.value = []
    mangaSearchLoading.value = false
    return
  }
  mangaSearchLoading.value = true
  try {
    const response = await $fetch<{ manga: MangaListItem[] }>('/api/manga', {
      query: { q, limit: 12 }
    })
    mangaSearchItems.value = response.manga.map(toMangaSearchItem)
  } catch {
    mangaSearchItems.value = []
  } finally {
    mangaSearchLoading.value = false
  }
}

watch(mangaSearchTermDebounced, (query) => {
  void fetchMangaSearchItems(query)
})

const canSubmitReview = computed(() => {
  if (reviewMode.value === 'decline') return true
  return Boolean(reviewMangaId.value)
})

const reviewTitle = computed(() => {
  switch (reviewMode.value) {
    case 'decline':
      return 'Decline proposal'
    case 'link':
      return 'Link as existing manga'
    case 'accept':
      return 'Mark imported'
    default: {
      const _exhaustive: never = reviewMode.value
      return _exhaustive
    }
  }
})

function proposalColor(status: CatalogProposalStatus) {
  switch (status) {
    case CatalogProposalStatus.Pending:
      return 'warning' as const
    case CatalogProposalStatus.Accepted:
      return 'success' as const
    case CatalogProposalStatus.Linked:
      return 'info' as const
    case CatalogProposalStatus.Declined:
      return 'neutral' as const
    default: {
      const _exhaustive: never = status
      return _exhaustive
    }
  }
}

function reportColor(status: CatalogReportStatus) {
  switch (status) {
    case CatalogReportStatus.Pending:
      return 'warning' as const
    case CatalogReportStatus.Resolved:
      return 'success' as const
    case CatalogReportStatus.Declined:
      return 'neutral' as const
    default: {
      const _exhaustive: never = status
      return _exhaustive
    }
  }
}

function reportKindLabel(kind: CatalogReportKind) {
  switch (kind) {
    case CatalogReportKind.UnreadableChapter:
      return 'Chapter not viewable'
    case CatalogReportKind.MissingChapters:
      return 'Missing chapters'
    case CatalogReportKind.BadMetadata:
      return 'Bad metadata'
    case CatalogReportKind.Other:
      return 'Other'
    default: {
      const _exhaustive: never = kind
      return _exhaustive
    }
  }
}

function appReportColor(status: AppReportStatus) {
  switch (status) {
    case AppReportStatus.Pending:
      return 'warning' as const
    case AppReportStatus.Resolved:
      return 'success' as const
    case AppReportStatus.Declined:
      return 'neutral' as const
    default: {
      const _exhaustive: never = status
      return _exhaustive
    }
  }
}

function appKindLabel(kind: AppReportKind) {
  switch (kind) {
    case AppReportKind.Layout:
      return 'Layout / responsive'
    case AppReportKind.BrokenControl:
      return 'Button or control'
    case AppReportKind.Performance:
      return 'Slow or janky'
    case AppReportKind.Other:
      return 'Something else'
    default: {
      const _exhaustive: never = kind
      return _exhaustive
    }
  }
}

function formatDate(ts: number): string {
  if (!ts) return '—'
  return new Date(ts).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  })
}

function truncateAgent(value: string): string {
  if (value.length <= 80) return value
  return `${value.slice(0, 77)}...`
}

function openReview(mode: ReviewMode, item: AdminCatalogProposal) {
  reviewMode.value = mode
  reviewTarget.value = item
  reviewMangaId.value = ''
  reviewNote.value = ''
  mangaSearchItems.value = []
  mangaSearchLoading.value = false
  mangaSearchTerm.value = mode === 'decline' ? '' : item.title
  reviewOpen.value = true
}

async function submitReview() {
  const item = reviewTarget.value
  if (!item || reviewing.value || !canSubmitReview.value) return
  reviewing.value = true
  try {
    if (reviewMode.value === 'decline') {
      await $fetch(`/api/admin/proposals/${item.id}/decline`, {
        method: 'POST',
        body: { note: reviewNote.value || undefined }
      })
    } else if (reviewMode.value === 'link') {
      await $fetch(`/api/admin/proposals/${item.id}/link`, {
        method: 'POST',
        body: { mangaId: reviewMangaId.value, note: reviewNote.value || undefined }
      })
    } else {
      await $fetch(`/api/admin/proposals/${item.id}/accept`, {
        method: 'POST',
        body: { mangaId: reviewMangaId.value, note: reviewNote.value || undefined }
      })
    }
    reviewOpen.value = false
    toast.add({ title: 'Updated', color: 'success' })
    await refreshProposals()
  } catch {
    toast.add({ title: 'Update failed', color: 'error' })
  } finally {
    reviewing.value = false
  }
}

async function resolveReport(id: string) {
  try {
    await $fetch(`/api/admin/reports/${id}/resolve`, { method: 'POST', body: {} })
    toast.add({ title: 'Marked resolved', color: 'success' })
    await refreshReports()
  } catch {
    toast.add({ title: 'Update failed', color: 'error' })
  }
}

async function declineReport(id: string) {
  try {
    await $fetch(`/api/admin/reports/${id}/decline`, { method: 'POST', body: {} })
    toast.add({ title: 'Declined', color: 'success' })
    await refreshReports()
  } catch {
    toast.add({ title: 'Update failed', color: 'error' })
  }
}

async function resolveAppReport(id: string) {
  try {
    await $fetch(`/api/admin/app-reports/${id}/resolve`, { method: 'POST', body: {} })
    toast.add({ title: 'Marked resolved', color: 'success' })
    await refreshAppReports()
  } catch {
    toast.add({ title: 'Update failed', color: 'error' })
  }
}

async function declineAppReport(id: string) {
  try {
    await $fetch(`/api/admin/app-reports/${id}/decline`, { method: 'POST', body: {} })
    toast.add({ title: 'Declined', color: 'success' })
    await refreshAppReports()
  } catch {
    toast.add({ title: 'Update failed', color: 'error' })
  }
}
</script>

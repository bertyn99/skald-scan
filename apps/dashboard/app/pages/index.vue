<template>
  <UPage>
    <UPageHeader
      title="Dashboard"
      description="Library overview and shortcuts for common admin tasks."
      :ui="{
        title: 'font-display tracking-wide',
        description: 'text-muted'
      }"
    >
      <template #headline>
        <span class="font-mono text-[10px] uppercase tracking-[0.22em] text-primary">
          Overview
        </span>
      </template>
    </UPageHeader>

    <UPageBody class="space-y-8">
      <div
        v-if="pending"
        class="border border-default bg-elevated/30 clip-cut-sm p-1"
      >
        <div class="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-default">
          <USkeleton
            v-for="i in 6"
            :key="i"
            class="h-16 rounded-sm"
          />
        </div>
      </div>

      <UAlert
        v-else-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-alert-circle"
        title="Could not load stats"
        description="The overview metrics are unavailable right now."
        :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => refresh() }]"
      />

      <div
        v-else-if="stats"
        class="corners border border-default bg-elevated/60 clip-cut-sm overflow-hidden"
      >
        <div class="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-default">
          <div
            v-for="item in statItems"
            :key="item.label"
            class="flex items-center gap-3 px-5 py-4"
          >
            <div class="flex size-9 shrink-0 items-center justify-center bg-primary/10 clip-cut-sm">
              <UIcon
                :name="item.icon"
                class="size-4 text-primary"
              />
            </div>
            <div class="min-w-0">
              <p class="font-mono text-lg font-semibold tabular-nums text-highlighted leading-none">
                {{ item.value }}
              </p>
              <p class="mt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-toned">
                {{ item.label }}
              </p>
            </div>
          </div>
        </div>
      </div>

      <section class="space-y-4">
        <div>
          <h2 class="font-display text-base font-semibold tracking-wide text-highlighted">
            Quick actions
          </h2>
          <p class="text-sm text-muted mt-0.5">
            Jump straight into the workflows you use most.
          </p>
        </div>
        <UPageGrid class="lg:grid-cols-3">
          <UPageCard
            v-for="action in quickActions"
            :key="action.to"
            variant="subtle"
            :title="action.title"
            :description="action.description"
            :icon="action.icon"
            :to="action.to"
            class="corners transition-all duration-200 hover:border-primary hover:shadow-[0_0_24px_rgba(217,119,6,0.12)]"
            :ui="{
              title: 'font-display tracking-wide',
              description: 'text-muted'
            }"
          />
        </UPageGrid>
      </section>

      <section class="space-y-4">
        <div>
          <h2 class="font-display text-base font-semibold tracking-wide text-highlighted">
            Library
          </h2>
          <p class="text-sm text-muted mt-0.5">
            Browse and edit titles already in your collection.
          </p>
        </div>
        <UPageCard
          variant="subtle"
          title="Browse library"
          description="Search, filter, and open manga to manage chapters."
          icon="i-lucide-library"
          to="/library"
          class="max-w-md corners transition-all duration-200 hover:border-primary hover:shadow-[0_0_24px_rgba(217,119,6,0.12)]"
          :ui="{
            title: 'font-display tracking-wide',
            description: 'text-muted'
          }"
        />
      </section>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
import { formatDecimalStorage } from '@skald-scan/shared'

definePageMeta({ layout: 'admin', auth: { user: { role: 'admin' } } })

useHead({ title: 'Dashboard — Skald Scan' })

const { data: stats, pending, error, refresh } = await useAuthAsyncData(
  'admin-stats',
  requestFetch => requestFetch<{
    totalManga: number
    totalChapters: number
    totalUsers: number
    activeUsers: number
    catalogStorageBytes: number
    r2Bucket: {
      payloadBytes: number
      metadataBytes: number
      objectCount: number
      updatedAt: string | null
    } | null
  }>('/api/admin/stats')
)

const quickActions = [
  {
    title: 'Upload manga',
    description: 'Add a title manually with cover art and chapter archives.',
    icon: 'i-lucide-upload',
    to: '/upload'
  },
  {
    title: 'Import from MangaDex',
    description: 'Pull metadata and chapters from MangaDex or other sources.',
    icon: 'i-lucide-download',
    to: '/import'
  },
  {
    title: 'Sources',
    description: 'Monitor source health, errors, and ban status across all providers.',
    icon: 'i-lucide-globe',
    to: '/sources'
  },
  {
    title: 'Manage users',
    description: 'Review accounts and adjust reader or admin roles.',
    icon: 'i-lucide-users',
    to: '/users'
  }
] as const

const statItems = computed(() => {
  if (!stats.value) return []
  const r2Bytes = stats.value.r2Bucket
    ? stats.value.r2Bucket.payloadBytes + stats.value.r2Bucket.metadataBytes
    : null
  return [
    { label: 'manga', value: stats.value.totalManga, icon: 'i-lucide-book-open' },
    { label: 'chapters', value: stats.value.totalChapters, icon: 'i-lucide-list' },
    { label: 'users', value: stats.value.totalUsers, icon: 'i-lucide-users' },
    { label: 'active 7d', value: stats.value.activeUsers, icon: 'i-lucide-activity' },
    {
      label: 'page storage',
      value: formatDecimalStorage(stats.value.catalogStorageBytes),
      icon: 'i-lucide-images'
    },
    {
      label: 'r2 bucket',
      value: r2Bytes == null ? '—' : formatDecimalStorage(r2Bytes),
      icon: 'i-lucide-hard-drive'
    }
  ]
})
</script>

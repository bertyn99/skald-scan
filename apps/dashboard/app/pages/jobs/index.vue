<template>
  <UPage>
    <UPageHeader
      title="Jobs"
      description="Monitor control and download queue workers, recent job history, and manga sync failures."
    />

    <UPageBody class="space-y-6">
      <div
        v-if="isInitialLoading"
        class="space-y-4"
      >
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
        :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => refreshJobs() }]"
      />

      <template v-else-if="summary">
        <AdminJobsQueueSummary
          :summary="summary"
          :summary-note="summaryNote"
        />

        <AdminJobsRecentTable
          :jobs="allJobs"
          :refreshing="isRefreshing"
          @refresh="refreshJobs"
          @job-cancelled="refreshJobs"
        />

        <AdminJobsSyncErrors :sync-errors="syncErrors" />
      </template>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
definePageMeta({ layout: 'admin', auth: { user: { role: 'admin' } } })

useHead({ title: 'Jobs — Skald Scan Dashboard' })

const {
  error,
  isInitialLoading,
  isRefreshing,
  refreshJobs,
  summary,
  summaryNote,
  allJobs,
  syncErrors
} = useAdminJobs()
</script>

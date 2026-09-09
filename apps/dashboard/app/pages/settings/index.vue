<template>
  <UPage>
    <UPageHeader
      title="Settings"
      description="Deployment and health configuration."
    />
    <UPageBody class="space-y-6">
      <UCard variant="subtle">
        <div class="space-y-3 text-sm">
          <div class="flex justify-between">
            <span class="text-muted">Sync interval</span>
            <span>30 minutes (env: SYNC_INTERVAL_MINUTES — read-only)</span>
          </div>
          <div class="flex justify-between">
            <span class="text-muted">Cron batch size</span>
            <span>5 manga per run</span>
          </div>
        </div>
      </UCard>

      <UCard variant="subtle">
        <template #header>
          <h2 class="font-semibold">
            Popularity maintenance
          </h2>
        </template>
        <div class="flex flex-wrap gap-2">
          <UButton
            label="Backfill taxonomy"
            variant="outline"
            :loading="backfillTaxonomyLoading"
            @click="runBackfillTaxonomy"
          />
          <UButton
            label="Backfill seeds"
            variant="outline"
            :loading="backfillSeedsLoading"
            @click="runBackfillSeeds"
          />
          <UButton
            label="Recompute all scores"
            variant="outline"
            color="warning"
            :loading="recomputeAllLoading"
            @click="runRecomputeAll"
          />
        </div>
        <p
          v-if="lastJobStatus"
          class="mt-3 text-xs text-muted font-mono"
        >
          Last job {{ lastJobStatus.jobId.slice(0, 8) }}… · {{ lastJobStatus.typeLabel }} · {{ lastJobStatus.status }}
        </p>
      </UCard>

      <UCard variant="subtle">
        <template #header>
          <h2 class="font-semibold">
            Health
          </h2>
        </template>
        <div v-if="healthPending">
          Loading...
        </div>
        <pre
          v-else
          class="text-xs overflow-auto"
        >{{ health }}</pre>
      </UCard>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
definePageMeta({ layout: 'admin', auth: { user: { role: 'admin' } } })

const { data: health, pending: healthPending } = await useFetch('/api/admin/health')
const toast = useToast()
const backfillTaxonomyLoading = ref(false)
const backfillSeedsLoading = ref(false)
const recomputeAllLoading = ref(false)
const lastJobStatus = ref<{
  jobId: string
  typeLabel: string
  status: string
} | null>(null)

async function pollJob(jobId: string) {
  try {
    const status = await $fetch(`/api/admin/popularity/status/${jobId}`)
    lastJobStatus.value = {
      jobId: status.jobId,
      typeLabel: status.typeLabel,
      status: status.status
    }
  } catch {
    // best-effort status chip
  }
}

async function runBackfillTaxonomy() {
  backfillTaxonomyLoading.value = true
  try {
    const result = await $fetch('/api/admin/popularity/backfill-taxonomy', { method: 'POST' })
    toast.add({ title: `Enqueued ${result.enqueued} titles`, color: 'success' })
    const firstJobId = result.jobIds?.[0]
    if (firstJobId) await pollJob(firstJobId)
  } finally {
    backfillTaxonomyLoading.value = false
  }
}

async function runBackfillSeeds() {
  backfillSeedsLoading.value = true
  try {
    const result = await $fetch('/api/admin/popularity/backfill-seeds', { method: 'POST' })
    toast.add({ title: `Enqueued ${result.enqueued} seeds`, color: 'success' })
    const firstJobId = result.jobIds?.[0]
    if (firstJobId) await pollJob(firstJobId)
  } finally {
    backfillSeedsLoading.value = false
  }
}

async function runRecomputeAll() {
  recomputeAllLoading.value = true
  try {
    const result = await $fetch('/api/admin/popularity/recompute', { method: 'POST', body: {} })
    toast.add({ title: 'Recompute started', color: 'success' })
    const firstJobId = !result.inline && 'jobIds' in result
      ? result.jobIds?.[0] ?? null
      : null
    if (firstJobId) await pollJob(firstJobId)
  } finally {
    recomputeAllLoading.value = false
  }
}
</script>

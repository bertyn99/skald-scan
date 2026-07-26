<template>
  <UPage>
    <UPageHeader title="Settings" description="Deployment and health configuration." />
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
          <h2 class="font-semibold">Popularity maintenance</h2>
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
      </UCard>

      <UCard variant="subtle">
        <template #header>
          <h2 class="font-semibold">Health</h2>
        </template>
        <div v-if="healthPending">Loading...</div>
        <pre v-else class="text-xs overflow-auto">{{ health }}</pre>
      </UCard>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: 'admin' })

const { data: health, pending: healthPending } = await useFetch('/api/admin/health')
const toast = useToast()
const backfillTaxonomyLoading = ref(false)
const backfillSeedsLoading = ref(false)
const recomputeAllLoading = ref(false)

async function runBackfillTaxonomy() {
  backfillTaxonomyLoading.value = true
  try {
    const result = await $fetch('/api/admin/popularity/backfill-taxonomy', { method: 'POST' })
    toast.add({ title: `Enqueued ${result.enqueued} titles`, color: 'success' })
  } finally {
    backfillTaxonomyLoading.value = false
  }
}

async function runBackfillSeeds() {
  backfillSeedsLoading.value = true
  try {
    const result = await $fetch('/api/admin/popularity/backfill-seeds', { method: 'POST' })
    toast.add({ title: `Enqueued ${result.enqueued} seeds`, color: 'success' })
  } finally {
    backfillSeedsLoading.value = false
  }
}

async function runRecomputeAll() {
  recomputeAllLoading.value = true
  try {
    await $fetch('/api/admin/popularity/recompute', { method: 'POST', body: {} })
    toast.add({ title: 'Recompute started', color: 'success' })
  } finally {
    recomputeAllLoading.value = false
  }
}
</script>

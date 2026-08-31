<template>
  <section class="space-y-4">
    <div>
      <h2 class="text-base font-semibold text-highlighted">
        Chapter Range Sync
      </h2>
      <p class="text-sm text-muted mt-0.5">
        Re-download chapters from a specific source. Useful when a source has better quality or missing pages.
      </p>
    </div>

    <UCard variant="subtle">
      <div class="space-y-4">
        <UFormField label="Source">
          <USelectMenu
            v-model="rangeSourceId"
            :items="sourceOptions"
            value-key="value"
            label-key="label"
            placeholder="Select a source"
            class="w-full"
          />
        </UFormField>

        <UFormField
          v-if="languageOptions.length > 0"
          label="Language"
        >
          <USelectMenu
            v-model="rangeLanguage"
            :items="languageOptions"
            value-key="value"
            label-key="label"
            placeholder="All enabled languages"
            class="w-full"
          />
        </UFormField>

        <div class="grid grid-cols-2 gap-3">
          <UFormField label="From chapter">
            <UInput
              v-model.number="rangeFromChapter"
              type="number"
              min="0"
              class="w-full"
            />
          </UFormField>
          <UFormField label="To chapter">
            <UInput
              v-model.number="rangeToChapter"
              type="number"
              min="0"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="flex justify-end">
          <UButton
            icon="i-lucide-refresh-cw"
            color="primary"
            label="Sync Range"
            :loading="rangeSyncing"
            :disabled="!rangeSourceId || rangeFromChapter > rangeToChapter"
            @click="syncRange"
          />
        </div>

        <UAlert
          v-if="rangeSyncResult"
          color="success"
          variant="subtle"
          icon="i-lucide-check-circle"
          title="Range sync started"
          :description="`${rangeSyncResult.queued} marked Pending; ${rangeSyncResult.admitted} admitted to the Download wave.`"
        />

        <UAlert
          v-if="rangeSyncError"
          color="error"
          variant="subtle"
          icon="i-lucide-alert-circle"
          title="Range sync failed"
          :description="rangeSyncError"
        />
      </div>
    </UCard>
  </section>
</template>

<script setup lang="ts">
const props = defineProps<{
  mangaId: string
  sourceOptions: { label: string, value: string }[]
  languageOptions?: { label: string, value: string }[]
}>()

const emit = defineEmits<{
  synced: []
}>()

const toast = useToast()
const mangaOps = useMangaOps()

const rangeSourceId = ref('')
const rangeLanguage = ref<string | undefined>(undefined)
const rangeFromChapter = ref(1)
const rangeToChapter = ref(10)
const rangeSyncing = ref(false)
const rangeSyncResult = ref<{ queued: number, admitted: number } | null>(null)
const rangeSyncError = ref<string | null>(null)

const languageOptions = computed(() => props.languageOptions ?? [])

watch(() => languageOptions.value, (opts) => {
  if (!rangeLanguage.value && opts[0]) {
    rangeLanguage.value = opts[0].value
  }
}, { immediate: true })

async function syncRange() {
  if (!rangeSourceId.value || rangeFromChapter.value > rangeToChapter.value) return
  rangeSyncing.value = true
  rangeSyncResult.value = null
  rangeSyncError.value = null
  try {
    const result = await mangaOps.syncRange(props.mangaId, {
      sourceId: rangeSourceId.value,
      fromChapter: rangeFromChapter.value,
      toChapter: rangeToChapter.value,
      ...(rangeLanguage.value ? { language: rangeLanguage.value } : {})
    })
    rangeSyncResult.value = result
    toast.add({
      title: 'Range sync started',
      description: `${result.queued} marked Pending; ${result.admitted} admitted to the Download wave.`,
      color: 'success',
      icon: 'i-lucide-check-circle'
    })
    setTimeout(() => emit('synced'), 2000)
  } catch (err) {
    rangeSyncError.value = err instanceof Error ? err.message : 'Range sync failed'
    toast.add({
      title: 'Range sync failed',
      description: rangeSyncError.value,
      color: 'error',
      icon: 'i-lucide-alert-circle'
    })
  } finally {
    rangeSyncing.value = false
  }
}
</script>

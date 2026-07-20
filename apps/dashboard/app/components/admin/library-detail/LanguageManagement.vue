<template>
  <UCard
    v-if="hasMangaDexId"
    variant="subtle"
  >
    <div class="space-y-3">
      <div>
        <h3 class="text-sm font-semibold">
          Mirrored languages
        </h3>
        <p class="text-xs text-muted mt-0.5">
          Languages synced from MangaDex for this title. Removing a language
          soft-deletes its chapters and translations on next sync.
        </p>
      </div>
      <USelectMenu
        v-model="selectedLanguages"
        :items="languageItems"
        multiple
        value-key="value"
        label-key="label"
        class="w-full"
      />
      <div class="flex items-center gap-2">
        <UButton
          size="xs"
          color="primary"
          :loading="savingLanguages"
          :disabled="!languagesDirty"
          @click="saveLanguages"
        >
          Save languages
        </UButton>
        <UButton
          size="xs"
          variant="outline"
          color="neutral"
          icon="i-lucide-refresh-cw"
          :disabled="!languagesDirty"
          @click="emit('resync')"
        >
          Re-sync after save
        </UButton>
      </div>
    </div>
  </UCard>

  <UModal
    v-model:open="showLanguageRemovalConfirm"
    title="Confirm language removal"
  >
    <template #body>
      <p class="text-sm text-toned">
        Removing languages will soft-delete their chapters and translations on
        the next sync. Page objects in R2 are reclaimed too. This cannot be
        undone without re-importing.
      </p>
    </template>
    <template #footer>
      <UButton
        variant="outline"
        color="neutral"
        @click="cancelLanguageRemoval"
      >
        Cancel
      </UButton>
      <UButton
        color="error"
        @click="confirmLanguageRemoval"
      >
        Remove and re-sync
      </UButton>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { Language } from '@skald-scan/shared'

const props = defineProps<{
  mangaId: string
  languages: string[] | null
  hasMangaDexId: boolean
}>()

const emit = defineEmits<{
  saved: []
  resync: []
}>()

const toast = useToast()

type LanguageItem = { label: string, value: string }
const selectedLanguages = ref<string[]>([])
const savedLanguages = ref<string[]>([])
const savingLanguages = ref(false)
const showLanguageRemovalConfirm = ref(false)
let pendingLanguageRemoval: (() => Promise<void>) | null = null

const languageItems: LanguageItem[] = (Object.values(Language) as string[]).map(code => ({
  label: code.toUpperCase(),
  value: code
}))

const languagesDirty = computed(() => {
  const a = [...selectedLanguages.value].sort()
  const b = [...savedLanguages.value].sort()
  return a.join(',') !== b.join(',')
})

watch(() => props.languages, (langs) => {
  if (langs) {
    selectedLanguages.value = [...langs]
    savedLanguages.value = [...langs]
  }
}, { immediate: true })

async function saveLanguages() {
  const removed = savedLanguages.value.filter(l => !selectedLanguages.value.includes(l))
  if (removed.length > 0) {
    pendingLanguageRemoval = doSaveLanguages
    showLanguageRemovalConfirm.value = true
    return
  }
  await doSaveLanguages()
}

async function doSaveLanguages() {
  savingLanguages.value = true
  showLanguageRemovalConfirm.value = false
  try {
    await $fetch(`/api/manga/${props.mangaId}/languages`, {
      method: 'PUT',
      body: { languages: selectedLanguages.value }
    })
    savedLanguages.value = [...selectedLanguages.value]
    toast.add({ title: 'Languages updated; sync queued', color: 'success' })
    emit('saved')
  } catch (err) {
    toast.add({ title: 'Failed to save languages', description: (err as Error).message, color: 'error' })
  } finally {
    savingLanguages.value = false
    pendingLanguageRemoval = null
  }
}

function cancelLanguageRemoval() {
  selectedLanguages.value = [...savedLanguages.value]
  showLanguageRemovalConfirm.value = false
  pendingLanguageRemoval = null
}

async function confirmLanguageRemoval() {
  if (pendingLanguageRemoval) await pendingLanguageRemoval()
}
</script>

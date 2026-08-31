<template>
  <UCard
    v-if="availableLanguages.length > 0"
    variant="subtle"
  >
    <div class="space-y-3">
      <div>
        <h3 class="text-sm font-semibold">
          Import languages
        </h3>
        <p class="text-xs text-muted mt-0.5">
          First import only synced one locale. Turn on another language to
          pull its chapters from the linked source.
        </p>
      </div>

      <div class="divide-y divide-default">
        <div
          v-for="lang in availableLanguages"
          :key="lang"
          class="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium text-highlighted">
              {{ languageLabel(lang) }}
            </p>
            <p class="text-xs text-muted uppercase">
              {{ lang }}
            </p>
          </div>
          <USwitch
            :model-value="isEnabled(lang)"
            :disabled="savingLanguages || (isEnabled(lang) && enabledLanguages.length === 1)"
            :aria-label="`Import ${languageLabel(lang)}`"
            @update:model-value="(enabled: boolean) => toggleLanguage(lang, enabled)"
          />
        </div>
      </div>
    </div>
  </UCard>

  <UModal
    v-model:open="showLanguageRemovalConfirm"
    title="Stop importing this language?"
  >
    <template #body>
      <p class="text-sm text-toned">
        {{ pendingRemovalLabel }} chapters will be marked unavailable on the
        next sync, and stored page files will be removed.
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
        :loading="savingLanguages"
        @click="confirmLanguageRemoval"
      >
        Remove and re-sync
      </UButton>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { languageLabel } from '~/utils/language-labels'

const props = defineProps<{
  mangaId: string
  languages: string[] | null
  availableLanguages: string[]
}>()

const emit = defineEmits<{
  saved: []
}>()

const toast = useToast()
const mangaOps = useMangaOps()

const enabledLanguages = ref<string[]>([])
const savingLanguages = ref(false)
const showLanguageRemovalConfirm = ref(false)
const pendingRemovalLang = ref<string | null>(null)

const pendingRemovalLabel = computed(() =>
  pendingRemovalLang.value ? languageLabel(pendingRemovalLang.value) : 'These'
)

watch(() => props.languages, (langs) => {
  enabledLanguages.value = langs && langs.length > 0 ? [...langs] : []
}, { immediate: true })

function isEnabled(lang: string): boolean {
  return enabledLanguages.value.includes(lang)
}

async function toggleLanguage(lang: string, enabled: boolean) {
  if (savingLanguages.value) return

  if (enabled) {
    if (isEnabled(lang)) return
    await persistLanguages([...enabledLanguages.value, lang], `${languageLabel(lang)} import queued`)
    return
  }

  if (!isEnabled(lang)) return
  if (enabledLanguages.value.length === 1) {
    toast.add({
      title: 'Keep at least one language',
      color: 'warning'
    })
    return
  }

  pendingRemovalLang.value = lang
  showLanguageRemovalConfirm.value = true
}

async function persistLanguages(next: string[], successTitle: string) {
  savingLanguages.value = true
  try {
    await mangaOps.updateLanguages(props.mangaId, next)
    enabledLanguages.value = [...next]
    toast.add({ title: successTitle, color: 'success' })
    emit('saved')
  } catch (err) {
    toast.add({
      title: 'Failed to update languages',
      description: err instanceof Error ? err.message : 'Update failed',
      color: 'error'
    })
  } finally {
    savingLanguages.value = false
    pendingRemovalLang.value = null
    showLanguageRemovalConfirm.value = false
  }
}

function cancelLanguageRemoval() {
  pendingRemovalLang.value = null
  showLanguageRemovalConfirm.value = false
}

async function confirmLanguageRemoval() {
  const lang = pendingRemovalLang.value
  if (!lang) return
  await persistLanguages(
    enabledLanguages.value.filter(code => code !== lang),
    `${languageLabel(lang)} will be removed on the next sync`
  )
}
</script>

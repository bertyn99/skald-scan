<template>
  <div class="space-y-3">
    <form
      class="flex flex-col sm:flex-row gap-3"
      @submit.prevent="emit('search')"
    >
      <UInput
        v-model="query"
        icon="i-lucide-search"
        placeholder="Search by title..."
        class="flex-1 sm:max-w-lg"
      />
      <UButton
        type="submit"
        color="primary"
        :loading="searching"
        :disabled="!query.trim()"
      >
        Search
      </UButton>
    </form>

    <div class="flex items-center gap-2 text-xs text-muted">
      <span>Import languages:</span>
      <USelectMenu
        v-model="importLanguages"
        :items="languageItems"
        multiple
        value-key="value"
        label-key="label"
        class="w-64"
      />
      <span class="text-toned">Defaults to EN/FR/ES/PT when empty.</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Language } from '@skald-scan/shared'

type LanguageItem = { label: string, value: string }

const LANGUAGE_LABELS: Record<string, string> = {
  'en': 'English',
  'fr': 'Français',
  'es': 'Español',
  'es-la': 'Español (LATAM)',
  'pt': 'Português',
  'pt-br': 'Português (BR)',
  'ja': '日本語',
  'ko': '한국어',
  'zh': '中文',
  'de': 'Deutsch',
  'it': 'Italiano',
  'ru': 'Русский'
}

const languageItems: LanguageItem[] = (Object.values(Language) as string[]).map(code => ({
  label: LANGUAGE_LABELS[code] ?? code.toUpperCase(),
  value: code
}))

const query = defineModel<string>('query', { required: true })
const importLanguages = defineModel<string[]>('importLanguages', { required: true })

defineProps<{
  searching: boolean
}>()

const emit = defineEmits<{
  search: []
}>()
</script>

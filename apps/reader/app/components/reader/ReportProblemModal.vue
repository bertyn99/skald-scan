<script setup lang="ts">
import {
  CatalogReportKind,
  type CatalogReportKind as ReportKind
} from '@skald-scan/shared'

const props = defineProps<{
  open: boolean
  mangaId: string
  mangaTitle?: string
  chapterId?: string
  chapterLabel?: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const { loggedIn } = useUserSession()
const route = useRoute()
const toast = useToast()
const inbox = useCatalogInbox()
const { openReport: openAppBug } = useAppBugReport()

const submitting = ref(false)
const kind = ref<ReportKind>(
  props.chapterId ? CatalogReportKind.UnreadableChapter : CatalogReportKind.MissingChapters
)
const note = ref('')
const canSubmit = computed(() => {
  if (kind.value !== CatalogReportKind.Other) return true
  return note.value.trim().length >= 8
})

const kindItems = computed(() => {
  const items = [
    { label: 'Chapter not viewable', value: CatalogReportKind.UnreadableChapter },
    { label: 'Missing chapters', value: CatalogReportKind.MissingChapters },
    { label: 'Bad or missing info', value: CatalogReportKind.BadMetadata },
    { label: 'Something else', value: CatalogReportKind.Other }
  ]
  if (!props.chapterId) {
    return items.filter(item => item.value !== CatalogReportKind.UnreadableChapter)
  }
  return items
})

const signInTo = computed(() =>
  `/auth/sign-in?redirect=${encodeURIComponent(route.fullPath)}`
)

watch(() => props.open, (open) => {
  if (!open) return
  kind.value = props.chapterId
    ? CatalogReportKind.UnreadableChapter
    : CatalogReportKind.MissingChapters
  note.value = ''
})

function switchToAppBug() {
  emit('update:open', false)
  openAppBug()
}

async function onSubmit() {
  if (submitting.value || !canSubmit.value) return
  submitting.value = true
  try {
    const result = await inbox.submitReport({
      mangaId: props.mangaId,
      chapterId: kind.value === CatalogReportKind.UnreadableChapter
        ? props.chapterId
        : undefined,
      kind: kind.value,
      note: note.value.trim() || undefined
    })
    toast.add({
      title: result.alreadyReported ? 'Already reported' : 'Report sent',
      description: result.alreadyReported
        ? 'You already have an open report for this.'
        : 'An admin will review it.',
      color: 'success'
    })
    emit('update:open', false)
  } catch {
    toast.add({
      title: 'Could not send report',
      description: 'Try again in a moment.',
      color: 'error'
    })
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <UModal
    :open="open"
    :ui="{ content: 'sm:max-w-md' }"
    @update:open="emit('update:open', $event)"
  >
    <template #content>
      <div class="p-4 sm:p-5 space-y-4">
        <div class="space-y-1">
          <h2 class="font-display font-semibold text-highlighted">
            Report a problem
          </h2>
          <p class="text-sm text-muted">
            {{ mangaTitle || 'This title' }}
            <span v-if="chapterLabel"> · {{ chapterLabel }}</span>
          </p>
        </div>

        <UEmpty
          v-if="!loggedIn"
          icon="i-lucide-flag"
          title="Sign in to report"
          description="Guests can still read. Reports need a Member account."
          :actions="[
            { label: 'Sign In', icon: 'i-lucide-log-in', to: signInTo }
          ]"
        />

        <template v-else>
          <UFormField label="What is wrong?">
            <USelect
              v-model="kind"
              :items="kindItems"
              value-key="value"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Details"
            :hint="kind === CatalogReportKind.Other ? 'Required' : 'Optional'"
          >
            <UTextarea
              v-model="note"
              placeholder="What should we look at?"
              :rows="3"
              autoresize
              class="w-full"
            />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              @click="emit('update:open', false)"
            >
              Cancel
            </UButton>
            <UButton
              color="primary"
              :loading="submitting"
              :disabled="!canSubmit"
              @click="onSubmit"
            >
              Send report
            </UButton>
          </div>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            class="font-mono uppercase tracking-wider"
            @click="switchToAppBug"
          >
            This is an app problem instead
          </UButton>
        </template>
      </div>
    </template>
  </UModal>
</template>

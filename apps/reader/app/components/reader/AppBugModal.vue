<script setup lang="ts">
import {
  AppReportKind,
  type AppReportKind as ReportKind
} from '@skald-scan/shared'

const { open, captureViewport, markSubmitted } = useAppBugReport()
const { loggedIn } = useUserSession()
const route = useRoute()
const toast = useToast()
const inbox = useCatalogInbox()

const submitting = ref(false)
const kind = ref<ReportKind>(AppReportKind.Layout)
const note = ref('')
const canSubmit = computed(() => note.value.trim().length >= 8)

const kindItems = [
  { label: 'Layout or mobile layout', value: AppReportKind.Layout },
  { label: 'Button or control does not work', value: AppReportKind.BrokenControl },
  { label: 'Slow or janky', value: AppReportKind.Performance },
  { label: 'Something else', value: AppReportKind.Other }
]

const signInTo = computed(() =>
  `/auth/sign-in?redirect=${encodeURIComponent(route.fullPath)}`
)

watch(open, (isOpen) => {
  if (!isOpen) return
  kind.value = AppReportKind.Layout
  note.value = ''
})

async function onSubmit() {
  if (submitting.value || !canSubmit.value) return
  submitting.value = true
  try {
    const result = await inbox.submitAppReport({
      kind: kind.value,
      note: note.value.trim(),
      pagePath: route.fullPath,
      userAgent: import.meta.client ? navigator.userAgent : undefined,
      viewport: captureViewport()
    })
    toast.add({
      title: result.alreadyReported ? 'Already reported' : 'Bug report sent',
      description: result.alreadyReported
        ? 'You already have an open report for this page and issue.'
        : 'An admin will look at the reader, not the catalog.',
      color: 'success'
    })
    open.value = false
    markSubmitted()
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
    @update:open="open = $event"
  >
    <template #content>
      <div class="p-4 sm:p-5 space-y-4">
        <div class="space-y-1">
          <h2 class="font-display font-semibold text-highlighted">
            Report a bug
          </h2>
          <p class="text-sm text-muted">
            For the reader app. Catalog problems stay on the title page.
          </p>
          <p class="font-mono text-[10px] uppercase tracking-wider text-muted truncate">
            {{ route.fullPath }}
          </p>
        </div>

        <UEmpty
          v-if="!loggedIn"
          icon="i-lucide-bug"
          title="Sign in to report a bug"
          description="Guests can still read. App reports need a Member account."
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
            hint="Required. What did you expect, and what happened?"
          >
            <UTextarea
              v-model="note"
              placeholder="Example: the chapter list wraps off-screen on a phone"
              :rows="3"
              autoresize
              class="w-full"
            />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              @click="open = false"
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
        </template>
      </div>
    </template>
  </UModal>
</template>

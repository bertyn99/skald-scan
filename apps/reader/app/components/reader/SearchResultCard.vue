<template>
  <UCard variant="subtle" :ui="{ body: 'p-4' }">
    <div class="flex gap-3">
      <div class="w-16 h-24 rounded-md overflow-hidden bg-muted shrink-0 ring ring-default">
        <img
          v-if="result.coverUrl"
          :src="result.coverUrl"
          :alt="result.title"
          class="w-full h-full object-cover"
          loading="lazy"
        >
        <div v-else class="w-full h-full flex items-center justify-center">
          <UIcon name="i-lucide-image" class="size-5 text-muted" />
        </div>
      </div>

      <div class="min-w-0 flex-1 space-y-2">
        <div>
          <h3 class="text-sm font-semibold leading-snug line-clamp-2">{{ result.title }}</h3>
          <p v-if="result.status" class="text-xs text-muted mt-0.5 capitalize">{{ result.status }}</p>
        </div>

        <p v-if="result.description" class="text-xs text-toned line-clamp-2">
          {{ result.description }}
        </p>

        <UBadge
          v-if="importState === 'done'"
          color="success"
          variant="subtle"
          size="xs"
          icon="i-lucide-check"
        >
          In Library
        </UBadge>
        <UButton
          v-else-if="importState === 'error'"
          size="xs"
          color="error"
          variant="outline"
          icon="i-lucide-refresh-cw"
          @click="handleImport"
        >
          Failed — Retry
        </UButton>
        <UButton
          v-else
          size="xs"
          color="primary"
          variant="outline"
          icon="i-lucide-download"
          :loading="importState === 'importing'"
          :disabled="importState !== 'idle'"
          @click="handleImport"
        >
          {{ importState === 'importing' ? 'Importing...' : 'Import to Library' }}
        </UButton>
      </div>
    </div>
  </UCard>
</template>

<script setup lang="ts">
import type { TriggerImportResponse } from '@skald-scan/shared'

interface MangaDexSearchItem {
  id: string
  title: string
  description: string | null
  coverUrl: string | null
  author: string | null
  status: string | null
  tags: string[]
}

type ImportState = 'idle' | 'importing' | 'done' | 'error'

const props = defineProps<{
  result: MangaDexSearchItem
}>()

const toast = useToast()
const token = useState<string | null>('auth-token')

const importState = ref<ImportState>('idle')

async function handleImport() {
  if (!token.value) {
    toast.add({
      title: 'Sign in required',
      description: 'You must be signed in as an admin to import manga.',
      color: 'warning',
      icon: 'i-lucide-lock'
    })
    return
  }

  importState.value = 'importing'

  try {
    const { jobId } = await $fetch<TriggerImportResponse>('/api/mangadex/import', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token.value}` },
      body: { mangaDexId: props.result.id }
    })

    await pollImportStatus(jobId)
  } catch (error) {
    importState.value = 'error'
    const message = error instanceof Error ? error.message : 'Import failed'
    toast.add({
      title: 'Import failed',
      description: message,
      color: 'error',
      icon: 'i-lucide-alert-circle'
    })
  }
}

async function pollImportStatus(jobId: string) {
  const maxAttempts = 120
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 2000))

    try {
      const status = await $fetch<{
        status: string
        mangaId?: string
        error?: string
      }>(`/api/proxy/mangadex/import/status/${jobId}`, {
        headers: { Authorization: `Bearer ${token.value!}` }
      })

      if (status.status === 'queued' || status.status === 'processing') {
        continue
      }

      if (status.status === 'completed') {
        importState.value = 'done'
        toast.add({
          title: 'Import complete',
          description: `${props.result.title} was added to the library.`,
          color: 'success',
          icon: 'i-lucide-check-circle'
        })
        return
      }

      importState.value = 'error'
      toast.add({
        title: 'Import failed',
        description: status.error ?? 'Import failed',
        color: 'error',
        icon: 'i-lucide-alert-circle'
      })
      return
    } catch {
      // Transient poll error — keep trying
    }
  }

  importState.value = 'done'
  toast.add({
    title: 'Import queued',
    description: 'Import is still running. Check the library shortly.',
    color: 'info',
    icon: 'i-lucide-clock'
  })
}
</script>

<template>
  <UCard
    variant="subtle"
    class="w-full"
  >
    <div class="space-y-4">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <UFormField label="Title">
          <UInput v-model="form.title" />
        </UFormField>
        <UFormField label="Status">
          <USelect
            v-model="form.status"
            :items="statusOptions"
          />
        </UFormField>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <UFormField label="Author">
          <UInput v-model="form.author" />
        </UFormField>
        <UFormField label="Artist">
          <UInput v-model="form.artist" />
        </UFormField>
      </div>
      <UFormField label="Description">
        <UTextarea
          v-model="form.description"
          :rows="3"
          autoresize
        />
      </UFormField>
      <UFormField label="Tags (comma separated)">
        <UInput v-model="form.tags" />
      </UFormField>
      <div class="flex justify-end gap-2 pt-1">
        <UButton
          variant="outline"
          color="neutral"
          @click="emit('cancel')"
        >
          Cancel
        </UButton>
        <UButton
          color="primary"
          :loading="saving"
          @click="handleSave"
        >
          Save changes
        </UButton>
      </div>
    </div>
  </UCard>
</template>

<script setup lang="ts">
import type { MangaFull } from '@skald-scan/shared'

const props = defineProps<{
  manga: MangaFull
  saving: boolean
}>()

const emit = defineEmits<{
  save: [data: {
    title: string
    author: string
    artist: string
    description: string
    tags: string
    status: string
  }]
  cancel: []
}>()

interface EditFormData {
  title: string
  author: string
  artist: string
  description: string
  tags: string
  status: string
}

const statusOptions = [
  { label: 'Ongoing', value: 'ongoing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Hiatus', value: 'hiatus' },
  { label: 'Cancelled', value: 'cancelled' }
]

function parseTags(tags: string | null): string[] {
  if (!tags) return []
  try {
    return JSON.parse(tags)
  } catch {
    return tags.split(',').map(t => t.trim()).filter(Boolean)
  }
}

const form = reactive<EditFormData>({
  title: '',
  author: '',
  artist: '',
  description: '',
  tags: '',
  status: 'ongoing'
})

watchEffect(() => {
  form.title = props.manga.title
  form.author = props.manga.author ?? ''
  form.artist = props.manga.artist ?? ''
  form.description = props.manga.description ?? ''
  form.status = props.manga.status
  form.tags = parseTags(props.manga.tags).join(', ')
})

function handleSave() {
  emit('save', { ...form })
}
</script>

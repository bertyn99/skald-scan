<template>
  <UModal
    v-model:open="open"
    title="Upload chapter ZIP"
  >
    <template #body>
      <div class="space-y-4">
        <UFormField
          label="Chapter number"
          required
        >
          <UInput
            v-model.number="chapterNumber"
            type="number"
            min="1"
            class="max-w-32"
          />
        </UFormField>
        <AdminUploadDropzone
          accept=".zip,.cbz"
          :max-size="100 * 1024 * 1024"
          :disabled="uploading"
          @upload="handleUpload"
        />
        <UAlert
          v-if="status"
          :color="status.success ? 'success' : 'info'"
          variant="subtle"
          :title="status.message"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
const open = defineModel<boolean>('open', { required: true })

defineProps<{
  uploading: boolean
  status: { success: boolean, message: string } | null
}>()

const emit = defineEmits<{
  upload: [file: File, chapterNumber: number]
}>()

const chapterNumber = ref(1)

function handleUpload(file: File) {
  emit('upload', file, chapterNumber.value)
}
</script>

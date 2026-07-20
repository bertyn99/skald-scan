<template>
  <div class="space-y-3 shrink-0">
    <div class="w-40 h-56 rounded-lg overflow-hidden bg-muted ring ring-default">
      <img
        v-if="coverUrl"
        :src="coverUrl"
        :alt="title"
        class="w-full h-full object-cover"
      >
      <div
        v-else
        class="w-full h-full flex items-center justify-center"
      >
        <UIcon
          name="i-lucide-image"
          class="size-8 text-muted"
        />
      </div>
    </div>
    <AdminUploadDropzone
      accept="image/*"
      :max-size="5 * 1024 * 1024"
      @upload="handleUpload"
    />
  </div>
</template>

<script setup lang="ts">
defineProps<{
  coverUrl: string | null
  title: string
}>()

const emit = defineEmits<{
  upload: [file: File]
}>()

function handleUpload(file: File) {
  emit('upload', file)
}
</script>

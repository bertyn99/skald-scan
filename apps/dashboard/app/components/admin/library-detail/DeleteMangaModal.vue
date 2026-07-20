<template>
  <UModal
    v-model:open="open"
    title="Delete manga"
  >
    <template #body>
      <p class="text-sm text-toned">
        Soft-delete <strong>{{ title }}</strong>? It will be removed from the library.
      </p>
    </template>
    <template #footer>
      <UButton
        variant="outline"
        color="neutral"
        @click="open = false"
      >
        Cancel
      </UButton>
      <UButton
        color="error"
        :loading="loading"
        @click="emit('confirm')"
      >
        Delete
      </UButton>
    </template>
  </UModal>
</template>

<script setup lang="ts">
const open = defineModel<boolean>('open', { required: true })

defineProps<{
  loading: boolean
  title: string
}>()

const emit = defineEmits<{
  confirm: []
}>()
</script>

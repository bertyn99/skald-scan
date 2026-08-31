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

    <p class="text-xs text-muted">
      First import syncs English chapters, or the source's only language
      (JapScan → FR, Olympus → ES). Add more languages later on the title page.
    </p>
  </div>
</template>

<script setup lang="ts">
const query = defineModel<string>('query', { required: true })

defineProps<{
  searching: boolean
}>()

const emit = defineEmits<{
  search: []
}>()
</script>

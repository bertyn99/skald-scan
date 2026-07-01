<template>
  <UBadge
    :color="color"
    variant="subtle"
    size="sm"
  >
    <UIcon
      v-if="icon"
      :name="icon"
      class="w-3 h-3 mr-1"
      :class="{ 'animate-spin': status === 'syncing' }"
    />
    {{ label }}
  </UBadge>
</template>

<script setup lang="ts">
const props = defineProps<{
  status: 'idle' | 'syncing' | 'error'
}>()

const color = computed(() => {
  switch (props.status) {
    case 'syncing': return 'primary'
    case 'error': return 'error'
    default: return 'neutral'
  }
})

const icon = computed(() => {
  switch (props.status) {
    case 'syncing': return 'i-lucide-loader-2'
    case 'error': return 'i-lucide-x-circle'
    default: return undefined
  }
})

const label = computed(() => {
  switch (props.status) {
    case 'syncing': return 'Syncing'
    case 'error': return 'Error'
    default: return 'Idle'
  }
})
</script>

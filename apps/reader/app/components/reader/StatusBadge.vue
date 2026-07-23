<template>
  <UBadge
    :color="config.color"
    :variant="variant"
    :size="size"
    :class="useChevron ? 'clip-chevron font-mono' : 'font-mono'"
    :aria-label="config.label"
  >
    {{ config.label }}
  </UBadge>
</template>

<script setup lang="ts">
type StatusValue = 'ongoing' | 'completed' | 'hiatus' | 'cancelled' | 'read' | 'reading' | 'downloaded' | 'new'
type BadgeColor = 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error' | 'neutral'

const props = withDefaults(defineProps<{
  status: StatusValue
  size?: 'xs' | 'sm' | 'md' | 'lg'
  variant?: 'subtle' | 'solid' | 'outline' | 'soft'
  chevron?: boolean
}>(), {
  size: 'xs',
  variant: 'subtle',
  chevron: false
})

const statusConfig: Record<StatusValue, { color: BadgeColor, label: string }> = {
  ongoing: { color: 'primary', label: 'Ongoing' },
  completed: { color: 'success', label: 'Completed' },
  hiatus: { color: 'warning', label: 'Hiatus' },
  cancelled: { color: 'error', label: 'Cancelled' },
  read: { color: 'success', label: 'Read' },
  reading: { color: 'info', label: 'Reading' },
  downloaded: { color: 'primary', label: 'DL' },
  new: { color: 'secondary', label: 'New' }
}

const useChevron = computed(() =>
  props.chevron || ['read', 'reading', 'downloaded', 'new'].includes(props.status)
)

const config = computed(() =>
  statusConfig[props.status] ?? { color: 'neutral' as BadgeColor, label: props.status }
)
</script>

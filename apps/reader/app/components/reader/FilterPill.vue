<template>
  <button
    type="button"
    :disabled="disabled"
    :aria-pressed="active"
    class="font-display uppercase tracking-wider text-xs px-4 min-h-11 shrink-0 clip-cut-sm transition-all duration-200 outline-none focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 active:scale-95 motion-reduce:active:scale-100"
    :class="[
      active
        ? 'bg-primary text-inverted font-semibold'
        : 'bg-muted text-muted font-medium border border-default hover:border-primary hover:text-primary',
      disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
    ]"
    @click="handleClick"
  >
    <UIcon
      v-if="icon"
      :name="icon"
      class="size-3 mr-1 inline-block"
    />
    <span>{{ label }}</span>
  </button>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  label: string
  active?: boolean
  icon?: string
  disabled?: boolean
}>(), {
  active: false,
  disabled: false
})

const emit = defineEmits<{
  click: [event: MouseEvent]
  toggle: [active: boolean]
}>()

function handleClick(event: MouseEvent) {
  if (props.disabled) return
  emit('click', event)
  emit('toggle', !props.active)
}
</script>

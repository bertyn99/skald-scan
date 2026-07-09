<template>
  <button
    type="button"
    :disabled="disabled"
    :aria-pressed="active"
    class="clip-cut-sm rounded-none px-3 py-1.5 text-xs font-medium transition-colors outline-none focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
    :class="[
      active
        ? 'bg-primary text-inverted'
        : 'bg-transparent ring-1 ring-inset ring-accented text-muted hover:bg-primary/10 hover:text-default',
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

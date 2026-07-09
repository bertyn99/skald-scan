<template>
  <UButton
    v-bind="$attrs"
    :class="[
      glow ? 'glow-sweep' : '',
      active ? 'ring-2 ring-primary/50' : ''
    ]"
  >
    <template
      v-for="(_, name) in $slots"
      #[name]="slotData"
    >
      <slot
        :name="name"
        v-bind="slotData"
      />
    </template>
  </UButton>
</template>

<script setup lang="ts">
defineProps<{
  glow?: boolean
  active?: boolean
}>()
</script>

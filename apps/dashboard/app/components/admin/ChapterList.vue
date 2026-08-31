<template>
  <UEmpty
    v-if="chapters.length === 0"
    icon="i-lucide-list"
    :title="emptyTitle"
    :description="emptyDescription"
    variant="subtle"
    size="sm"
  />

  <UCard
    v-else
    variant="subtle"
    :ui="{ body: 'p-0 sm:p-0' }"
  >
    <UTable
      v-model:row-selection="rowSelection"
      :data="sortedChapters"
      :columns="columns"
      :get-row-id="(row) => row.id"
    />
  </UCard>
</template>

<script setup lang="ts">
import type { ChapterSummary } from '@skald-scan/shared'
import { ChapterStatus, normalizeChapterTitle } from '@skald-scan/shared'
import type { TableColumn } from '@nuxt/ui'
import { h, resolveComponent } from 'vue'

const props = withDefaults(defineProps<{
  chapters: ChapterSummary[]
  emptyTitle?: string
  emptyDescription?: string
}>(), {
  emptyTitle: 'No chapters yet',
  emptyDescription: 'Chapters will appear here after import or upload.'
})

const emit = defineEmits<{
  preview: [chapterId: string]
}>()

const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')
const UCheckbox = resolveComponent('UCheckbox')

const rowSelection = defineModel<Record<string, boolean>>('rowSelection', {
  default: () => ({})
})

const sortedChapters = computed(() =>
  [...props.chapters]
    .map(chapter => ({
      ...chapter,
      title: normalizeChapterTitle(chapter.chapterNumber, chapter.title)
    }))
    .sort((a, b) => a.chapterNumber - b.chapterNumber)
)

function isPreviewable(chapter: ChapterSummary): boolean {
  return chapter.status === ChapterStatus.Available && chapter.pagesCount > 0
}

const columns: TableColumn<ChapterSummary>[] = [
  {
    id: 'select',
    header: ({ table }) => h(UCheckbox, {
      'modelValue': table.getIsAllPageRowsSelected()
        ? true
        : table.getIsSomePageRowsSelected()
          ? 'indeterminate'
          : false,
      'onUpdate:modelValue': (value: boolean | 'indeterminate') => {
        table.toggleAllPageRowsSelected(!!value)
      },
      'aria-label': 'Select all'
    }),
    cell: ({ row }) => h(UCheckbox, {
      'modelValue': row.getIsSelected(),
      'onUpdate:modelValue': (value: boolean | 'indeterminate') => {
        row.toggleSelected(!!value)
      },
      'aria-label': 'Select row'
    })
  },
  {
    accessorKey: 'chapterNumber',
    header: '#',
    cell: ({ row }) => h('span', { class: 'text-muted tabular-nums' }, row.original.chapterNumber)
  },
  {
    accessorKey: 'title',
    header: 'Title',
    cell: ({ row }) => h('span', {
      class: 'font-medium block max-w-[12rem] sm:max-w-[18rem] truncate',
      title: row.original.title
    }, row.original.title)
  },
  {
    accessorKey: 'language',
    header: 'Language',
    cell: ({ row }) => h('span', { class: 'text-muted uppercase text-xs' }, row.original.language)
  },
  {
    accessorKey: 'pagesCount',
    header: 'Pages',
    cell: ({ row }) => h('span', { class: 'text-muted tabular-nums' }, row.original.pagesCount)
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => h(UBadge, {
      color: chapterStatusColor(row.original.status),
      variant: 'subtle',
      size: 'xs'
    }, () => row.original.status)
  },
  {
    id: 'actions',
    header: '',
    cell: ({ row }) => {
      if (!isPreviewable(row.original)) {
        return h('span', { class: 'text-xs text-toned' }, '-')
      }
      return h(UButton, {
        icon: 'i-lucide-eye',
        label: 'Preview',
        color: 'primary',
        variant: 'ghost',
        size: 'xs',
        onClick: () => emit('preview', row.original.id)
      })
    }
  }
]

function chapterStatusColor(status: string): 'success' | 'primary' | 'error' | 'neutral' | 'warning' {
  switch (status) {
    case ChapterStatus.Available: return 'success'
    case ChapterStatus.Pending: return 'warning'
    case ChapterStatus.Processing: return 'primary'
    case ChapterStatus.Unavailable: return 'error'
    default: return 'neutral'
  }
}
</script>

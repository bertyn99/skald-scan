<template>
  <div class="space-y-4">
    <UBreadcrumb
      :items="breadcrumbItems"
      class="mb-2"
    />

    <div
      v-if="loading && allFolders.length === 0 && allFiles.length === 0"
      class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3"
    >
      <USkeleton
        v-for="i in 6"
        :key="i"
        class="aspect-[3/4] rounded-lg"
      />
    </div>

    <UAlert
      v-else-if="fetchError"
      color="error"
      variant="subtle"
      icon="i-lucide-alert-circle"
      title="Could not browse storage"
      :description="(fetchError as Error).message"
    />

    <UEmpty
      v-else-if="!loading && allFolders.length === 0 && allFiles.length === 0"
      icon="i-lucide-folder-open"
      title="This folder is empty"
      description="No sub-folders or files found at this path."
    />

    <template v-else>
      <div
        v-if="allFolders.length > 0"
        class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3"
      >
        <button
          v-for="folder in allFolders"
          :key="folder.path"
          class="flex flex-col items-center gap-2 p-4 rounded-lg border border-default hover:bg-elevated/50 transition-colors cursor-pointer"
          @click="navigateTo(folder.path)"
        >
          <UIcon
            name="i-lucide-folder"
            class="size-10 text-primary"
          />
          <span class="text-sm text-center truncate w-full">{{ folder.name }}</span>
        </button>
      </div>

      <div
        v-if="allFiles.length > 0"
        class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3"
      >
        <div
          v-for="file in allFiles"
          :key="file.key"
          class="flex flex-col gap-1"
        >
          <div class="aspect-[3/4] rounded-lg overflow-hidden bg-muted/30 flex items-center justify-center relative group">
            <img
              v-if="isImage(file)"
              :src="previewUrl(file.key)"
              :alt="file.name"
              class="w-full h-full object-cover"
              loading="lazy"
              @error="failedImages.add(file.key)"
            >
            <div
              v-else
              class="flex flex-col items-center gap-1 text-muted"
            >
              <UIcon
                name="i-lucide-file"
                class="size-8 opacity-50"
              />
            </div>
          </div>
          <span
            class="text-xs truncate"
            :title="file.name"
          >{{ file.name }}</span>
          <span class="text-xs text-muted">{{ formatSize(file.size) }}</span>
        </div>
      </div>

      <div
        v-if="truncated"
        class="flex justify-center pt-2"
      >
        <UButton
          label="Load more"
          icon="i-lucide-chevron-down"
          variant="outline"
          color="neutral"
          :loading="loadingMore"
          @click="loadMore"
        />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
type FolderEntry = {
  name: string
  path: string
}

type FileEntry = {
  key: string
  name: string
  size: number
  uploaded: string
  contentType: string | undefined
}

type BrowseResponse = {
  prefix: string
  folders: FolderEntry[]
  files: FileEntry[]
  truncated: boolean
  cursor: string | null
}

const props = defineProps<{
  rootPrefix: string
}>()

const currentPath = ref(props.rootPrefix)
const allFolders = ref<FolderEntry[]>([])
const allFiles = ref<FileEntry[]>([])
const cursor = ref<string | null>(null)
const truncated = ref(false)
const loading = ref(false)
const loadingMore = ref(false)
const fetchError = ref<unknown>(null)
const failedImages = reactive(new Set<string>())

const breadcrumbItems = computed(() => {
  const relativePath = currentPath.value.slice(props.rootPrefix.length).replace(/\/+$/, '')
  const segments = relativePath ? relativePath.split('/') : []

  const items: { label: string, icon?: string, onClick?: () => void }[] = [
    {
      label: 'root',
      icon: 'i-lucide-house',
      onClick: () => navigateTo(props.rootPrefix)
    }
  ]

  let accumulated = props.rootPrefix
  for (const segment of segments) {
    accumulated += segment + '/'
    const target = accumulated
    items.push({
      label: segment,
      onClick: () => navigateTo(target)
    })
  }

  return items
})

async function fetchPath(prefix: string, append: boolean) {
  if (append) {
    loadingMore.value = true
  } else {
    loading.value = true
  }
  fetchError.value = null

  try {
    const data = await $fetch<BrowseResponse>('/api/storage/browse', {
      query: {
        prefix,
        ...(append && cursor.value ? { cursor: cursor.value } : {})
      }
    })

    if (append) {
      allFolders.value.push(...data.folders)
      allFiles.value.push(...data.files)
    } else {
      allFolders.value = data.folders
      allFiles.value = data.files
      failedImages.clear()
    }
    cursor.value = data.cursor
    truncated.value = data.truncated
  } catch (err) {
    fetchError.value = err
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

watch(currentPath, (path) => {
  fetchPath(path, false)
}, { immediate: true })

function navigateTo(path: string) {
  if (path === currentPath.value) return
  currentPath.value = path
}

function loadMore() {
  fetchPath(currentPath.value, true)
}

const IMAGE_EXTENSIONS = ['.webp', '.jpg', '.jpeg', '.png', '.gif', '.avif']

function isImage(file: FileEntry): boolean {
  if (failedImages.has(file.key)) return false
  const lowerName = file.name.toLowerCase()
  return IMAGE_EXTENSIONS.some(ext => lowerName.endsWith(ext))
}

function previewUrl(key: string): string {
  return `/api/storage/preview?key=${encodeURIComponent(key)}&w=400`
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
</script>

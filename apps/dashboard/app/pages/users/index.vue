<template>
  <UPage>
    <UPageHeader
      title="Users"
      description="Manage who can read and who can administer the library."
    />

    <UPageBody class="space-y-6">
      <UCard variant="subtle">
        <form
          class="flex items-end gap-3"
          @submit.prevent="inviteUser"
        >
          <UFormField
            label="Email"
            class="grow"
          >
            <UInput
              v-model="inviteEmail"
              type="email"
              placeholder="newuser@example.com"
              class="w-full"
              :disabled="inviting"
            />
          </UFormField>
          <UButton
            type="submit"
            :loading="inviting"
            :disabled="!inviteEmail.trim()"
          >
            Invite
          </UButton>
        </form>
      </UCard>

      <div
        v-if="pending"
        class="space-y-2"
      >
        <USkeleton
          v-for="i in 5"
          :key="i"
          class="h-14 rounded-lg"
        />
      </div>

      <UAlert
        v-else-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-alert-circle"
        title="Could not load users"
        description="The user list failed to load."
        :actions="[{ label: 'Retry', color: 'error', variant: 'outline', onClick: () => refresh() }]"
      />

      <UEmpty
        v-else-if="userList.length === 0"
        icon="i-lucide-users"
        title="No users yet"
        description="Accounts will appear here after people sign in."
        variant="subtle"
      />

      <UCard
        v-else
        variant="subtle"
        :ui="{ body: 'p-0 sm:p-0' }"
      >
        <UTable
          :data="userList"
          :columns="columns"
          :loading="pending"
        />
      </UCard>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { h, resolveComponent } from 'vue'

definePageMeta({ layout: 'admin', auth: { user: { role: 'admin' } } })

useHead({ title: 'Users — Skald Scan Dashboard' })

interface UserRow {
  id: string
  email: string
  name: string | null
  role: string
  imageUrl: string | null
  createdAt: number | null
  disabled: boolean
}

const UAvatar = resolveComponent('UAvatar')
const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')
const UDropdownMenu = resolveComponent('UDropdownMenu')

const { data: response, pending, error, refresh } = await useFetch<{ users: UserRow[] }>('/api/admin/users')

const userList = computed(() => response.value?.users ?? [])

const columns: TableColumn<UserRow>[] = [
  {
    accessorKey: 'name',
    header: 'User',
    cell: ({ row }) => h('div', { class: 'flex items-center gap-2' }, [
      h(UAvatar, { src: row.original.imageUrl ?? undefined, alt: row.original.name ?? '', size: 'sm' }),
      h('span', { class: 'font-medium' }, row.original.name ?? 'Unnamed')
    ])
  },
  {
    accessorKey: 'email',
    header: 'Email',
    cell: ({ row }) => h('span', { class: 'text-muted' }, row.original.email)
  },
  {
    accessorKey: 'role',
    header: 'Role',
    cell: ({ row }) => h(UBadge, {
      color: row.original.role === 'admin' ? 'primary' : 'neutral',
      variant: 'subtle',
      size: 'xs'
    }, () => row.original.role)
  },
  {
    accessorKey: 'disabled',
    header: 'Status',
    cell: ({ row }) => h(UButton, {
      variant: 'ghost',
      size: 'xs',
      icon: row.original.disabled ? 'i-lucide-toggle-left' : 'i-lucide-toggle-right',
      color: row.original.disabled ? 'neutral' : 'success',
      onClick: () => toggleDisableUser(row.original)
    })
  },
  {
    accessorKey: 'createdAt',
    header: 'Joined',
    cell: ({ row }) => h('span', { class: 'text-muted tabular-nums' }, formatDate(row.original.createdAt))
  },
  {
    id: 'actions',
    header: '',
    cell: ({ row }) => h(UDropdownMenu, {
      items: roleItems(row.original),
      onSelect: (item: { value?: string }) => {
        if (item.value) changeRole(row.original.id, item.value)
      }
    }, () => h(UButton, { 'variant': 'ghost', 'size': 'xs', 'icon': 'i-lucide-more-horizontal', 'aria-label': 'Change role' }))
  }
]

function roleItems(user: UserRow) {
  return [
    { label: 'Admin', value: 'admin', disabled: user.role === 'admin' },
    { label: 'Reader', value: 'reader', disabled: user.role === 'reader' }
  ]
}

async function changeRole(userId: string, role: string) {
  try {
    await $fetch(`/api/admin/users/${userId}/role`, {
      method: 'PUT',
      body: { role }
    })
    await refresh()
  } catch (err) {
    console.error('Failed to change role:', err)
  }
}

const inviteEmail = ref('')
const inviting = ref(false)

async function inviteUser() {
  if (!inviteEmail.value.trim()) return
  inviting.value = true
  try {
    await $fetch('/api/admin/users/invite', {
      method: 'POST',
      body: { email: inviteEmail.value.trim() }
    })
    inviteEmail.value = ''
    useToast().add({ title: 'Invitation sent', description: 'The user will receive a sign-up link.', color: 'success' })
  } catch {
    useToast().add({ title: 'Invitation failed', description: 'Could not send invite. Check the email address.', color: 'error' })
  } finally {
    inviting.value = false
  }
}

async function toggleDisableUser(user: UserRow) {
  try {
    await $fetch(`/api/admin/users/${user.id}`, {
      method: 'PUT',
      body: { disabled: !user.disabled }
    })
    user.disabled = !user.disabled
  } catch {
    console.error('Failed to toggle user disabled status')
  }
}
function formatDate(ts: number | null): string {
  if (!ts) return '—'
  return new Date(ts).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}
</script>

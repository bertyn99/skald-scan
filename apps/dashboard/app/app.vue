<template>
  <UApp :toaster="{ position: 'bottom-right' }">
    <BetterAuthState>
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
      <template #placeholder>
        <div class="min-h-[100dvh] flex items-center justify-center bg-default">
          <div class="flex flex-col items-center gap-3">
            <USkeleton class="size-12 rounded-full" />
            <USkeleton class="h-3 w-32" />
          </div>
        </div>
      </template>
    </BetterAuthState>
  </UApp>
</template>

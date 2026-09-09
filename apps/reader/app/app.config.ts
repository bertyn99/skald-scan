export default defineAppConfig({
  ui: {
    colors: {
      primary: 'amber',
      neutral: 'zinc',
      secondary: 'violet',
      success: 'green',
      error: 'red',
      warning: 'orange',
      info: 'blue'
    },
    button: {
      slots: {
        base: [
          'rounded-none clip-cut-sm font-display font-medium',
          'transition-colors'
        ]
      },
      defaultVariants: {
        color: 'primary',
        variant: 'solid',
        size: 'md'
      }
    },
    card: {
      slots: {
        root: 'rounded-sm bg-elevated ring ring-default divide-y divide-default clip-cut-sm',
        header: 'p-4 sm:px-6',
        body: 'p-4 sm:p-6',
        footer: 'p-4 sm:px-6'
      }
    },
    badge: {
      slots: {
        base: 'rounded-sm font-mono uppercase tracking-wide'
      }
    },
    input: {
      slots: {
        base: 'rounded-none clip-cut-sm bg-muted'
      }
    },
    select: {
      slots: {
        base: 'rounded-none clip-cut-sm bg-muted'
      }
    },
    selectMenu: {
      slots: {
        base: 'rounded-none clip-cut-sm',
        content: 'rounded-sm clip-cut-sm'
      }
    },
    textarea: {
      slots: {
        base: 'rounded-none clip-cut-sm bg-muted'
      }
    },
    skeleton: {
      base: 'rounded-sm'
    },
    empty: {
      slots: {
        root: 'rounded-sm clip-cut-sm',
        actions: 'flex flex-col sm:flex-row flex-wrap justify-center gap-2 w-full max-w-xs sm:max-w-none'
      },
      defaultVariants: {
        variant: 'naked',
        size: 'lg'
      }
    },
    header: {
      slots: {
        root: 'bg-default/80 backdrop-blur-md border-b border-default h-(--ui-header-height) sticky top-0 z-50 pt-[env(safe-area-inset-top,0px)]',
        container: 'flex items-center justify-between gap-2 sm:gap-3 h-full ps-[max(1rem,var(--app-safe-left))] pe-[max(1rem,var(--app-safe-right))]'
      }
    },
    navigationMenu: {
      slots: {
        link: 'rounded-none font-display text-sm font-medium uppercase tracking-wider'
      }
    },
    dropdownMenu: {
      slots: {
        content: 'rounded-sm',
        item: 'rounded-none'
      }
    },
    alert: {
      slots: {
        root: 'rounded-sm'
      }
    },
    separator: {
      slots: {
        root: 'border-default'
      }
    }
  }
})

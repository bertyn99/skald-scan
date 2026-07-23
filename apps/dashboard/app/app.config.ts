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
        base: ['clip-cut-sm', 'rounded-none']
      }
    },
    card: {
      slots: {
        root: 'rounded-sm'
      }
    },
    badge: {
      slots: {
        base: 'rounded-sm'
      }
    },
    input: {
      slots: {
        base: 'rounded-sm'
      }
    },
    select: {
      slots: {
        base: 'rounded-sm'
      }
    },
    skeleton: {
      base: 'rounded-sm'
    },
    pageCard: {
      slots: {
        root: 'rounded-sm'
      }
    }
  }
})

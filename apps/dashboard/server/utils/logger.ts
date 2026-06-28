type LogLevel = 'debug' | 'info' | 'warn' | 'error'

interface Logger {
  debug: (message: string, context?: Record<string, unknown>) => void
  info: (message: string, context?: Record<string, unknown>) => void
  warn: (message: string, context?: Record<string, unknown>) => void
  error: (message: string, context?: Record<string, unknown>) => void
}

function createBaseLogger(component?: string): Logger {
  const log = (level: LogLevel, message: string, context?: Record<string, unknown>): void => {
    const entry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...context
    }

    if (component) {
      entry.component = component
    }

    switch (level) {
      case 'debug':
      case 'info': {
        console.log(JSON.stringify(entry))
        break
      }
      case 'warn': {
        console.warn(JSON.stringify(entry))
        break
      }
      case 'error': {
        console.error(JSON.stringify(entry))
        break
      }
    }
  }

  return {
    debug: (message: string, context?: Record<string, unknown>) => log('debug', message, context),
    info: (message: string, context?: Record<string, unknown>) => log('info', message, context),
    warn: (message: string, context?: Record<string, unknown>) => log('warn', message, context),
    error: (message: string, context?: Record<string, unknown>) => log('error', message, context)
  }
}

export const logger: Logger = createBaseLogger()

export function createLogger(component: string): Logger {
  return createBaseLogger(component)
}

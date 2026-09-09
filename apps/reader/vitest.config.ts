import path from 'node:path'
import { defineConfig } from 'vitest/config'
import { defineVitestProject } from '@nuxt/test-utils/config'

const appDir = path.resolve(import.meta.dirname, 'app')

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['server/**/*.ts'],
      exclude: ['server/__tests__/**']
    },
    projects: [
      {
        resolve: {
          alias: {
            '~': appDir
          }
        },
        test: {
          name: 'unit',
          globals: true,
          environment: 'node',
          include: ['app/__tests__/**/*.test.ts', 'server/__tests__/**/*.test.ts']
        }
      },
      await defineVitestProject({
        test: {
          name: 'nuxt',
          globals: true,
          include: ['tests/nuxt/**/*.nuxt.spec.ts'],
          environment: 'nuxt'
        }
      })
    ]
  }
})

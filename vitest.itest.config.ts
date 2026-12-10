import { defineConfig } from 'vitest/config'
import path from 'path'

// Integration tests — need a throwaway Postgres built from the schema and prisma/ci-seed.sql.
// CI provides one; locally run them with
//   DATABASE_URL=postgresql://…@localhost:5435/postgres pnpm test:integration:local
// which creates and drops its own database on that server. tests/itest.setup.ts refuses a
// non-local database and any database that holds real data.
// Kept out of the default unit run (vitest.config.ts includes only *.test.ts).
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.itest.ts'],
    setupFiles: ['tests/itest.setup.ts'],
    fileParallelism: false,
    testTimeout: 30000,
  },
})

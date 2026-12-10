#!/usr/bin/env node
// Runs the integration tests the way CI does, on a throwaway database:
//   DATABASE_URL=postgresql://…@localhost:5435/postgres pnpm test:integration:local
// The URL only says which local Postgres server to use. The tests never touch the database it
// names: a separate one (pictusweb_itest) is created, filled from the schema and
// prisma/ci-seed.sql, used and dropped again.
import { execFileSync } from 'node:child_process'

const ITEST_DB = 'pictusweb_itest'
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const source = process.env.DATABASE_URL
if (!source) {
  console.error('Pass the local Postgres server as DATABASE_URL.')
  process.exit(1)
}
const admin = new URL(source)
if (!LOCAL_HOSTS.has(admin.hostname)) {
  console.error(`Refusing to create a test database on a non-local server (${admin.hostname}).`)
  process.exit(1)
}
const target = new URL(source)
target.pathname = `/${ITEST_DB}`

const run = (args, url, input) =>
  execFileSync('pnpm', ['exec', ...args], {
    stdio: [input ? 'pipe' : 'inherit', 'inherit', 'inherit'],
    env: { ...process.env, DATABASE_URL: url.toString() },
    input,
  })
const sql = (statement) =>
  run(['prisma', 'db', 'execute', '--schema', 'prisma/schema.prisma', '--stdin'], admin, statement)

let failed = false
sql(`DROP DATABASE IF EXISTS ${ITEST_DB} WITH (FORCE);`)
sql(`CREATE DATABASE ${ITEST_DB};`)
try {
  run(['prisma', 'db', 'push', '--skip-generate', '--accept-data-loss'], target)
  run(
    ['prisma', 'db', 'execute', '--schema', 'prisma/schema.prisma', '--file', 'prisma/ci-seed.sql'],
    target,
  )
  run(['vitest', 'run', '--config', 'vitest.itest.config.ts', ...process.argv.slice(2)], target)
} catch {
  failed = true
} finally {
  sql(`DROP DATABASE IF EXISTS ${ITEST_DB} WITH (FORCE);`)
}
process.exit(failed ? 1 : 0)

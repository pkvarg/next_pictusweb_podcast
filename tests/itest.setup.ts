import { PrismaClient } from '@prisma/client'

// Integration tests create and delete real rows and run the dispatcher over every due
// delivery in the database. Prisma falls back to the DATABASE_URL in .env when none is
// passed, and that one points at production, so refuse to start unless the target is a
// throwaway local database seeded with prisma/ci-seed.sql (CI, or pnpm test:integration:local).
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const SEED_USER_EMAIL = 'ci-itest@example.com'

const url = process.env.DATABASE_URL
if (!url) {
  throw new Error(
    'Integration tests need an explicit throwaway DATABASE_URL. Locally run: DATABASE_URL=postgresql://…@localhost:5435/postgres pnpm test:integration:local',
  )
}
const { hostname } = new URL(url)
if (!LOCAL_HOSTS.has(hostname)) {
  throw new Error(`Integration tests refuse to run against a non-local database (${hostname}).`)
}

const probe = new PrismaClient()
try {
  const users = await probe.user.findMany({ select: { email: true }, take: 2 })
  if (users.length !== 1 || users[0].email !== SEED_USER_EMAIL) {
    throw new Error(
      'Integration tests refuse to run on a database that holds real data. Use pnpm test:integration:local, which creates a throwaway database.',
    )
  }
} finally {
  await probe.$disconnect()
}

import { config } from 'dotenv'
import { defineConfig, env } from 'prisma/config'

config({ path: ['.env.local', '.env'] })

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url: env('DATABASE_URL_UNPOOLED') },
  migrations: { seed: 'tsx prisma/seed.ts' },
})
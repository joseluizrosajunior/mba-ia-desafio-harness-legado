import { z } from 'zod'

const schema = z.object({
  DATABASE_URL: z.string().default('postgresql://balcao:balcao@localhost:5432/balcao'),
  JWT_SECRET: z.string().default('dev-secret'),
  AI_MODE: z.enum(['fake', 'openai']).default('fake'),
  OPENAI_API_KEY: z.string().optional(),
  UPLOAD_DIR: z.string().default('/tmp/balcao/uploads'),
  PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  TRIAGE_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
})

export const env = schema.parse(process.env)

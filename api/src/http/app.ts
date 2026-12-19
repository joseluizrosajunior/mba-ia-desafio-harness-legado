import express from 'express'
import cors from 'cors'
import { env } from '../config/env'
import { createHealthRoutes } from './routes/health'
import { createAuthRoutes } from './routes/auth'
import { createTicketRoutes } from './routes/tickets'
import { createAttachmentRoutes } from './routes/attachments'
import { createStatsRoutes } from './routes/stats'
import { errorHandler, notFoundHandler } from './errors'
import { AuthService } from '../services/auth-service'
import { TicketService } from '../services/ticket-service'
import { AttachmentService } from '../services/attachment-service'
import { SuggestionService } from '../services/suggestion-service'
import { SystemService } from '../services/system-service'

export type AppDeps = {
  auth: AuthService
  tickets: TicketService
  attachments: AttachmentService
  suggestions: SuggestionService
  system: SystemService
}

export function createApp(deps: AppDeps) {
  const app = express()
  const origins = [env.WEB_ORIGIN, env.WEB_ORIGIN.replace('127.0.0.1', 'localhost')]
  app.use(cors({ origin: origins }))
  app.use(express.json())
  app.use('/api/health', createHealthRoutes(deps.system))
  app.use('/api/auth', createAuthRoutes(deps.auth))
  app.use('/api/tickets', createTicketRoutes(deps.tickets, deps.attachments, deps.suggestions))
  app.use('/api/attachments', createAttachmentRoutes(deps.attachments))
  app.use('/api/stats', createStatsRoutes(deps.system))
  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}

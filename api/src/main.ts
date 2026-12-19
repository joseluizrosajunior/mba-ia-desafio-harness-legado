import { env } from './config/env'
import { createApp } from './http/app'
import { suggestReply } from './integrations/ai-client'
import { PrismaAttachmentRepository } from './repositories/attachment-repository'
import { PrismaReplyRepository } from './repositories/reply-repository'
import { PrismaStatsRepository } from './repositories/stats-repository'
import { PrismaTicketRepository } from './repositories/ticket-repository'
import { PrismaUserRepository } from './repositories/user-repository'
import { AttachmentService } from './services/attachment-service'
import { AuthService } from './services/auth-service'
import { SuggestionService } from './services/suggestion-service'
import { SystemService } from './services/system-service'
import { TicketService } from './services/ticket-service'

const users = new PrismaUserRepository()
const tickets = new TicketService(new PrismaTicketRepository(), new PrismaReplyRepository())
const attachments = new AttachmentService(new PrismaAttachmentRepository(), tickets)
const app = createApp({
  auth: new AuthService(users),
  tickets,
  attachments,
  suggestions: new SuggestionService(tickets, users, suggestReply),
  system: new SystemService(new PrismaStatsRepository()),
})

app.listen(env.PORT, () => {
  console.log(`API rodando em http://localhost:${env.PORT}`)
})

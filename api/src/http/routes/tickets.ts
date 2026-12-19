import { Router } from 'express'
import multer from 'multer'
import { asyncHandler } from '../errors'
import { requireAuth } from '../middlewares/auth'
import { ReplyRecord, Ticket } from '../../domain/ticket'
import { TicketService } from '../../services/ticket-service'
import { AttachmentService } from '../../services/attachment-service'
import { SuggestionService } from '../../services/suggestion-service'

function toTicketJson(t: Ticket) {
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    category: t.category,
    priority: t.priority,
    triageStatus: t.triageStatus,
    customerId: t.customerId,
    assigneeId: t.assigneeId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }
}

function toReplyJson(r: ReplyRecord) {
  return {
    id: r.id,
    ticketId: r.ticketId,
    authorId: r.authorId,
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    author: r.author,
  }
}

export function createTicketRoutes(
  ticketService: TicketService,
  attachmentService: AttachmentService,
  suggestionService: SuggestionService,
) {
  const router = Router()
  const upload = multer({ storage: multer.memoryStorage() })
  router.use(requireAuth)
  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const result = await ticketService.list(req.user, req.query as { status?: string; page?: string })
      res.json({ ...result, items: result.items.map(toTicketJson) })
    }),
  )
  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const ticket = await ticketService.create(req.user, req.body)
      res.status(201).json(toTicketJson(ticket))
    }),
  )
  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const ticket = await ticketService.getDetails(req.user, req.params.id)
      if (!ticket) {
        res.status(404).json({ error: 'not_found', message: 'Chamado não encontrado' })
        return
      }
      res.json({ ...toTicketJson(ticket), replies: ticket.replies.map(toReplyJson), attachments: ticket.attachments })
    }),
  )
  router.post(
    '/:id/assign',
    asyncHandler(async (req, res) => {
      res.json(toTicketJson(await ticketService.assign(req.user, req.params.id)))
    }),
  )
  router.post(
    '/:id/resolve',
    asyncHandler(async (req, res) => {
      res.json(toTicketJson(await ticketService.resolve(req.user, req.params.id)))
    }),
  )
  router.post(
    '/:id/replies',
    asyncHandler(async (req, res) => {
      const reply = await ticketService.addReply(req.user, req.params.id, req.body)
      res.status(201).json(toReplyJson(reply))
    }),
  )
  router.post(
    '/:id/attachments',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      const attachment = await attachmentService.upload(req.user, req.file, req.params.id)
      res.status(201).json(attachment)
    }),
  )
  router.post(
    '/:id/suggest-reply',
    asyncHandler(async (req, res) => {
      res.json(await suggestionService.suggestReply(req.user, req.params.id))
    }),
  )
  return router
}

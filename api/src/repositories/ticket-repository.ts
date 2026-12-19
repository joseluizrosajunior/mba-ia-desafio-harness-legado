import { prisma } from './prisma'
import { Ticket, TicketCategory, TicketDetails, TicketPriority, TicketStatus, TriageStatus } from '../domain/ticket'

export type TicketFilter = { customerId?: string; status?: TicketStatus }
export type TicketUpdate = Partial<Pick<Ticket, 'status' | 'assigneeId' | 'category' | 'priority' | 'triageStatus'>>

export interface TicketRepository {
  create(data: { title: string; description: string; customerId: string }): Promise<Ticket>
  findById(id: string): Promise<Ticket | null>
  findByIdWithDetails(id: string): Promise<TicketDetails | null>
  list(filter: TicketFilter, page: number, pageSize: number): Promise<{ items: Ticket[]; total: number }>
  update(id: string, data: TicketUpdate): Promise<Ticket>
}

type TicketRow = Omit<Ticket, 'status' | 'category' | 'priority' | 'triageStatus'> & {
  status: string; category: string | null; priority: string | null; triageStatus: string
}

function toTicket(row: TicketRow): Ticket {
  return {
    ...row,
    status: row.status as TicketStatus,
    category: row.category as TicketCategory | null,
    priority: row.priority as TicketPriority | null,
    triageStatus: row.triageStatus as TriageStatus,
  }
}

export class PrismaTicketRepository implements TicketRepository {
  async create(data: { title: string; description: string; customerId: string }) {
    return toTicket(await prisma.ticket.create({ data }))
  }
  async findById(id: string) {
    const row = await prisma.ticket.findUnique({ where: { id } })
    return row ? toTicket(row) : null
  }
  async findByIdWithDetails(id: string) {
    const row = await prisma.ticket.findUnique({
      where: { id },
      include: {
        replies: { orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, name: true, role: true } } } },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    })
    return row ? { ...toTicket(row), replies: row.replies, attachments: row.attachments } : null
  }
  async list(filter: TicketFilter, page: number, pageSize: number) {
    const where: { customerId?: string; status?: TicketStatus } = {}
    if (filter.customerId) where.customerId = filter.customerId
    if (filter.status) where.status = filter.status
    const [rows, total] = await Promise.all([
      prisma.ticket.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.ticket.count({ where }),
    ])
    return { items: rows.map(toTicket), total }
  }
  async update(id: string, data: TicketUpdate) {
    return toTicket(await prisma.ticket.update({ where: { id }, data }))
  }
}

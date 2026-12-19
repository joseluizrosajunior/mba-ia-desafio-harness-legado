import { prisma } from './prisma'
import { AttachmentRecord } from '../domain/ticket'

export type NewAttachment = {
  ticketId: string; uploaderId: string; originalName: string; storedName: string
  mimeType: string; sizeBytes: number
}

export interface AttachmentRepository {
  create(data: NewAttachment): Promise<AttachmentRecord>
  findById(id: string): Promise<AttachmentRecord | null>
}

export class PrismaAttachmentRepository implements AttachmentRepository {
  create(data: NewAttachment) {
    return prisma.attachment.create({ data })
  }
  findById(id: string) {
    return prisma.attachment.findUnique({ where: { id } })
  }
}

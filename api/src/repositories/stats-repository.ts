import { prisma } from './prisma'

export type GroupCount = { key: string | null; total: number }

export interface StatsRepository {
  ping(): Promise<void>
  countByStatus(): Promise<GroupCount[]>
  countByCategory(): Promise<GroupCount[]>
  countByPriority(): Promise<GroupCount[]>
}

export class PrismaStatsRepository implements StatsRepository {
  async ping() {
    await prisma.$queryRaw`SELECT 1`
  }

  async countByStatus() {
    const rows = await prisma.ticket.groupBy({ by: ['status'], _count: { _all: true } })
    return rows.map((row) => ({ key: row.status, total: row._count._all }))
  }

  async countByCategory() {
    const rows = await prisma.ticket.groupBy({ by: ['category'], _count: { _all: true } })
    return rows.map((row) => ({ key: row.category, total: row._count._all }))
  }

  async countByPriority() {
    const rows = await prisma.ticket.groupBy({ by: ['priority'], _count: { _all: true } })
    return rows.map((row) => ({ key: row.priority, total: row._count._all }))
  }
}

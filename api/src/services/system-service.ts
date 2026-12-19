import { StatsRepository } from '../repositories/stats-repository'

export class SystemService {
  constructor(private stats: StatsRepository) {}

  async health() {
    await this.stats.ping()
    return { status: 'ok', db: 'ok' }
  }

  async summary() {
    const [statusRows, categoryRows, priorityRows] = await Promise.all([
      this.stats.countByStatus(),
      this.stats.countByCategory(),
      this.stats.countByPriority(),
    ])
    const byStatus: Record<string, number> = { open: 0, in_progress: 0, resolved: 0 }
    statusRows.forEach((row) => {
      if (row.key) byStatus[row.key] = row.total
    })
    const byCategory: Record<string, number> = { billing: 0, technical: 0, account: 0, other: 0, untriaged: 0 }
    categoryRows.forEach((row) => {
      byCategory[row.key || 'untriaged'] = row.total
    })
    const byPriority: Record<string, number> = { low: 0, medium: 0, high: 0, urgent: 0, untriaged: 0 }
    priorityRows.forEach((row) => {
      byPriority[row.key || 'untriaged'] = row.total
    })
    return { byStatus, byCategory, byPriority }
  }
}

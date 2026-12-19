import { Router } from 'express'
import { requireAuth, requireRole } from '../middlewares/auth'
import { SystemService } from '../../services/system-service'

export function createStatsRoutes(system: SystemService) {
  const router = Router()
  router.get('/', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      res.json(await system.summary())
    } catch (err) {
      next(err)
    }
  })
  return router
}

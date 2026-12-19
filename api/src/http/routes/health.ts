import { Router } from 'express'
import { SystemService } from '../../services/system-service'

export function createHealthRoutes(system: SystemService) {
  const router = Router()
  router.get('/', async (_req, res) => {
    try {
      res.json(await system.health())
    } catch (err) {
      console.log('health: banco fora', err)
      res.status(503).json({ error: 'db_unavailable', message: 'Banco de dados não responde' })
    }
  })
  return router
}

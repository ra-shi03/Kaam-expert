import { Router } from 'express'
import { protect, restrictTo } from '../middleware/auth.js'
import { USER_ROLES } from '../constants/roles.js'
import * as c from '../controllers/adminCancellationController.js'

const router = Router()
router.use(protect, restrictTo(USER_ROLES.ADMIN))

router.get('/reasons', c.listReasons)
router.post('/reasons', c.createReason)
router.patch('/reasons/:id', c.updateReason)
router.delete('/reasons/:id', c.deleteReason)
router.get('/', c.listCancellations)

export default router

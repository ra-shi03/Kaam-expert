import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import { getUploadDir } from './config/uploadStorage.js'
import { corsOptions } from './config/cors.js'
import routes from './routes/index.js'
import { errorHandler } from './middleware/errorHandler.js'

const app = express()

app.use(helmet())
app.use(cors(corsOptions))
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'))
app.use(express.json({ limit: '12mb' }))

// Images saved on this server (Admin > Image Setting). Always on, so older files keep loading after a switch to
// Cloudinary. nginx can also serve the folder itself.
app.use(
  '/uploads',
  (_req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    next()
  },
  express.static(getUploadDir(), { maxAge: '30d', index: false, dotfiles: 'ignore' }),
)

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'labourchowck-api' })
})

app.use('/api/v1', routes)

app.use(errorHandler)

export default app

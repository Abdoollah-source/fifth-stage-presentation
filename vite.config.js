import { defineConfig } from 'vite'

function closeDevServerWhenUnused() {
  const clients = new Map()
  const idleDelayMs = 12000
  const staleAfterMs = 8500
  let server
  let hasHadClient = false
  let idleTimer = null
  let sweepTimer = null

  function clearIdleTimer() {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = null
  }

  function pruneStaleClients() {
    const now = Date.now()
    for (const [id, lastSeen] of clients) {
      if (now - lastSeen > staleAfterMs) clients.delete(id)
    }
  }

  function scheduleShutdown() {
    if (!hasHadClient || clients.size > 0 || idleTimer) return
    idleTimer = setTimeout(() => {
      idleTimer = null
      pruneStaleClients()
      if (clients.size === 0) server.close().catch(() => {})
    }, idleDelayMs)
    idleTimer.unref?.()
  }

  return {
    name: 'monolith-close-server-when-unused',
    apply: 'serve',
    configureServer(viteServer) {
      server = viteServer
      viteServer.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/__monolith/presence' || req.method !== 'POST') {
          next()
          return
        }

        let body = ''
        req.setEncoding('utf8')
        req.on('data', (chunk) => {
          if (body.length < 512) body += chunk
        })
        req.on('end', () => {
          try {
            const { id, action } = JSON.parse(body)
            if (typeof id === 'string' && id.length > 0 && id.length < 128) {
              if (action === 'close') clients.delete(id)
              else {
                hasHadClient = true
                clients.set(id, Date.now())
                clearIdleTimer()
              }
            }
          } catch {
            // Ignore malformed presence updates.
          }
          res.statusCode = 204
          res.end()
          scheduleShutdown()
        })
      })

      sweepTimer = setInterval(() => {
        pruneStaleClients()
        if (clients.size === 0) scheduleShutdown()
        else clearIdleTimer()
      }, 3000)
      sweepTimer.unref?.()
      viteServer.httpServer?.once('close', () => {
        clearIdleTimer()
        if (sweepTimer) clearInterval(sweepTimer)
      })
    },
    transformIndexHtml() {
      return {
        tags: [{
          tag: 'script',
          attrs: { type: 'module', src: '/src/server-lifecycle.js' },
          injectTo: 'head',
        }],
      }
    },
  }
}

export default defineConfig({
  // relative asset paths so the build works at any URL
  // (GitHub Pages subpath, workers.dev, local file preview)
  base: './',
  plugins: [closeDevServerWhenUnused()],
})

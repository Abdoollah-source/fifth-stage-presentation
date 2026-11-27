const endpoint = '/__monolith/presence'
const tabId = globalThis.crypto?.randomUUID?.()
  || `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
let heartbeatTimer = 0

function sendPresence(action = 'open') {
  const payload = JSON.stringify({ id: tabId, action })
  if (action === 'close' && navigator.sendBeacon) {
    navigator.sendBeacon(endpoint, new Blob([payload], { type: 'application/json' }))
    return
  }
  fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    cache: 'no-store',
    keepalive: action === 'close',
  }).catch(() => {})
}

sendPresence()
heartbeatTimer = window.setInterval(() => sendPresence(), 2500)
window.addEventListener('pagehide', () => {
  window.clearInterval(heartbeatTimer)
  sendPresence('close')
}, { once: true })

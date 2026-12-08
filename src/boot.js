const isEditor = new URLSearchParams(window.location.search).get('editor') === '1'

let errorBox = null
function showAppError(error, source = '', line = 0, column = 0) {
  const message = error instanceof Error ? error.message : String(error || 'Unknown startup error')
  const stack = error instanceof Error ? error.stack : ''
  const stackLocation = stack?.match(/((?:https?:\/\/|\/)[^\s)]+):(\d+):(\d+)/)
  const location = source
    ? `${source}${line ? `:${line}${column ? `:${column}` : ''}` : ''}`
    : stackLocation
      ? `${stackLocation[1]}:${stackLocation[2]}:${stackLocation[3]}`
      : 'Source location unavailable'

  if (!errorBox) {
    errorBox = document.createElement('pre')
    errorBox.setAttribute('role', 'alert')
    Object.assign(errorBox.style, {
      position: 'fixed',
      left: '12px',
      bottom: '12px',
      zIndex: '2147483647',
      boxSizing: 'border-box',
      width: 'min(680px, calc(100vw - 24px))',
      maxHeight: '35vh',
      overflow: 'auto',
      margin: '0',
      padding: '10px 12px',
      border: '1px solid #ff8a80',
      borderRadius: '5px',
      background: 'rgba(38, 12, 12, 0.96)',
      color: '#fff',
      font: '12px/1.45 ui-monospace, monospace',
      whiteSpace: 'pre-wrap',
      pointerEvents: 'auto',
    })
    document.body.appendChild(errorBox)
  }
  errorBox.textContent = `Presentation error\n${message}\n${location}`
}

window.__showAppError = showAppError
window.addEventListener('error', (event) => {
  showAppError(event.error || event.message, event.filename, event.lineno, event.colno)
})
window.addEventListener('unhandledrejection', (event) => showAppError(event.reason))
window.addEventListener('app-startup-error', (event) => showAppError(event.detail))

if (new URLSearchParams(window.location.search).get('test-error-box') === '1') {
  showAppError(new Error('Requested error-box test'))
}

window.__showAppNotice = (message, duration = 4000) => {
  const notice = document.createElement('div')
  notice.textContent = message
  Object.assign(notice.style, {
    position: 'fixed',
    left: '12px',
    bottom: '12px',
    zIndex: '2147483646',
    padding: '8px 11px',
    borderRadius: '4px',
    background: 'rgba(20, 20, 20, 0.88)',
    color: '#fff',
    font: '12px/1.4 system-ui, sans-serif',
    pointerEvents: 'none',
  })
  document.body.appendChild(notice)
  setTimeout(() => notice.remove(), duration)
  return notice
}

if (isEditor) {
  import('./editor.js').then(({ initSlideEditor }) => {
    initSlideEditor()
  }).catch(showAppError)
} else {
  import('./main.js').catch(showAppError)
}

let registration

export async function registerOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  try {
    registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    function notify() {
      if (registration.waiting && navigator.serviceWorker.controller) {
        window.dispatchEvent(new Event('lume-update'))
      }
    }
    function watch(worker) {
      worker?.addEventListener('statechange', notify)
    }
    registration.addEventListener('updatefound', () => watch(registration.installing))
    watch(registration.installing)
    notify()
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && navigator.onLine) registration.update().catch(() => {})
    })
  } catch (error) {
    console.warn('Não foi possível preparar o Lume offline.', error)
  }
}

export function updateAvailable() {
  return Boolean(registration?.waiting && navigator.serviceWorker.controller)
}

export function applyUpdate() {
  return new Promise((resolve, reject) => {
    const worker = registration?.waiting
    if (!worker) return resolve()
    const channel = new MessageChannel()
    function finish(error) {
      clearTimeout(timer)
      navigator.serviceWorker.removeEventListener('controllerchange', changed)
      channel.port1.close()
      if (error) reject(error)
      else resolve()
    }
    const changed = () => finish()
    const timer = setTimeout(() => finish(new Error('Tente atualizar novamente.')), 12000)
    navigator.serviceWorker.addEventListener('controllerchange', changed)
    channel.port1.onmessage = () => finish(new Error('Feche as outras janelas do Lume antes de atualizar.'))
    worker.postMessage('UPDATE_LUME', [channel.port2])
  })
}

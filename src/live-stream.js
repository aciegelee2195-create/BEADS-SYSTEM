// Own reconnection instead of EventSource's automatic retry loop.
export function subscribeLiveStream(url, handlers, env = {
  create: (path) => new EventSource(path),
  setTimer: (fn, delay) => window.setTimeout(fn, delay),
  clearTimer: (id) => window.clearTimeout(id),
}) {
  let source = null
  let retry = null
  let stopped = false
  let failures = 0
  const connect = () => {
    if (stopped) return
    retry = null
    const current = env.create(url)
    source = current
    current.onopen = () => {
      if (stopped || source !== current) return
      failures = 0
      handlers.onOpen()
    }
    current.onmessage = (event) => {
      if (!stopped && source === current) handlers.onMessage(event)
    }
    current.onerror = () => {
      if (stopped || source !== current) return
      current.close()
      source = null
      handlers.onError()
      const delay = Math.min(60000, 5000 * 2 ** Math.min(failures++, 4))
      retry = env.setTimer(connect, delay)
    }
  }
  connect()
  return () => {
    stopped = true
    if (retry !== null) env.clearTimer(retry)
    source?.close()
    source = null
  }
}

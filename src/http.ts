const CONNECTION_ERROR = "Could not connect to MiniLikha. Please check your connection and try again."

export async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  fetcher: typeof fetch = fetch,
  pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  const method = (options.method || "GET").toUpperCase()
  // A repeated login only issues a session; never replay purchases or other writes.
  const retryable = method === "GET" || (method === "POST" && new URL(url, "https://local.invalid").pathname === "/api/auth/login")
  const attempts = retryable ? 3 : 1
  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    options.signal?.addEventListener("abort", onAbort, { once: true })
    if (options.signal?.aborted) controller.abort()
    const timeout = retryable ? setTimeout(() => controller.abort(), 20000) : undefined
    let response: Response
    let data: Record<string, unknown> | null = null
    try {
      response = await fetcher(url, { ...options, signal: controller.signal })
      const body = await response.text()
      try { data = JSON.parse(body) } catch { /* Render may return HTML while restarting. */ }
    } catch {
      if (options.signal?.aborted) throw new Error("Request cancelled.")
      if (attempt === attempts - 1) throw new Error(CONNECTION_ERROR)
      await pause(1000 * (attempt + 1))
      continue
    } finally {
      if (timeout !== undefined) clearTimeout(timeout)
      options.signal?.removeEventListener("abort", onAbort)
    }
    if ([502, 503, 504].includes(response.status)) {
      if (attempt < attempts - 1) {
        await pause(1000 * (attempt + 1))
        continue
      }
      throw new Error("MiniLikha is temporarily unavailable. Please try again in a moment.")
    }
    if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : `Request failed (${response.status})`)
    if (!data || typeof data !== "object") throw new Error("The server returned an unexpected response. Please refresh and try again.")
    return data as T
  }
  throw new Error(CONNECTION_ERROR)
}

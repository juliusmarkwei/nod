export const TELEGRAM = 'https://api.telegram.org'

export function createTelegram(token, base = TELEGRAM) {
  return async function call(method, params = {}, signal = AbortSignal.timeout(20000)) {
    const form = params instanceof FormData
    const response = await fetch(`${base}/bot${token}/${method}`, {
      method: 'POST',
      signal,
      headers: form ? undefined : { 'content-type': 'application/json' },
      body: form ? params : JSON.stringify(params),
    })
    const data = await response.json()
    if (!data.ok) throw Object.assign(new Error(`${method}: ${data.description}`), { retryAfter: data.parameters?.retry_after })
    return data.result
  }
}

import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

export async function browserBundle() {
  const result = await build({ configFile: false, logLevel: 'silent', build: {
    write: false, sourcemap: false, minify: true,
    lib: { entry: fileURLToPath(new URL('./import-login-browser.mjs', import.meta.url)), formats: ['es'], fileName: 'client' },
  } })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap(item => item.output)
  if (outputs.length !== 1 || outputs[0].type !== 'chunk') throw new Error('Browser bundle unavailable')
  return outputs[0].code
}

export function openBrowser(url) {
  // URL is generated locally, never contains an Auth token, and is not shell input.
  const child = process.platform === 'win32'
    ? spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, stdio: 'ignore' })
    : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore' })
  child.on('error', () => {}) // The terminal also shows the local URL as a fallback.
  child.unref()
}

function equal(a, b) {
  if (typeof a !== 'string') return false
  const left = Buffer.from(a), right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export async function startLoginServer({ config, bundle, mode = 'preflight', timeoutMs = 10 * 60 * 1000 }) {
  if (!['preflight', 'apply'].includes(mode)) throw new Error('Invalid login purpose')
  const nonce = randomBytes(32).toString('hex')
  let received = false, resolveToken, rejectToken, origin, timer
  const token = new Promise((resolve, reject) => { resolveToken = resolve; rejectToken = reject })
  // Avoid unhandled rejection if cancellation happens just before the caller awaits.
  token.catch(() => {})
  const server = createServer(async (req, res) => {
    const end = (status, body = '') => { res.writeHead(status); res.end(body) }
    res.setHeader('Cache-Control', 'no-store, max-age=0')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' https://apis.google.com; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://nemrod40pl.firebaseapp.com; frame-src https://nemrod40pl.firebaseapp.com https://accounts.google.com; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
    if (req.headers.host !== new URL(origin).host || !['127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return end(403)
    if (req.method === 'GET' && req.url === `/login/${nonce}`) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      const settings = JSON.stringify({ config, nonce, mode }).replaceAll('<', '\\u003c')
      const purpose = mode === 'apply'
        ? 'Po zalogowaniu nastąpi ponowny preflight, a następnie zatwierdzony import 21 urządzeń i 106 zdjęć. Zaufany etap indeksu poprzedzi zapisy przez Firebase Auth.'
        : 'Po zalogowaniu terminal wykona tylko kontrolę preflight i zakończy pracę przed zapisaniem danych.'
      return end(200, `<!doctype html><html lang="pl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Nemrod40 — kontrola importu</title><style>body{font:18px system-ui;max-width:650px;margin:10vh auto;padding:24px;background:#f6f7f4;color:#203526}button{font:inherit;padding:14px 24px;cursor:pointer}p{line-height:1.6}</style><h1>Google · nemrod40pl</h1><p>${purpose}</p><button id="login">Zaloguj przez Google</button><p id="status" role="status">Hasło wpisujesz wyłącznie na stronie Google, jeśli Google o nie poprosi.</p><script id="settings" type="application/json">${settings}</script><script type="module" src="/client.mjs"></script></html>`)
    }
    if (req.method === 'GET' && req.url === '/client.mjs') {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
      return end(200, bundle)
    }
    if (req.method !== 'POST' || req.url !== '/token') return end(404)
    if (req.headers.origin !== origin || !equal(req.headers['x-login-nonce'], nonce) || req.headers['content-type'] !== 'application/json') return end(403)
    if (received) return end(409)
    const payload = { body: '' }
    try {
      for await (const chunk of req) {
        payload.body += chunk.toString('utf8')
        if (Buffer.byteLength(payload.body) > 16384) { end(413); req.destroy(); return }
      }
      const data = JSON.parse(payload.body)
      if (Object.keys(data).length !== 1 || typeof data.idToken !== 'string' || !data.idToken || data.idToken.length > 16000) return end(400)
      if (received) return end(409)
      received = true
      clearTimeout(timer)
      res.once('finish', () => { resolveToken(data.idToken); data.idToken = null })
      end(204)
    } catch { if (!res.headersSent) end(400) } finally { payload.body = '' }
  })
  server.requestTimeout = 15000
  server.headersTimeout = 10000
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  origin = `http://localhost:${server.address().port}`
  function cancel() { rejectToken(new Error('Google login cancelled or timed out')) }
  timer = setTimeout(cancel, timeoutMs)
  return {
    url: `${origin}/login/${nonce}`, origin, token,
    async close() {
      clearTimeout(timer)
      cancel()
      await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
    },
  }
}

export async function googleLogin(config, { notify = console.log, launch = openBrowser, bundle = browserBundle, mode = 'preflight' } = {}) {
  const server = await startLoginServer({ config, bundle: await bundle(), mode })
  const cancel = () => { void server.close() }
  process.once('SIGINT', cancel)
  process.once('SIGTERM', cancel)
  try {
    notify(`Otwórz lokalną stronę logowania Google: ${server.url}`)
    launch(server.url)
    return await server.token
  } finally {
    process.removeListener('SIGINT', cancel)
    process.removeListener('SIGTERM', cancel)
    await server.close()
  }
}

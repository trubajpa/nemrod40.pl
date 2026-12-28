import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { loginPreflight, verifyAdministrator, PROJECT } from './import-login.mjs'
import { startLoginServer, browserBundle } from './import-login-server.mjs'
import { transferGoogleToken } from './import-login-browser.mjs'
import { readOnlyJson } from './preflight-import-v3.mjs'

test('preflight preserves HTTP status without exposing response body or token', async () => {
  for (const status of [401, 403, 404, 429, 500]) {
    await assert.rejects(readOnlyJson('https://example.test', 'synthetic-secret', async (_url, options) => {
      assert.equal(options.method, 'GET')
      return { ok: false, status, json: async () => assert.fail('Must not read error body') }
    }), error => error.code === 'HTTP_ERROR' && error.httpStatus === status && !JSON.stringify(error).includes('synthetic-secret'))
  }
})

test('preflight sanitizes network and invalid JSON errors', async () => {
  await assert.rejects(readOnlyJson('https://example.test', 'synthetic-secret', async () => { throw Error('synthetic-secret') }), error => error.code === 'NETWORK_ERROR' && !error.message.includes('synthetic-secret'))
  await assert.rejects(readOnlyJson('https://example.test', 'synthetic-secret', async () => ({ ok: true, status: 200, json: async () => { throw Error('synthetic-secret') } })), error => error.code === 'INVALID_JSON' && !error.message.includes('synthetic-secret'))
})

// Synthetic unsigned test values only.
const fakeToken = (overrides = {}) => 'test.' + Buffer.from(JSON.stringify({
  aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, email: 'admin@example.test',
  sub: 'test-admin', exp: 4000000000, firebase: { sign_in_provider: 'google.com' }, ...overrides,
})).toString('base64url') + '.test'
const ok = value => ({ ok: true, json: async () => value })
const admin = { fields: { active: { booleanValue: true }, role: { stringValue: 'admin' } } }

test('Google token goes to admin verification and preflight only in memory', async () => {
  const idToken = fakeToken(), requests = []; let received
  const result = await loginPreflight({ authenticate: async () => idToken,
    fetchImpl: async (url, options) => { requests.push({ url, options }); return ok(admin) },
    preflight: async options => { received = options; return { status: 'PREFLIGHT PASSED - NO WRITES', errors: [], productionWrites: 0 } },
  })
  assert.deepEqual(received, { idToken }); assert.equal(requests.length, 1)
  assert.equal(requests[0].options.method, undefined)
  assert.equal(requests[0].options.headers.Authorization, `Bearer ${idToken}`)
  assert.match(requests[0].url, /authorizedUsers\/admin%40example.test$/)
  assert.equal(result.productionWrites, 0); assert.ok(!JSON.stringify(result).includes(idToken))
})

test('non-admin/inactive accounts cannot enter importer', async () => {
  for (const fields of [{ ...admin.fields, role: { stringValue: 'member' } }, { ...admin.fields, active: { booleanValue: false } }]) {
    let entered = false
    await assert.rejects(loginPreflight({ authenticate: async () => fakeToken(), fetchImpl: async () => ok({ fields }), preflight: async () => { entered = true } }), /administratorem/)
    assert.equal(entered, false)
  }
})

test('wrong project, expired or non-Google tokens are refused before requests', async () => {
  for (const overrides of [{ aud: 'other' }, { iss: 'https://invalid.test' }, { exp: 1 }, { firebase: { sign_in_provider: 'password' } }])
    await assert.rejects(verifyAdministrator(fakeToken(overrides), async () => assert.fail('No request allowed')))
})

test('network and HTTP errors never propagate response bodies or credentials', async () => {
  const secret = fakeToken()
  for (const fetchImpl of [async () => { throw Error(secret) }, async () => ({ ok: false, status: 403, json: async () => ({ error: secret }) })])
    await assert.rejects(verifyAdministrator(secret, fetchImpl), error => !error.message.includes(secret))
})

test('browser sends only ID token via POST and signs out of memory session', async () => {
  let signedOut = false, captured
  await transferGoogleToken({}, 'one-time-nonce', {
    popup: async (_auth, provider) => { assert.equal(provider.providerId, 'google.com'); return { user: { getIdToken: async () => fakeToken(), refreshToken: 'synthetic-refresh' } } },
    send: async (url, options) => { captured = { url, options }; return { ok: true } }, logout: async () => { signedOut = true },
  })
  assert.equal(captured.url, '/token'); assert.deepEqual(Object.keys(JSON.parse(captured.options.body)), ['idToken'])
  assert.equal(captured.options.method, 'POST'); assert.equal(captured.options.headers['X-Login-Nonce'], 'one-time-nonce')
  assert.ok(!captured.options.body.includes('synthetic-refresh')); assert.equal(signedOut, true)
})

test('browser clears session after transfer failure or cancelled popup', async () => {
  for (const cancelled of [false, true]) {
    let signedOut = false
    await assert.rejects(transferGoogleToken({}, 'nonce', {
      popup: async () => { if (cancelled) throw Error('cancelled'); return { user: { getIdToken: async () => fakeToken() } } },
      send: async () => ({ ok: false }), logout: async () => { signedOut = true },
    })); assert.equal(signedOut, true)
  }
})

async function localServer(t, options = {}) {
  const server = await startLoginServer({ config: { projectId: PROJECT }, bundle: '// test bundle', ...options })
  t.after(() => server.close())
  const nonce = new URL(server.url).pathname.split('/').at(-1)
  const post = (headers = {}, body = { idToken: fakeToken() }) => fetch(server.origin + '/token', {
    method: 'POST', headers: { Origin: server.origin, 'Content-Type': 'application/json', 'X-Login-Nonce': nonce, ...headers }, body: JSON.stringify(body),
  })
  return { server, post }
}

test('receiver validates origin, Host, nonce and one-time use; no token in replies', async t => {
  const { server, post } = await localServer(t)
  assert.equal((await post({ Origin: 'https://attacker.example' })).status, 403)
  const wrongHostStatus = await new Promise((resolve, reject) => {
    const req = request(server.origin + '/token', { method: 'POST', headers: { Host: 'attacker.example' } }, res => { res.resume(); resolve(res.statusCode) })
    req.on('error', reject); req.end()
  })
  assert.equal(wrongHostStatus, 403)
  assert.equal((await post({ 'X-Login-Nonce': 'wrong' })).status, 403)
  assert.equal((await post({ 'Content-Type': 'text/plain' })).status, 403)
  assert.equal((await post({}, { idToken: fakeToken(), refreshToken: 'unexpected' })).status, 400)
  const response = await post(); assert.equal(response.status, 204); assert.equal(await response.text(), '')
  assert.match(response.headers.get('cache-control'), /no-store/)
  assert.equal(await server.token, fakeToken()); assert.equal((await post()).status, 409)
})

test('page uses no-store, no-referrer, CSP and no token URLs', async t => {
  const { server } = await localServer(t)
  const response = await fetch(server.url), html = await response.text()
  assert.equal(response.status, 200); assert.match(response.headers.get('cache-control'), /no-store/)
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.ok(!html.includes(fakeToken())); assert.equal((await fetch(server.origin + '/')).status, 404)
  assert.equal((await fetch(server.origin + '/token?idToken=synthetic')).status, 404)
})

test('timeout stops login and server can be closed without token', async t => {
  const { server } = await localServer(t, { timeoutMs: 20 }); await assert.rejects(server.token, /timed out/)
})

test('Firebase browser bundle builds in memory using installed dependencies', async () => {
  const code = await browserBundle(); assert.ok(code.length > 1000); assert.ok(!code.includes('sourceMappingURL='))
})

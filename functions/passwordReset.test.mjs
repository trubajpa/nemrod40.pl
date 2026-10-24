import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createUserService } from './userService.mjs'
import { passwordResetState, sendNativePasswordReset, PASSWORD_RESET_CONTINUE_URL } from './passwordReset.mjs'

const requestId = '00000000-0000-4000-8000-000000000001'
const request = (data = {}, uid = 'admin') => ({ auth: uid ? { uid, token: { email: `${uid}@example.test` } } : undefined, data: { uid: 'member', email: 'member@example.test', requestId, confirmed: true, ...data } })
function fixture() {
  const users = new Map(['admin', 'member', 'google', 'new'].map(uid => [uid, { uid, email: `${uid}@example.test`, disabled: false, providerData: uid === 'new' ? [] : [{ providerId: uid === 'google' ? 'google.com' : 'password' }] }]))
  const rows = new Map([...users.keys()].map(uid => [`authorizedUsers/${uid}@example.test`, { active: true, role: uid === 'admin' ? 'admin' : 'member', displayName: uid }]))
  const sent = []
  let queue = Promise.resolve(), time = 10_000, failure
  const snapshot = path => ({ data: () => rows.has(path) ? { ...rows.get(path) } : undefined })
  const db = {
    doc: path => ({ path, get: async () => snapshot(path), update: async data => rows.set(path, { ...rows.get(path), ...data }) }),
    runTransaction(fn) {
      const result = queue.then(async () => {
        const writes = []
        const value = await fn({ get: async ref => snapshot(ref.path), set: (ref, data) => writes.push([ref.path, data]) })
        for (const [path, data] of writes) rows.set(path, data)
        return value
      })
      queue = result.catch(() => {})
      return result
    },
  }
  const auth = { getUser: async uid => { const user = users.get(uid); if (!user) throw Error('Missing'); return structuredClone(user) } }
  const service = createUserService(auth, db, { now: () => time, sendReset: async email => { if (failure) throw failure; sent.push(email) } })
  return { service, auth, rows, users, sent, advance: () => { time += 120_001 }, failDelivery: () => { failure = Error('https://example.test/?oobCode=do-not-expose') } }
}

test('only a current, enabled administrator can send; a forged or stale identity cannot', async () => {
  const f = fixture()
  await assert.rejects(f.service.sendPasswordReset(request({}, null)), { code: 'unauthenticated' })
  await assert.rejects(f.service.sendPasswordReset(request({}, 'member')), { code: 'permission-denied' })
  f.users.get('admin').disabled = true
  await assert.rejects(f.service.sendPasswordReset(request()), { code: 'permission-denied' })
  f.users.get('admin').disabled = false
  f.users.get('admin').email = 'changed@example.test'
  await assert.rejects(f.service.sendPasswordReset(request()), { code: 'permission-denied' })
  f.users.get('admin').email = 'admin@example.test'
  f.rows.get('authorizedUsers/admin@example.test').active = false
  await assert.rejects(f.service.sendPasswordReset(request()), { code: 'permission-denied' })
  assert.deepEqual(f.sent, [])
})
test('requires explicit confirmation and the email of the existing UID; never changes account or role', async () => {
  const f = fixture(), usersBefore = structuredClone([...f.users]), profilesBefore = structuredClone([...f.rows])
  await assert.rejects(f.service.sendPasswordReset(request({ confirmed: false })), { code: 'invalid-argument' })
  await assert.rejects(f.service.sendPasswordReset(request({ email: 'another@example.test' })), { code: 'failed-precondition' })
  await assert.rejects(f.service.sendPasswordReset(request({ uid: 'missing' })), { code: 'not-found' })
  assert.equal((await f.service.sendPasswordReset(request())).ok, true)
  assert.deepEqual(f.sent, ['member@example.test'])
  assert.deepEqual([...f.users], usersBefore)
  for (const [path, profile] of profilesBefore) assert.deepEqual(f.rows.get(path), profile)
})
test('providerless first-password accounts work; Google-only accounts are blocked without linking providers', async () => {
  const f = fixture()
  await assert.rejects(f.service.sendPasswordReset(request({ uid: 'google', email: 'google@example.test' })), { code: 'failed-precondition' })
  assert.equal(f.users.get('google').providerData[0].providerId, 'google.com')
  await f.service.sendPasswordReset(request({ uid: 'new', email: 'new@example.test' }))
  assert.deepEqual(f.sent, ['new@example.test'])
  assert.deepEqual(f.users.get('new').providerData, [])
  assert.equal(passwordResetState({ email: 'linked@example.test', providerData: [{ providerId: 'google.com' }, { providerId: 'password' }] }, { active: true, role: 'member' }), 'available')
  assert.equal(passwordResetState({ email: 'other@example.test', providerData: [{ providerId: 'oidc.other' }] }, { active: true, role: 'member' }), 'other-provider')
})
test('inactive, disabled and email-less targets cannot receive an administrator reset', async () => {
  const f = fixture()
  f.rows.get('authorizedUsers/member@example.test').active = false
  await assert.rejects(f.service.sendPasswordReset(request()), { code: 'failed-precondition' })
  f.rows.get('authorizedUsers/member@example.test').active = true
  f.users.get('member').disabled = true
  await assert.rejects(f.service.sendPasswordReset(request()), { code: 'failed-precondition' })
  f.users.get('member').disabled = false
  delete f.users.get('member').email
  await assert.rejects(f.service.sendPasswordReset(request()), { code: 'failed-precondition' })
  assert.deepEqual(f.sent, [])
})
test('replays are idempotent and concurrent or repeated clicks send only once', async () => {
  const f = fixture()
  const results = await Promise.allSettled([f.service.sendPasswordReset(request()), f.service.sendPasswordReset(request({ requestId: requestId.replace(/1$/, '2') }))])
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(results.find(r => r.status === 'rejected').reason.code, 'resource-exhausted')
  assert.deepEqual(await f.service.sendPasswordReset(request()), { ok: true, alreadySent: true })
  assert.equal(f.sent.length, 1)
  f.advance()
  await f.service.sendPasswordReset(request({ requestId: requestId.replace(/1$/, '3') }))
  assert.equal(f.sent.length, 2)
})
test('delivery errors expose no provider payload and keep the retry cooldown', async () => {
  const f = fixture(); f.failDelivery()
  await assert.rejects(f.service.sendPasswordReset(request()), error => error.code === 'unavailable' && !/oobCode|https|do-not-expose/.test(error.message))
  assert.equal(f.rows.get('passwordResetDispatches/member').status, 'failed')
  await assert.rejects(f.service.sendPasswordReset(request()), { code: 'resource-exhausted' })
  assert(!JSON.stringify([...f.rows]).includes('do-not-expose'))
})
test('a role or recipient-email change during reservation blocks the final delivery', async () => {
  const revoked = fixture(), readAdmin = revoked.auth.getUser
  let adminReads = 0
  revoked.auth.getUser = async uid => {
    if (uid === 'admin' && ++adminReads === 2) revoked.rows.get('authorizedUsers/admin@example.test').active = false
    return readAdmin(uid)
  }
  await assert.rejects(revoked.service.sendPasswordReset(request()), { code: 'permission-denied' })
  assert.deepEqual(revoked.sent, [])
  const changed = fixture(), readMember = changed.auth.getUser
  let memberReads = 0
  changed.auth.getUser = async uid => {
    if (uid === 'member' && ++memberReads === 2) changed.users.get('member').email = 'new-address@example.test'
    return readMember(uid)
  }
  await assert.rejects(changed.service.sendPasswordReset(request()), { code: 'failed-precondition' })
  assert.deepEqual(changed.sent, [])
})
test('native delivery fixes the Polish locale and return URL and never requests or reads a reset link', async () => {
  const oldEmulator = process.env.FIREBASE_AUTH_EMULATOR_HOST
  delete process.env.FIREBASE_AUTH_EMULATOR_HOST
  try {
    await sendNativePasswordReset('member@example.test', 'nemrod40pl', async (url, options) => {
      assert(url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key='))
      assert.equal(options.headers['X-Firebase-Locale'], 'pl')
      assert.deepEqual(JSON.parse(options.body), { requestType: 'PASSWORD_RESET', email: 'member@example.test', continueUrl: PASSWORD_RESET_CONTINUE_URL, canHandleCodeInApp: false })
      return { ok: true, body: { cancel: async () => {} }, json: () => { throw Error('Must not read response') } }
    })
    await assert.rejects(sendNativePasswordReset('member@example.test', 'demo-other', () => { throw Error('Must not call network') }), { code: 'failed-precondition' })
    await assert.rejects(sendNativePasswordReset('member@example.test', 'nemrod40pl', async () => { throw Error('private provider payload') }), { code: 'unavailable' })
  } finally { if (oldEmulator) process.env.FIREBASE_AUTH_EMULATOR_HOST = oldEmulator }
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createUserService } from './userService.mjs'

function fixture({ accountEmail = 'Admin@Example.test', active = true } = {}) {
  const reads = []
  const auth = {
    getUser: async () => ({ uid: 'admin', email: accountEmail, disabled: false }),
    listUsers: async () => ({ users: [] }),
  }
  const db = { doc: path => {
    reads.push(path)
    return { get: async () => ({ data: () => path === 'authorizedUsers/admin@example.test' ? { active, role: 'admin' } : undefined }) }
  } }
  return { service: createUserService(auth, db), reads }
}

test('backend reads the canonical admin profile for mixed-case account and token emails', async () => {
  const { service, reads } = fixture()
  const result = await service.list({ auth: { uid: 'admin', token: { email: 'ADMIN@example.test' } } })
  assert.deepEqual(result, { users: [], nextPageToken: null })
  assert.deepEqual(reads, ['authorizedUsers/admin@example.test'])
})

test('canonical email matching still rejects a token for a different email address', async () => {
  const { service, reads } = fixture({ accountEmail: 'changed@example.test' })
  await assert.rejects(service.list({ auth: { uid: 'admin', token: { email: 'ADMIN@example.test' } } }), { code: 'permission-denied' })
  assert.deepEqual(reads, [])
})

test('canonical email matching does not restore an inactive admin', async () => {
  const { service } = fixture({ active: false })
  await assert.rejects(service.list({ auth: { uid: 'admin', token: { email: 'ADMIN@example.test' } } }), { code: 'permission-denied' })
})

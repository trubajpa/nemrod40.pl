import { readFile } from 'node:fs/promises'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { getBytes, ref, uploadBytes } from 'firebase/storage'
import { afterAll, beforeAll, it } from 'vitest'

let env: RulesTestEnvironment
beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199') throw Error('Only local demo emulators allowed')
  env = await initializeTestEnvironment({ projectId: 'demo-nemrod40', firestore: { host: '127.0.0.1', port: 8080, rules: await readFile('firestore.rules', 'utf8') }, storage: { host: '127.0.0.1', port: 9199, rules: await readFile('storage.rules', 'utf8') } })
  await env.withSecurityRulesDisabled(async context => {
    for (const role of ['member', 'admin', 'guest', 'unknown', 'missing', 'inactive']) {
      await setDoc(doc(context.firestore(), `authorizedUsers/${role}@example.test`), { active: role !== 'inactive', displayName: role, ...(role === 'missing' ? {} : { role: role === 'inactive' ? 'member' : role }) })
    }
    await setDoc(doc(context.firestore(), 'devices/role-check'), { name: 'Test' })
    await setDoc(doc(context.firestore(), 'announcements/role-public'), { ready: true, visibility: 'public', workflowState: 'published', internalOnly: false, publicStatus: 'approved', placements: ['news'], photos: [] })
    await setDoc(doc(context.firestore(), 'announcements/role-private'), { ready: true, visibility: 'members', workflowState: 'published', internalOnly: false, publicStatus: 'private', placements: ['news'], photos: [] })
    await uploadBytes(ref(context.storage(), 'devices/role-check/photo.webp'), new Uint8Array([1]), { contentType: 'image/webp' })
  })
})
afterAll(async () => { await env?.clearStorage(); await env?.clearFirestore(); await env?.cleanup() })

it.each(['anonymous', 'member', 'admin', 'guest', 'unknown', 'missing', 'inactive'])('%s: bezpośredni odczyt danych i zdjęć wymaga aktywnej, znanej roli', async role => {
  const context = role === 'anonymous' ? env.unauthenticatedContext() : env.authenticatedContext(role, { email: `${role}@example.test` })
  const allowed = ['member', 'admin'].includes(role)
  const verify = allowed ? assertSucceeds : assertFails
  await assertSucceeds(getDoc(doc(context.firestore(), 'announcements/role-public')))
  await verify(getDoc(doc(context.firestore(), 'announcements/role-private')))
  await verify(getDoc(doc(context.firestore(), 'devices/role-check')))
  await verify(getBytes(ref(context.storage(), 'devices/role-check/photo.webp')))
  await assertFails(setDoc(doc(context.firestore(), 'authorizedUsers/self@example.test'), { active: true, role: 'admin' }))
})

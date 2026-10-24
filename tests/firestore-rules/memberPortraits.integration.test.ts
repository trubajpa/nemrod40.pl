import { readFile } from 'node:fs/promises'
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore'
import { ref, uploadBytes, getBytes, listAll } from 'firebase/storage'
import { beforeAll, afterAll, it } from 'vitest'
let env: RulesTestEnvironment
const path = `memberPortraits/verified-uid/${'a'.repeat(64)}.png`
beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199') throw Error('Only demo local emulators allowed')
  env = await initializeTestEnvironment({ projectId: 'demo-nemrod40', firestore: { host: '127.0.0.1', port: 8080, rules: await readFile('firestore.rules', 'utf8') }, storage: { host: '127.0.0.1', port: 9199, rules: await readFile('storage.rules', 'utf8') } })
  await env.withSecurityRulesDisabled(async c => {
    for (const role of ['member', 'admin']) await setDoc(doc(c.firestore(), `authorizedUsers/${role}@example.test`), { active: true, role })
    await setDoc(doc(c.firestore(), 'memberPortraits/verified-uid'), { enabled: true, consentGranted: true, path })
    await uploadBytes(ref(c.storage(), path), new Uint8Array([1, 2, 3]), { contentType: 'image/png' })
    await uploadBytes(ref(c.storage(), path.replace('a'.repeat(64), 'b'.repeat(64))), new Uint8Array([4]), { contentType: 'image/png' })
  })
})
afterAll(async () => { await env?.clearStorage(); await env?.clearFirestore(); await env?.cleanup() })
const ctx = (role: string) => env.authenticatedContext(role, { email: `${role}@example.test` })
it('allows members only the assigned portrait; blocks anonymous access, listing and all client writes', async () => {
  await assertSucceeds(getBytes(ref(ctx('member').storage(), path)))
  await assertSucceeds(getDoc(doc(ctx('member').firestore(), 'memberPortraits/verified-uid')))
  await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), path)))
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'memberPortraits/verified-uid')))
  await assertFails(getBytes(ref(ctx('unknown').storage(), path)))
  await assertFails(getBytes(ref(ctx('member').storage(), path.replace('a'.repeat(64), 'b'.repeat(64)))))
  await assertFails(listAll(ref(ctx('admin').storage(), 'memberPortraits')))
  await assertFails(uploadBytes(ref(ctx('admin').storage(), path), new Uint8Array([9]), { contentType: 'image/png' }))
  await assertFails(setDoc(doc(ctx('admin').firestore(), 'memberPortraits/new-uid'), { enabled: true }))
})
it('blocks reads after consent withdrawal, disabling a portrait or revoking membership', async () => {
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), 'memberPortraits/verified-uid'), { consentGranted: false }))
  await assertFails(getBytes(ref(ctx('member').storage(), path)))
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), 'memberPortraits/verified-uid'), { consentGranted: true, enabled: false }))
  await assertFails(getBytes(ref(ctx('member').storage(), path)))
  await env.withSecurityRulesDisabled(async c => {
    await updateDoc(doc(c.firestore(), 'memberPortraits/verified-uid'), { enabled: true })
    await updateDoc(doc(c.firestore(), 'authorizedUsers/member@example.test'), { active: false })
  })
  await assertFails(getBytes(ref(ctx('member').storage(), path)))
})

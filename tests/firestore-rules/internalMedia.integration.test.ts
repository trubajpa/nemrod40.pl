import { readFile } from 'node:fs/promises'
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore'
import { ref, getBytes, listAll, uploadBytes } from 'firebase/storage'
import { afterAll, beforeAll, expect, it } from 'vitest'

let env: RulesTestEnvironment
const ids = ['legacy-biesiada-kola-lowieckiego-nemrod', 'internal-device-inventory']
const files = ['photo.webp', 'film.mp4', 'thumbnail.jpg', 'attachment.pdf']
beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199') throw Error('LOCAL EMULATORS ONLY')
  env = await initializeTestEnvironment({ projectId: 'demo-nemrod40', firestore: { host: '127.0.0.1', port: 8080, rules: await readFile('firestore.rules', 'utf8') }, storage: { host: '127.0.0.1', port: 9199, rules: await readFile('storage.rules', 'utf8') } })
  await env.clearFirestore(); await env.clearStorage()
  await env.withSecurityRulesDisabled(async c => {
    for (const role of ['member', 'admin', 'inactive']) await setDoc(doc(c.firestore(), 'authorizedUsers', `${role}@example.test`), { role: role === 'admin' ? 'admin' : 'member', active: role !== 'inactive' })
    for (const id of ids) {
      await setDoc(doc(c.firestore(), 'announcements', id), { subject: 'Internal fixture', body: 'Private body', ready: true, internalOnly: true, visibility: 'members', workflowState: 'published', publicStatus: 'private', placements: ['members', 'news', 'activity'], photos: [`memberMedia/${id}/photo.webp`] })
      for (const file of files) await uploadBytes(ref(c.storage(), `memberMedia/${id}/${file}`), new Uint8Array([1, 2, 3]))
    }
  })
})
afterAll(async () => { await env?.clearStorage(); await env?.clearFirestore(); await env?.cleanup() })
const context = (role: string) => env.authenticatedContext(role, { email: `${role}@example.test` })
it('denies guest/inactive direct reads, filtered queries, every media type and listing', async () => {
  for (const c of [env.unauthenticatedContext(), context('inactive')]) {
    for (const id of ids) {
      await assertFails(getDoc(doc(c.firestore(), 'announcements', id)))
      for (const file of files) await assertFails(getBytes(ref(c.storage(), `memberMedia/${id}/${file}`)))
      await assertFails(listAll(ref(c.storage(), `memberMedia/${id}`)))
    }
    const q = query(collection(c.firestore(), 'announcements'), where('visibility', '==', 'public'), where('workflowState', '==', 'published'), where('internalOnly', '==', false), where('ready', '==', true), where('placements', 'array-contains', 'news'))
    expect((await getDocs(q)).empty).toBe(true)
    await assertFails(getDocs(collection(c.firestore(), 'announcements')))
  }
})
it.each(['member', 'admin'])('%s reads private records and bytes but cannot list or overwrite migration originals', async role => {
  const c = context(role)
  for (const id of ids) {
    await assertSucceeds(getDoc(doc(c.firestore(), 'announcements', id)))
    for (const file of files) {
      await assertSucceeds(getBytes(ref(c.storage(), `memberMedia/${id}/${file}`)))
      await assertFails(uploadBytes(ref(c.storage(), `memberMedia/${id}/${file}`), new Uint8Array([9])))
    }
    await assertFails(listAll(ref(c.storage(), `memberMedia/${id}`)))
    await assertFails(updateDoc(doc(c.firestore(), 'announcements', id), { visibility: 'public', publicStatus: 'approved', internalOnly: false }))
  }
})

import { readFile } from 'node:fs/promises'
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, getDocs, collection, query, where, setDoc, updateDoc, serverTimestamp, type Firestore } from 'firebase/firestore'
import { ref, getBytes, uploadBytes, type FirebaseStorage } from 'firebase/storage'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'

const holder = vi.hoisted(() => ({ db: null as Firestore | null, storage: null as FirebaseStorage | null, auth: { currentUser: { uid: 'admin' } } }))
vi.mock('../../src/lib/firebase', () => ({ get db() { return holder.db }, auth: holder.auth }))
vi.mock('../../src/devices/photoStorage', () => ({ photoStorageEnabled: true }))
vi.mock('firebase/storage', async original => ({ ...await original<typeof import('firebase/storage')>(), getStorage: () => holder.storage }))
import { updatePublication, approvePublication, createPublication, addAnnouncementComment, toggleReaction, type PublicationEditInput } from '../../src/announcements/repository'
import { normalizePublication } from '../../src/announcements/model'

let env: RulesTestEnvironment
const paths = ['publications/post/a.jpg', 'publications/post/b.jpg']
const context = (uid: string) => env.authenticatedContext(uid, { email: `${uid}@example.test` })
const actor = (uid: string) => { holder.db = context(uid).firestore(); holder.storage = context(uid).storage(); holder.auth.currentUser.uid = uid }
const saved = async (id = 'post') => (await getDoc(doc(context('admin').firestore(), 'announcements', id))).data()!
const item = async (id = 'post') => normalizePublication(id, await saved(id))
const changes = (extra: Partial<PublicationEditInput> = {}): PublicationEditInput => ({ subject: 'Nowy tytuł', body: 'Nowa treść', kind: 'czyn', category: 'Prace gospodarcze', dateLabel: 'wrzesień 2026', placements: ['members', 'news', 'activity'], photos: [...paths].reverse(), mainPhoto: paths[1], ...extra })

beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199') throw Error('LOCAL EMULATORS ONLY')
  env = await initializeTestEnvironment({ projectId: 'demo-nemrod40', firestore: { host: '127.0.0.1', port: 8080, rules: await readFile('firestore.rules', 'utf8') }, storage: { host: '127.0.0.1', port: 9199, rules: await readFile('storage.rules', 'utf8') } })
})
beforeEach(async () => {
  await env.clearFirestore(); await env.clearStorage()
  await env.withSecurityRulesDisabled(async c => {
    for (const uid of ['admin', 'admin2', 'member', 'other', 'inactive']) await setDoc(doc(c.firestore(), 'authorizedUsers', `${uid}@example.test`), { active: uid !== 'inactive', role: uid.startsWith('admin') ? 'admin' : 'member', displayName: uid })
    await setDoc(doc(c.firestore(), 'announcements/post'), { subject: 'Pierwotny tytuł', body: 'Pierwotna treść', kind: 'inne', authorUid: 'member', authorName: 'member', createdAt: new Date('2026-01-01'), ready: true, placements: ['members', 'news'], publicStatus: 'approved', approvedBy: 'admin', approvedAt: new Date('2026-01-02'), photos: paths, mainPhoto: paths[0] })
    await setDoc(doc(c.firestore(), 'announcements/post/comments/kept'), { body: 'Zachowany komentarz', authorUid: 'other', createdAt: new Date(1000) })
    await setDoc(doc(c.firestore(), 'announcements/post/reactions/other'), { uid: 'other', type: 'heart', createdAt: new Date(1000) })
    for (const path of paths) await uploadBytes(ref(c.storage(), path), new Uint8Array([1, 2]), { contentType: 'image/jpeg' })
  })
  actor('admin')
})
afterAll(async () => { await env?.clearStorage(); await env?.clearFirestore(); await env?.cleanup() })

it('edits all fields on the same ID, preserving author, creation time, comments and hearts', async () => {
  const before = await saved()
  await updatePublication(await item(), changes())
  const after = await saved()
  expect(after).toMatchObject({ subject: 'Nowy tytuł', body: 'Nowa treść', category: 'Prace gospodarcze', kind: 'czyn', dateLabel: 'wrzesień 2026', placements: ['members', 'news', 'activity'], photos: [...paths].reverse(), mainPhoto: paths[1], publicStatus: 'pending', editVersion: 1, updatedBy: 'admin', approvedAt: null, approvedBy: null, authorUid: before.authorUid, authorName: before.authorName, createdAt: before.createdAt })
  expect((await getDocs(collection(holder.db!, 'announcements'))).size).toBe(1)
  expect((await getDoc(doc(holder.db!, 'announcements/post/comments/kept'))).data()?.body).toBe('Zachowany komentarz')
  expect((await getDoc(doc(holder.db!, 'announcements/post/reactions/other'))).data()?.type).toBe('heart')
  expect(after.updatedAt.toDate()).toBeInstanceOf(Date)
})

it('uploads through the existing gallery mechanism; edited photos stay private until reapproval', async () => {
  const anonymous = env.unauthenticatedContext()
  await assertSucceeds(getBytes(ref(anonymous.storage(), paths[0])))
  const file = new File(['synthetic image'], 'new.jpg', { type: 'image/jpeg' })
  await updatePublication(await item(), changes({ photos: [paths[1], file], mainPhoto: file }))
  const updated = await saved(), newPath = updated.photos[1]
  expect(newPath).toMatch(/^publications\/post\/[A-Za-z0-9_.-]+\.jpg$/)
  expect(updated.mainPhoto).toBe(newPath)
  await assertFails(getDoc(doc(anonymous.firestore(), 'announcements/post')))
  await assertFails(getBytes(ref(anonymous.storage(), newPath)))
  await approvePublication('post')
  await assertSucceeds(getBytes(ref(anonymous.storage(), newPath)))
  await assertFails(getBytes(ref(anonymous.storage(), paths[0])))
  await assertFails(uploadBytes(ref(holder.storage!, newPath), new Uint8Array([3]), { contentType: 'image/jpeg' }))
})

it('member authors, other members, inactive admins and anonymous clients cannot edit ready posts or add photos', async () => {
  const original = await item()
  for (const uid of ['member', 'other', 'inactive']) {
    actor(uid)
    await assertFails(updatePublication(original, changes()))
    await assertFails(uploadBytes(ref(holder.storage!, `publications/post/${uid}.jpg`), new Uint8Array([3]), { contentType: 'image/jpeg' }))
  }
  actor('admin')
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), 'authorizedUsers/admin@example.test'), { active: false }))
  await assertFails(updatePublication(original, changes()))
  await assertFails(updateDoc(doc(env.unauthenticatedContext().firestore(), 'announcements/post'), { body: 'Anonymous' }))
})

it('rechecks current revision rather than overwriting another administrator', async () => {
  const stale = await item()
  await updatePublication(stale, changes())
  await expect(updatePublication(stale, changes({ subject: 'Stara wersja' }))).rejects.toThrow('Wpis został zmieniony')
  expect((await saved()).subject).toBe('Nowy tytuł')
})

it('a second administrator edits and approves another author on the same document', async () => {
  actor('admin2')
  const before = await saved()
  await updatePublication(await item(), changes())
  await approvePublication('post')
  expect(await saved()).toMatchObject({ authorUid: before.authorUid, authorName: before.authorName, createdAt: before.createdAt, updatedBy: 'admin2', approvedBy: 'admin2', publicStatus: 'approved' })
  expect((await getDoc(doc(holder.db!, 'announcements/post/comments/kept'))).exists()).toBe(true)
  expect((await getDoc(doc(holder.db!, 'announcements/post/reactions/other'))).exists()).toBe(true)
})

it('the unified public query includes news/activity once and excludes private records; member discussion keeps its existing path', async () => {
  await env.withSecurityRulesDisabled(async c => {
    await setDoc(doc(c.firestore(), 'announcements/activity-only'), { ...await saved(), placements: ['members', 'activity'] })
    await setDoc(doc(c.firestore(), 'announcements/private'), { ...await saved(), placements: ['members'], publicStatus: 'private' })
  })
  const anonymous = env.unauthenticatedContext().firestore()
  const publicQuery = query(collection(anonymous, 'announcements'), where('publicStatus', '==', 'approved'), where('ready', '==', true), where('placements', 'array-contains-any', ['news', 'activity']))
  expect((await assertSucceeds(getDocs(publicQuery))).size).toBe(2)
  await assertFails(getDoc(doc(anonymous, 'announcements/private')))
  await assertFails(getDocs(collection(anonymous, 'announcements/post/comments')))
  actor('member'); await addAnnouncementComment('post', 'Pod aktualnością', 'member'); await toggleReaction('post'); await toggleReaction('post')
  await addAnnouncementComment('private', 'Dyskusja wewnętrzna', 'member'); await toggleReaction('private')
  await assertFails(getDocs(collection(anonymous, 'announcements/private/comments')))
  await assertFails(getDoc(doc(anonymous, 'announcements/private/reactions/member')))
  expect((await getDocs(collection(holder.db!, 'announcements/post/comments'))).size).toBe(2)
  expect((await getDoc(doc(holder.db!, 'announcements/post/reactions/member'))).exists()).toBe(false)
  await assertFails(updateDoc(doc(holder.db!, 'announcements/post'), { body: 'Niedozwolona edycja przez autora' }))
})

it('retains the legacy URL and permits reordering only existing legacy images', async () => {
  const legacy = { ...await saved(), legacySlug: 'stary-adres', photos: ['/images/events/old/a.webp', '/images/events/old/b.webp'], mainPhoto: '/images/events/old/a.webp' }
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'announcements/legacy-stary-adres'), legacy))
  const photos = [...legacy.photos].reverse()
  await updatePublication(await item('legacy-stary-adres'), changes({ photos, mainPhoto: photos[0] }))
  expect(await saved('legacy-stary-adres')).toMatchObject({ legacySlug: 'stary-adres', authorName: 'member', photos })
})

it('removes public placements without leaving a public photo or creating a duplicate', async () => {
  await updatePublication(await item(), changes({ placements: ['members'] }))
  expect((await saved()).publicStatus).toBe('private')
  await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), paths[1])))
  await assertFails(approvePublication('post'))
})

it('rules reject forged identity, audit, paths, approvals, metadata and malformed galleries', async () => {
  const patch = { subject: 'Edycja', body: 'Treść', kind: 'czyn', category: 'Kategoria', dateLabel: 'wrzesień 2026', placements: ['members', 'news'], photos: paths, mainPhoto: paths[0], publicStatus: 'pending', approvedBy: null, approvedAt: null, editVersion: 1, updatedAt: serverTimestamp(), updatedBy: 'admin' }
  for (const forged of [{ authorUid: 'admin' }, { authorName: 'Nowy autor' }, { createdAt: new Date() }, { legacySlug: 'zmieniony-adres' }, { publicStatus: 'approved' }, { updatedBy: 'member' }, { updatedAt: new Date(0) }, { editVersion: 0 }, { photos: ['publications/other/secret.jpg'], mainPhoto: 'publications/other/secret.jpg' }, { photos: ['https://example.test/photo?token=x'], mainPhoto: 'https://example.test/photo?token=x' }, { photos: [paths[0], paths[0]] }, { mainPhoto: 'publications/post/missing.jpg' }, { category: 42 }, { dateLabel: 42 }, { subject: '' }, { body: 'x'.repeat(10001) }, { placements: ['members', 'elsewhere'] }, { kind: 'invalid' }]) {
    await assertFails(updateDoc(doc(holder.db!, 'announcements/post'), { ...patch, ...forged }))
  }
})

it('creates a month-dated post without inventing an event day or its creation timestamp', async () => {
  actor('member')
  const id = await createPublication('Wrześniowy wpis', 'Treść', 'aktualność', 'member', ['news', 'activity'], [], 0, { category: 'Edukacja', dateLabel: 'wrzesień 2026' })
  const row = await saved(id)
  expect(row.dateLabel).toBe('wrzesień 2026')
  expect(row.createdAt.toDate()).toBeInstanceOf(Date)
  expect(row.publicStatus).toBe('pending')
})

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
import { normalizePublication, legacyPublicStatus, type Visibility, type WorkflowState, type Placement } from '../../src/announcements/model'
let env: RulesTestEnvironment
const paths = ['publications/post/a.jpg', 'publications/post/b.jpg']
const context = (uid: string) => env.authenticatedContext(uid, { email: `${uid}@example.test` })
const actor = (uid: string) => { holder.db = context(uid).firestore(); holder.storage = context(uid).storage(); holder.auth.currentUser.uid = uid }
const saved = async (id = 'post') => (await getDoc(doc(context('admin').firestore(), 'announcements', id))).data()!
const item = async (id = 'post') => normalizePublication(id, await saved(id))
const changes = (extra: Partial<PublicationEditInput> = {}): PublicationEditInput => ({ subject: 'Edited title', body: 'Edited body', kind: 'czyn', category: 'Category', dateLabel: '2026', placements: ['news', 'activity'], photos: [...paths].reverse(), mainPhoto: paths[1], ...extra })
beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199') throw Error('LOCAL EMULATORS ONLY')
  env = await initializeTestEnvironment({ projectId: 'demo-nemrod40', firestore: { host: '127.0.0.1', port: 8080, rules: await readFile('firestore.rules', 'utf8') }, storage: { host: '127.0.0.1', port: 9199, rules: await readFile('storage.rules', 'utf8') } })
})
beforeEach(async () => {
  await env.clearFirestore(); await env.clearStorage()
  await env.withSecurityRulesDisabled(async c => {
    for (const uid of ['admin', 'admin2', 'member', 'other', 'inactive']) await setDoc(doc(c.firestore(), 'authorizedUsers', `${uid}@example.test`), { active: uid !== 'inactive', role: uid.startsWith('admin') ? 'admin' : 'member', displayName: uid })
    await setDoc(doc(c.firestore(), 'announcements/post'), { subject: 'Original', body: 'Original body', kind: 'inne', authorUid: 'member', authorName: 'member', createdAt: new Date('2026-01-01'), ready: true, placements: ['members', 'news'], visibility: 'public', workflowState: 'published', internalOnly: false, publicStatus: 'approved', approvedBy: 'admin', approvedAt: new Date('2026-01-02'), photos: paths, mainPhoto: paths[0] })
    await setDoc(doc(c.firestore(), 'announcements/post/comments/kept'), { body: 'Kept comment', authorUid: 'other', createdAt: new Date(1000) })
    await setDoc(doc(c.firestore(), 'announcements/post/reactions/other'), { uid: 'other', type: 'heart', createdAt: new Date(1000) })
    for (const path of paths) await uploadBytes(ref(c.storage(), path), new Uint8Array([1, 2]), { contentType: 'image/jpeg' })
  }); actor('admin')
})
afterAll(async () => { await env?.clearStorage(); await env?.clearFirestore(); await env?.cleanup() })
it('any administrator edits the same document without changing public visibility, authors, dates or discussion', async () => {
  const before = await saved(); actor('admin2'); await updatePublication(await item(), changes())
  expect(await saved()).toMatchObject({ subject: 'Edited title', visibility: 'public', workflowState: 'published', publicStatus: 'approved', authorUid: before.authorUid, createdAt: before.createdAt, approvedBy: before.approvedBy, approvedAt: before.approvedAt, editVersion: 1, updatedBy: 'admin2' })
  expect((await getDoc(doc(holder.db!, 'announcements/post/comments/kept'))).exists()).toBe(true)
  expect((await getDoc(doc(holder.db!, 'announcements/post/reactions/other'))).exists()).toBe(true)
})
it.each(['members', 'public'] as Visibility[])('preserves %s visibility and each existing workflow state when saving', async visibility => {
  for (const state of ['draft', 'pending', 'published'] as WorkflowState[]) {
    await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), 'announcements/post'), { visibility, workflowState: state, publicStatus: legacyPublicStatus(visibility, state), ready: state !== 'draft' }))
    const before = await item(); await updatePublication(before, changes())
    expect(await saved()).toMatchObject({ visibility, workflowState: state, ready: state !== 'draft' })
  }
})
it.each(([['news'], ['activity'], ['news', 'activity']] as Placement[][]).map(sections => ({ sections })))('sections $sections and visibility independently control guest reads', async ({ sections }) => {
  for (const visibility of ['members', 'public'] as Visibility[]) {
    actor('member'); const id = await createPublication('Title', 'Body', 'inne', 'member', sections, [], 0, { visibility })
    const first = await saved(id); expect(first.visibility).toBe(visibility)
    actor('admin'); if (visibility === 'public') await approvePublication(id)
    const guest = env.unauthenticatedContext().firestore()
    await (visibility === 'public' ? assertSucceeds : assertFails)(getDoc(doc(guest, 'announcements', id)))
    for (const section of ['news', 'activity']) {
      const q = query(collection(guest, 'announcements'), where('visibility', '==', 'public'), where('workflowState', '==', 'published'), where('internalOnly', '==', false), where('ready', '==', true), where('placements', 'array-contains', section))
      expect((await getDocs(q)).docs.some(d => d.id === id)).toBe(visibility === 'public' && sections.includes(section as Placement))
    }
    actor('member'); await addAnnouncementComment(id, 'Member comment', 'member'); await toggleReaction(id)
    await assertFails(getDocs(collection(guest, 'announcements', id, 'comments')))
    await assertFails(updateDoc(doc(holder.db!, 'announcements', id), { body: 'forged' }))
  }
})
it('a new post is private by default and cannot omit both sections', async () => {
  actor('member'); const id = await createPublication('Private default', 'Body', 'inne', 'member', ['news'])
  expect(await saved(id)).toMatchObject({ visibility: 'members', workflowState: 'published', publicStatus: 'private' })
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'announcements', id)))
  await expect(createPublication('Bad', 'Body', 'inne', 'member', [])).rejects.toThrow()
  actor('admin'); await expect(updatePublication(await item(), changes({ placements: [] }))).rejects.toThrow()
})
it('legacy public edits keep their slug, while legacy member-only records remain private', async () => {
  const legacy = { ...await saved(), legacySlug: 'same-url' }; delete legacy.visibility; delete legacy.workflowState; delete legacy.internalOnly
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'announcements/legacy-same-url'), legacy))
  await updatePublication(await item('legacy-same-url'), changes())
  expect(await saved('legacy-same-url')).toMatchObject({ visibility: 'public', workflowState: 'published', legacySlug: 'same-url' })
})
it('a member, inactive account and anonymous caller cannot edit another or their own published post', async () => {
  const original = await item()
  for (const uid of ['member', 'other', 'inactive']) { actor(uid); await assertFails(updatePublication(original, changes())) }
  await assertFails(updateDoc(doc(env.unauthenticatedContext().firestore(), 'announcements/post'), { body: 'anonymous' }))
})
it('preserves optimistic editing control and prohibits forged authors, approval, workflow and metadata', async () => {
  const stale = await item(); await updatePublication(stale, changes())
  await expect(updatePublication(stale, changes())).rejects.toThrow()
  for (const patch of [{ authorUid: 'admin' }, { createdAt: new Date() }, { workflowState: 'pending' }, { internalOnly: true }, { placements: ['members'] }, { approvedBy: 'admin2' }]) await assertFails(updateDoc(doc(holder.db!, 'announcements/post'), { ...patch, updatedAt: serverTimestamp(), updatedBy: 'admin', editVersion: 2 }))
})
it('keeps new photos private until attached, preserves the chosen visibility and never overwrites originals', async () => {
  const unattached = 'publications/post/unattached.jpg'
  await uploadBytes(ref(holder.storage!, unattached), new Uint8Array([1]), { contentType: 'image/jpeg' })
  await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), unattached)))
  const file = new File(['image'], 'new.jpg', { type: 'image/jpeg' })
  await updatePublication(await item(), changes({ photos: [paths[1], file], mainPhoto: file }))
  const after = await saved(); await assertSucceeds(getBytes(ref(env.unauthenticatedContext().storage(), after.mainPhoto)))
  await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), paths[0])))
  await assertFails(uploadBytes(ref(holder.storage!, after.mainPhoto), new Uint8Array([2]), { contentType: 'image/jpeg' }))
})

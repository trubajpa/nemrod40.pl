import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { getBytes, ref } from 'firebase/storage'
import { afterAll, beforeAll, expect, it } from 'vitest'
let env: RulesTestEnvironment, folder: string
const run = promisify(execFile), id = 'legacy-biesiada-kola-lowieckiego-nemrod'
const bytes = Buffer.from('synthetic media fixture, never a production upload')
const hash = createHash('sha256').update(bytes).digest('hex')
const member = () => env.authenticatedContext('member', { email: 'member@example.test' })
beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199') throw Error('LOCAL EMULATORS ONLY')
  env = await initializeTestEnvironment({ projectId: 'demo-nemrod40', firestore: { host: '127.0.0.1', port: 8080, rules: await readFile('firestore.rules', 'utf8') }, storage: { host: '127.0.0.1', port: 9199, rules: await readFile('storage.rules', 'utf8') } })
  await env.clearFirestore(); await env.clearStorage()
  folder = await mkdtemp(path.join(tmpdir(), 'nemrod-media-'))
  await mkdir(path.join(folder, 'videos')); await mkdir(path.join(folder, 'images/devices'), { recursive: true })
  const media = ['videos/biesiada-nemrod.mp4', 'images/devices/fixture.webp'].map(source => ({ source, sha256: hash, bytes: bytes.length, contentType: source.endsWith('mp4') ? 'video/mp4' : 'image/webp' }))
  for (const f of media) await writeFile(path.join(folder, f.source), bytes)
  await writeFile(path.join(folder, 'manifest.json'), JSON.stringify({ media }))
  await env.withSecurityRulesDisabled(async c => {
    await setDoc(doc(c.firestore(), 'authorizedUsers/member@example.test'), { role: 'member', active: true })
    await setDoc(doc(c.firestore(), 'announcements', id), { subject: 'Kept title', body: 'Kept body', authorUid: 'original-author', authorName: 'Original author', createdAt: new Date(1000), ready: true, publicStatus: 'approved', placements: ['members', 'news'], legacySlug: 'biesiada-kola-lowieckiego-nemrod', photos: [], mainPhoto: '', video: '/videos/biesiada-nemrod.mp4' })
    await setDoc(doc(c.firestore(), 'announcements', 'private-post'), { subject: 'Old private', ready: true, publicStatus: 'private', placements: ['members'] })
    await setDoc(doc(c.firestore(), 'announcements', id, 'comments', 'kept'), { body: 'Kept comment' })
    await setDoc(doc(c.firestore(), 'announcements', id, 'reactions', 'kept'), { uid: 'kept', type: 'heart' })
  })
})
afterAll(async () => { await env?.clearStorage(); await env?.clearFirestore(); await env?.cleanup(); if (folder) await rm(folder, { recursive: true }) })
it('runs the actual plan/apply adapter against emulators without exposing media or changing authors, dates or discussion', async () => {
  const planPath = path.join(folder, 'plan.json')
  const args = ['scripts/migrate-internal-content.mjs', '--project', 'demo-nemrod40', '--source-root', folder, '--plan', planPath]
  await run(process.execPath, [...args, '--manifest', path.join(folder, 'manifest.json')], { timeout: 30000 })
  const plan = JSON.parse(await readFile(planPath, 'utf8'))
  await run(process.execPath, [...args, '--apply', '--approved-plan-sha', plan.planSha256], { timeout: 30000 })
  const db = member().firestore(), storage = member().storage()
  const post = (await getDoc(doc(db, 'announcements', id))).data()!
  expect(post).toMatchObject({ subject: 'Kept title', body: 'Kept body', authorUid: 'original-author', authorName: 'Original author', visibility: 'members', publicStatus: 'private', workflowState: 'published', internalOnly: true, legacySlug: 'biesiada-kola-lowieckiego-nemrod' })
  expect(post.createdAt.toMillis()).toBe(1000)
  expect((await getDoc(doc(db, 'announcements', id, 'comments', 'kept'))).exists()).toBe(true)
  expect((await getDoc(doc(db, 'announcements', id, 'reactions', 'kept'))).exists()).toBe(true)
  expect((await getDoc(doc(db, 'announcements/private-post'))).data()).toMatchObject({ visibility: 'members', placements: ['members', 'news'] })
  for (const object of plan.media) {
    expect(Buffer.from(await assertSucceeds(getBytes(ref(storage, object.target))))).toEqual(bytes)
    await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), object.target)))
    expect(await readFile(path.join(folder, object.source))).toEqual(bytes)
  }
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'announcements', id)))
  expect(JSON.parse(await readFile(planPath + '.receipt.json', 'utf8'))).toMatchObject({ documentWrites: 3, objectsVerified: 2, originalsDeleted: 0 })
}, 65000)

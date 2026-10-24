import { readFile } from 'node:fs/promises'
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore'
import { getBytes, ref, uploadBytes } from 'firebase/storage'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'

const handles = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('../../src/lib/firebase', () => ({ get db() { return handles.db } }))
import { addInspection, type InspectionInput } from '../../src/devices/inspectionRepository'
import { convertCommentToIssue, createIssue, type IssueInput } from '../../src/devices/issueRepository'
import { addRepair, type RepairInput } from '../../src/devices/repairRepository'

let env: RulesTestEnvironment
const admin = { uid: 'consistency-admin', email: 'consistency-admin@example.test' }
const member = { uid: 'consistency-member', email: 'consistency-member@example.test' }
const deviceId = 'consistency-device'
const issueInput: IssueInput = { title: 'Test issue', description: 'Test', priority: 'sredni', sourceType: 'admin', sourceId: null, assignedUid: null, assignedName: null, createdBy: admin.uid }
const inspection: InspectionInput = { inspectionDate: new Date('2026-10-01'), inspectorUid: admin.uid, inspectorName: 'Admin', conditionScore: 5, statusAfterInspection: 'sprawne', description: 'Test', recommendations: [], approvedForUse: true, nextInspectionDate: null, createdBy: admin.uid }
const repair = (ids: string[]): RepairInput => ({ startedAt: null, completedAt: new Date('2026-10-02'), description: 'Test repair', performedBy: ['Admin'], materials: [], cost: null, resolvedIssueIds: ids, conditionBefore: 3, conditionAfter: 5, statusAfterRepair: 'sprawne', verifiedByUid: admin.uid, verifiedByName: 'Admin', createdBy: admin.uid })
const db = () => env.authenticatedContext(admin.uid, { email: admin.email }).firestore()
const device = () => getDoc(doc(db(), 'devices', deviceId))

beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199') throw Error('LOCAL EMULATORS ONLY')
  env = await initializeTestEnvironment({ projectId: 'demo-nemrod40', firestore: { host: '127.0.0.1', port: 8080, rules: await readFile('firestore.rules', 'utf8') }, storage: { host: '127.0.0.1', port: 9199, rules: await readFile('storage.rules', 'utf8') } })
})
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async context => {
    const database = context.firestore()
    await setDoc(doc(database, 'authorizedUsers', admin.email), { active: true, role: 'admin', displayName: 'Admin' })
    await setDoc(doc(database, 'authorizedUsers', member.email), { active: true, role: 'member', displayName: 'Member' })
    await setDoc(doc(database, 'devices', deviceId), { type: 'ambona', number: '1', status: 'sprawne', approvedForUse: false, conditionScore: 3, openIssuesCount: 0, version: 1, createdAt: new Date('2026-01-01'), createdBy: admin.uid, updatedAt: new Date('2026-01-01'), updatedBy: admin.uid })
    await setDoc(doc(database, 'devices', deviceId, 'comments', 'comment'), { content: 'Test', status: 'nowy', convertedToIssueId: null })
  })
  handles.db = db()
})
afterAll(async () => { await env?.clearStorage(); await env?.clearFirestore(); await env?.cleanup() })

it('updates device approval when a formal inspection grants or withdraws approval', async () => {
  const id = await addInspection(deviceId, inspection)
  expect((await device()).data()).toMatchObject({ approvedForUse: true, latestInspectionId: id })
  expect((await getDoc(doc(db(), 'devices', deviceId, 'inspections', id))).data()?.approvedForUse).toBe(true)
  await addInspection(deviceId, { ...inspection, approvedForUse: false, statusAfterInspection: 'wylaczone' })
  expect((await device()).data()).toMatchObject({ approvedForUse: false, status: 'wylaczone' })
})

it('reuses one conversion for concurrent administrators and repeated submissions', async () => {
  const ids = await Promise.all([convertCommentToIssue(deviceId, 'comment', issueInput), convertCommentToIssue(deviceId, 'comment', issueInput)])
  expect(ids[0]).toBe(ids[1])
  expect(await convertCommentToIssue(deviceId, 'comment', issueInput)).toBe(ids[0])
  expect((await getDocs(collection(db(), 'devices', deviceId, 'issues'))).size).toBe(1)
  expect((await device()).data()?.openIssuesCount).toBe(1)
})

it('does not create an issue for a missing comment', async () => {
  await expect(convertCommentToIssue(deviceId, 'missing', issueInput)).rejects.toThrow('comment_not_found')
  expect((await getDocs(collection(db(), 'devices', deviceId, 'issues'))).empty).toBe(true)
})

it('preserves other open issues and closes each selected issue only once', async () => {
  const selected = await createIssue(deviceId, issueInput)
  await createIssue(deviceId, issueInput)
  const firstRepair = await addRepair(deviceId, repair([selected, selected]))
  expect((await device()).data()?.openIssuesCount).toBe(1)
  const repeatedRepair = await addRepair(deviceId, repair([selected]))
  expect((await device()).data()?.openIssuesCount).toBe(1)
  expect((await getDoc(doc(db(), 'devices', deviceId, 'issues', selected))).data()?.resolvedByRepairId).toBe(firstRepair)
  expect((await getDoc(doc(db(), 'devices', deviceId, 'repairs', repeatedRepair))).data()?.resolvedIssueIds).toEqual([])
})

it('keeps the count when another administrator creates an issue during a repair', async () => {
  const selected = await createIssue(deviceId, issueInput)
  await Promise.all([addRepair(deviceId, repair([selected])), createIssue(deviceId, issueInput)])
  expect((await device()).data()?.openIssuesCount).toBe(1)
  const issues = await getDocs(collection(db(), 'devices', deviceId, 'issues'))
  expect(issues.docs.filter(issue => issue.data().status === 'zgloszona')).toHaveLength(1)
})

it('serializes concurrent repairs without losing either decrement', async () => {
  const first = await createIssue(deviceId, issueInput), second = await createIssue(deviceId, issueInput)
  await Promise.all([addRepair(deviceId, repair([first])), addRepair(deviceId, repair([second]))])
  expect((await device()).data()?.openIssuesCount).toBe(0)
})

it('rejects a missing selected issue without recording a repair', async () => {
  await expect(addRepair(deviceId, repair(['missing']))).rejects.toThrow('issue_not_found')
  expect((await getDocs(collection(db(), 'devices', deviceId, 'repairs'))).empty).toBe(true)
})

it('uses canonical email casing for Firestore and Storage without granting another role', async () => {
  const mixedAdmin = env.authenticatedContext(admin.uid, { email: admin.email.toUpperCase() })
  const mixedMember = env.authenticatedContext(member.uid, { email: member.email.toUpperCase() })
  await assertSucceeds(getDoc(doc(mixedMember.firestore(), 'authorizedUsers', member.email)))
  await assertSucceeds(getDoc(doc(mixedMember.firestore(), 'devices', deviceId)))
  handles.db = mixedAdmin.firestore()
  await assertSucceeds(createIssue(deviceId, issueInput))
  const path = `devices/${deviceId}/case.webp`
  await assertSucceeds(uploadBytes(ref(mixedAdmin.storage(), path), new Uint8Array([1]), { contentType: 'image/webp' }))
  await assertSucceeds(getBytes(ref(mixedMember.storage(), path)))
  await assertFails(uploadBytes(ref(mixedMember.storage(), `devices/${deviceId}/denied.webp`), new Uint8Array([1]), { contentType: 'image/webp' }))
  const stranger = env.authenticatedContext('stranger', { email: 'OTHER@example.test' })
  await assertFails(getDoc(doc(stranger.firestore(), 'devices', deviceId)))
})

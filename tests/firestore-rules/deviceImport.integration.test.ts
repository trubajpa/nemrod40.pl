import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { beforeAll, beforeEach, afterAll, it, expect } from 'vitest'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { createMockUserToken } from '@firebase/util'
import { doc, setDoc } from 'firebase/firestore'
import { ref, listAll, deleteObject, uploadBytes, type StorageReference } from 'firebase/storage'
import { authImportClient, applyImport, inspectImport, plannedWrites, fileHashes, REQUIRED_APPROVAL, validateImportManifest, analyzeStaging } from '../../scripts/device-import.mjs'
import { indexClient, applyIndex, planIndex } from '../../scripts/device-number-index.mjs'

const project = 'demo-nemrod40', uid = 'import-admin', email = 'import-admin@example.test'
const token = createMockUserToken({ sub: uid, email, firebase: { sign_in_provider: 'google.com' } }, project)
const bucket = project
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
let env: RulesTestEnvironment, root: string, report: Awaited<ReturnType<typeof analyzeStaging>>
const client = authImportClient({ project, bucket, idToken: token, firestoreHost: '127.0.0.1:8080', storageHost: '127.0.0.1:9199' })
const trusted = indexClient({ project, host: '127.0.0.1:8080' })
const prepareIndex = (manifest: ReturnType<typeof planIndex>, plannedDevices: { id: string; data: { type: string; number: string } }[]) => applyIndex(trusted, manifest, { project, operator: uid, activate: true, plannedDevices })
const run = (extra: Partial<Parameters<typeof applyImport>[0]> = {}) => applyImport({ report, client, uid, root, approval: REQUIRED_APPROVAL, manifestSha256: report.manifestSha256, prepareIndex, ...extra })
const allObjects = async () => (await Promise.all(report.rows.map(row => client.objects(`devices/${row.id}/`)))).flat()
function portableFixture() {
  // CI has no private _import-local materials. Keep the same 21/106 scope,
  // unknown statuses and real execution shape using synthetic source content.
  const numbers = ['11', '13', '3', '4', '4A', '4B', ...Array.from({ length: 12 }, (_, i) => String(1001 + i)), '31', '33', '34']
  const rows = numbers.map((number, index) => {
    const type = number === '31' ? 'pasnik' : number === '1011' ? 'inne' : number === '1012' ? 'zwyzka' : 'ambona'
    const id = type + '-' + number.toLowerCase(), unknown = ['33', '34'].includes(number)
    return { id, type, number, sourceId: id, includeInFirstImport: true, numberTemporary: Number(number) >= 1001,
      guardian: 'do ustalenia', rewir: 'do ustalenia', description: 'Synthetic inventory', defects: [], recommendations: [], googleMaps: null,
      photos: Array.from({ length: unknown ? 4 : index === 0 ? 8 : 5 }, (_, i) => ({
        mediaDocumentId: 'synthetic-' + id + '-' + i, proposedObjectPath: `devices/${id}/synthetic-${i}.jpg`,
        primary: i === 0, state: 'do ustalenia', contentType: 'image/jpeg',
        mediaTemplate: { uploadedBy: { $bind: 'authenticatedImportUid' }, uploadedAt: { $firestore: 'serverTimestamp' } },
      })),
      template: { executable: true, inspection: null, issues: [], includeInspection: false, includeIssues: false,
        device: { data: { number, type, name: 'Synthetic ' + id, status: unknown ? 'do_ustalenia' : 'sprawne', approvedForUse: false,
          conditionScore: number === '34' ? null : number === '33' ? 5 : 3, conditionLabel: number === '34' ? '4+' : null,
          active: true, archived: false, location: null, version: 1,
          createdBy: { $bind: 'authenticatedImportUid' }, updatedBy: { $bind: 'authenticatedImportUid' },
          createdAt: { $firestore: 'serverTimestamp' }, updatedAt: { $firestore: 'serverTimestamp' },
        } },
      },
    }
  })
  const index = planIndex([{ id: 'legacy-existing', data: { type: 'ambona', number: 2 } }, ...rows.map(row => ({ id: row.id, data: { type: row.type, number: row.number } }))], project)
  return JSON.parse(JSON.stringify({ project, bucket, readyForApply: true, rows, summary: { excludedPhotoFiles: 4 },
    indexPlan: { digest: index.digest, manifest: index, entries: index.entries.map(entry => ({ ...entry, source: entry.deviceId === 'legacy-existing' ? 'existing' : 'planned' })) } }))
}
async function clearPhotos() {
  // clearStorage() in rules-unit-testing only deletes root items. Walk nested
  // prefixes explicitly; this helper is restricted to the named demo emulator.
  await env.withSecurityRulesDisabled(async context => {
    const walk = async (prefix: StorageReference): Promise<void> => {
      const listing = await listAll(prefix)
      await Promise.all([...listing.items.map(item => deleteObject(item)), ...listing.prefixes.map(walk)])
    }
    await walk(ref(context.storage(), 'devices'))
  })
}

beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199') throw Error('Local demo emulators only')
  env = await initializeTestEnvironment({ projectId: project,
    firestore: { host: '127.0.0.1', port: 8080, rules: await fs.readFile('firestore.rules', 'utf8') },
    storage: { host: '127.0.0.1', port: 9199, rules: await fs.readFile('storage.rules', 'utf8') },
  })
  // Use every real device/template and all 106 paths, with small unique synthetic
  // image bytes. Real source files are separately verified by preparation/preflight.
  let syntheticFixture = false
  try { report = JSON.parse(await fs.readFile('_import-local/ambony-2026-05/prepared/PLAN-IMPORTU-V3.json', 'utf8')) }
  catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error
    report = portableFixture()
    syntheticFixture = true
  }
  if (!syntheticFixture) validateImportManifest(report)
  report.project = project; report.bucket = bucket; report.indexPlan.manifest.project = project
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'nemrod-import-sequence-'))
  const directory = path.join(root, '_import-local/ambony-2026-05/work/extracted/nemrod40-urzadzenia')
  for (const row of report.rows) for (const photo of row.photos) {
    photo.origin = 'archive'; photo.path = row.id + '/' + photo.mediaDocumentId + '.jpg'
    const file = path.join(directory, photo.path)
    await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, 'synthetic-image:' + photo.path)
    const hashes = await fileHashes(file)
    photo.sha256 = hashes.sha256; photo.actualMd5 = hashes.md5; photo.bytes = hashes.bytes
  }
  report.manifestSha256 = hash({ ...report, generatedAt: undefined, manifestSha256: undefined })
  validateImportManifest(report)
}, 30000)
beforeEach(async () => {
  await clearPhotos(); await env.clearFirestore()
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'authorizedUsers', email), { active: true, role: 'admin' })
    for (const entry of report.indexPlan.entries.filter(entry => entry.source === 'existing')) {
      await setDoc(doc(context.firestore(), 'devices', entry.deviceId), { type: entry.type, number: entry.sourceNumber, description: 'Preserve legacy data', version: 7 })
    }
  })
})
afterAll(async () => {
  if (env) await clearPhotos()
  await env?.clearFirestore(); await env?.cleanup()
  if (root) {
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('nemrod-import-sequence-')) throw Error('Unsafe temp cleanup')
    await fs.rm(root, { recursive: true, force: true })
  }
})

it('rules deny device before trusted index and deny Storage before device', async () => {
  const row = report.rows[0], write = plannedWrites(row, report, uid)[0]
  await expect(client.create(write)).rejects.toMatchObject({ status: 403 })
  await expect(client.upload(row.photos[0], Buffer.from('synthetic'))).rejects.toMatchObject({ status: 403 })
  expect(await client.get('deviceRegistry/identityIndex')).toBeNull()
})

it('imports all 21 devices/106 photos through Auth rules, resumes after device, and is idempotent', async () => {
  await expect(run({ afterStage: async (stage: string) => { if (stage === 'device') throw Error('simulated interruption after device') } })).rejects.toThrow('interruption')
  const first = report.rows[0]
  expect(await client.get('devices/' + first.id)).not.toBeNull()
  expect(await allObjects()).toHaveLength(0)
  expect(await client.all('devices/' + first.id + '/media')).toHaveLength(0)
  const result = await run()
  expect(result).toEqual({ verified: true, counts: { devices: 21, photos: 106, media: 106 } })
  const marker = await client.get('deviceRegistry/identityIndex')
  expect(marker?.data.ready).toBe(true)
  expect((await client.all('devices')).length).toBe(22)
  const ambona33 = await client.get('devices/ambona-33'), ambona34 = await client.get('devices/ambona-34')
  expect(ambona33?.data).toMatchObject({ conditionScore: 5, status: 'do_ustalenia', approvedForUse: false })
  expect(ambona34?.data).toMatchObject({ conditionScore: null, conditionLabel: '4+', status: 'do_ustalenia', approvedForUse: false })
  for (const row of report.rows) {
    expect(await client.all('devices/' + row.id + '/inspections')).toHaveLength(0)
    expect(await client.all('devices/' + row.id + '/issues')).toHaveLength(0)
  }
  let writes = 0
  const readOnlyOnResume = { ...client, create: async () => { writes++; throw Error('unexpected write') }, upload: async () => { writes++; throw Error('unexpected upload') } }
  await run({ client: readOnlyOnResume })
  expect(writes).toBe(0)
}, 120000)

it('resumes an uploaded photo without duplicating it or overwriting the device', async () => {
  await expect(run({ afterStage: async (stage: string) => { if (stage === 'photo') throw Error('interrupted after upload') } })).rejects.toThrow('interrupted')
  expect(await allObjects()).toHaveLength(1)
  const first = report.rows[0], before = await client.get('devices/' + first.id)
  await run()
  expect(await client.get('devices/' + first.id)).toEqual(before)
  expect(await allObjects()).toHaveLength(106)
}, 120000)

it('refuses wrong approval, corrupt manifests, member writes, and conflicting existing records', async () => {
  await expect(run({ approval: 'V2' })).rejects.toThrow('APPROVAL')
  expect(await client.get('deviceRegistry/identityIndex')).toBeNull()
  await expect(run({ report: { ...report, manifestSha256: 'tampered' }, manifestSha256: 'tampered' })).rejects.toThrow('MANIFEST')
  const row = report.rows[0]
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'devices', row.id), { type: row.type, number: row.number, description: 'unrelated device' }))
  await expect(inspectImport({ report, client, uid })).rejects.toThrow('DOCUMENT_CONTENT_CONFLICT')
  expect(await client.get('deviceRegistry/identityIndex')).toBeNull()
  const memberToken = createMockUserToken({ sub: 'member', email: 'member@example.test' }, project)
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'authorizedUsers', 'member@example.test'), { active: true, role: 'member' }))
  const member = authImportClient({ project, bucket, idToken: memberToken, firestoreHost: '127.0.0.1:8080', storageHost: '127.0.0.1:9199' })
  await expect(member.create(plannedWrites(report.rows[1], report, 'member')[0])).rejects.toMatchObject({ status: 403 })
})

it('rejects changed photo bytes even with a matching path/hash metadata; never deletes or overwrites', async () => {
  await expect(run({ afterStage: async (stage: string) => { if (stage === 'photo') throw Error('stop after upload') } })).rejects.toThrow('stop after upload')
  const first = report.rows[0]
  await env.withSecurityRulesDisabled(context => uploadBytes(ref(context.storage(), first.photos[0].proposedObjectPath), Buffer.from('wrong-content'), { contentType: 'image/jpeg', customMetadata: { sha256: first.photos[0].sha256 } }).then(() => undefined))
  await expect(run()).rejects.toThrow('PHOTO_CONTENT_CONFLICT')
  expect(await allObjects()).toHaveLength(1)
  expect(await client.all('devices/' + first.id + '/media')).toHaveLength(0)
}, 30000)

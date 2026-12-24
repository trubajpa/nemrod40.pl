import { expect, it, vi } from 'vitest'
import { buildMigrationPlan, executeMigration, sha256, GATHERING_ID } from './internal-content-plan.mjs'
const bytes = Buffer.from('original fixture')
const manifest = { media: ['videos/biesiada-nemrod.mp4', 'images/devices/fixture.webp'].map(source => ({ source, sha256: sha256(bytes), bytes: bytes.length, contentType: source.endsWith('mp4') ? 'video/mp4' : 'image/webp' })) }
const documents = () => [{ name: 'projects/demo-nemrod40/databases/(default)/documents/announcements/' + GATHERING_ID, updateTime: '2026-01-01T00:00:00Z', fields: { subject: { stringValue: 'Existing title' }, authorUid: { stringValue: 'original' }, publicStatus: { stringValue: 'approved' }, ready: { booleanValue: true }, placements: { arrayValue: { values: [{ stringValue: 'news' }, { stringValue: 'members' }] } }, photos: { arrayValue: { values: [] } }, mainPhoto: { stringValue: '' }, video: { stringValue: '/videos/biesiada-nemrod.mp4' } } }]
it('plans additive fields without copying identity/dates/body or moving any child collection', () => {
  const p = buildMigrationPlan(documents(), manifest, 'demo-nemrod40')
  expect(p.writes[0].update.fields).toMatchObject({ visibility: { stringValue: 'members' }, publicStatus: { stringValue: 'private' }, internalOnly: { booleanValue: true } })
  expect(p.writes[0].update.fields.authorUid).toBeUndefined(); expect(p.writes[0].update.fields.subject).toBeUndefined()
  expect(p.writes[0].currentDocument.updateTime).toBe(documents()[0].updateTime)
  expect(p.writes[1].currentDocument.exists).toBe(false)
})
it('normalizes missing legacy readiness without exposing private posts or completing drafts', () => {
  const docs = documents()
  delete docs[0].fields.ready
  let plan = buildMigrationPlan(docs, manifest, 'demo-nemrod40')
  expect(plan.writes[0].update.fields).toMatchObject({ ready: { booleanValue: true }, visibility: { stringValue: 'members' }, workflowState: { stringValue: 'published' } })
  docs[0].fields.ready = { booleanValue: false }
  docs[0].fields.publicStatus = { stringValue: 'pending' }
  plan = buildMigrationPlan(docs, manifest, 'demo-nemrod40')
  expect(plan.writes[0].update.fields).toMatchObject({ ready: { booleanValue: false }, visibility: { stringValue: 'members' }, workflowState: { stringValue: 'draft' } })
})
it('checks all original bytes before writing and never overwrites a conflicting object', async () => {
  const p = buildMigrationPlan(documents(), manifest, 'demo-nemrod40'), io = { readSource: vi.fn(async () => Buffer.from('wrong')), checkDocuments: vi.fn(), readObject: vi.fn(), createObject: vi.fn(), checkPrivate: vi.fn(), commit: vi.fn() }
  await expect(executeMigration(p, io, p.planSha256)).rejects.toThrow('Source hash')
  expect(io.createObject).not.toHaveBeenCalled(); expect(io.commit).not.toHaveBeenCalled()
  io.readSource.mockResolvedValue(bytes); io.readObject.mockResolvedValue(Buffer.from('conflict'))
  await expect(executeMigration(p, io, p.planSha256)).rejects.toThrow('never overwrite')
  expect(io.commit).not.toHaveBeenCalled()
})
it('verifies private copies first and conditionally commits all document changes once', async () => {
  const p = buildMigrationPlan(documents(), manifest, 'demo-nemrod40'), objects = new Map(), order = []
  const io = { readSource: async () => bytes, checkDocuments: async () => order.push('preconditions'), readObject: async name => objects.get(name), createObject: async (f, data) => { objects.set(f.target, data); order.push('copy') }, checkPrivate: async () => order.push('private'), commit: vi.fn(async () => order.push('commit')) }
  await expect(executeMigration(p, io, 'unapproved')).rejects.toThrow('approval')
  await executeMigration(p, io, p.planSha256)
  expect(order.at(-1)).toBe('commit'); expect(order.filter(x => x === 'private')).toHaveLength(2)
  expect(io.commit).toHaveBeenCalledWith(p.writes)
})

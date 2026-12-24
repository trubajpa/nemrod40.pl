import { createHash } from 'node:crypto'
export const GATHERING_ID = 'legacy-biesiada-kola-lowieckiego-nemrod'
export const INVENTORY_ID = 'internal-device-inventory'
export const sha256 = value => createHash('sha256').update(value).digest('hex')
const str = stringValue => ({ stringValue })
const list = values => ({ arrayValue: { values: values.map(str) } })
const values = field => (field?.arrayValue?.values ?? []).map(v => v.stringValue)

export function buildMigrationPlan(documents, manifest, project) {
  if (!['nemrod40pl', 'demo-nemrod40'].includes(project)) throw Error('Unsupported project')
  const media = manifest.media.map(file => ({ ...file, target: `memberMedia/${file.source.startsWith('images/devices/') ? INVENTORY_ID : GATHERING_ID}/${file.sha256}.${file.source.split('.').at(-1)}` }))
  const paths = new Map(media.map(file => ['/' + file.source, file.target]))
  const remap = path => {
    if (paths.has(path)) return paths.get(path)
    if (/^(memberMedia|publications)\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(path)) return path
    throw Error('Unmapped restricted media; export the original before migration')
  }
  const writes = []
  let gathering = false
  for (const doc of documents) {
    const id = doc.name.split('/').at(-1), data = doc.fields
    if (id === INVENTORY_ID) throw Error('Inventory document already exists; verify the migration receipt before resuming')
    const internal = id === GATHERING_ID
    const visibility = internal ? 'members' : data.visibility?.stringValue ?? (['approved', 'pending'].includes(data.publicStatus?.stringValue) ? 'public' : 'members')
    const state = data.workflowState?.stringValue ?? (data.ready?.booleanValue === false ? 'draft' : data.publicStatus?.stringValue === 'pending' ? 'pending' : 'published')
    let sections = values(data.placements).filter(p => ['news', 'activity'].includes(p)); if (!sections.length) sections = ['news']
    const fields = { visibility: str(visibility), workflowState: str(state), internalOnly: { booleanValue: internal }, ready: { booleanValue: data.ready?.booleanValue !== false }, placements: list(['members', ...new Set(sections)]), publicStatus: str(visibility === 'members' ? 'private' : state === 'published' ? 'approved' : 'pending') }
    if (internal) {
      gathering = true
      fields.photos = list(values(data.photos).map(remap)); fields.mainPhoto = str(data.mainPhoto?.stringValue ? remap(data.mainPhoto.stringValue) : '')
      if (data.video?.stringValue) fields.video = str(remap(data.video.stringValue))
      fields.featuredAreas = list(['home'])
    }
    writes.push({ update: { name: doc.name, fields }, updateMask: { fieldPaths: Object.keys(fields) }, currentDocument: { updateTime: doc.updateTime } })
  }
  if (!gathering) throw Error('Missing existing restricted publication; refusing to reconstruct it')
  const photos = media.filter(file => file.source.startsWith('images/devices/')).map(file => file.target)
  writes.push({ update: { name: `projects/${project}/databases/(default)/documents/announcements/${INVENTORY_ID}`, fields: {
    subject: str('Inwentaryzacja urządzeń łowieckich'), body: str('Koło prowadzi systematyczną inwentaryzację i okresową ocenę urządzeń łowieckich. Działania służą planowaniu prac, utrzymaniu właściwego stanu technicznego oraz odpowiedzialnemu gospodarowaniu wspólnym majątkiem.'),
    kind: str('aktualność'), authorUid: str('legacy-editorial'), authorName: str('Koło Łowieckie nr 40 „Nemrod”'),
    placements: list(['members', 'activity']), visibility: str('members'), workflowState: str('published'), internalOnly: { booleanValue: true }, publicStatus: str('private'),
    ready: { booleanValue: true }, photos: list(photos), mainPhoto: str(photos[0]), featuredAreas: list(['gallery']), approvedBy: { nullValue: null }, approvedAt: { nullValue: null },
  } }, currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }] })
  const plan = { version: '1.1.2', project, media, writes, existingDocuments: documents.length, newDocuments: 1, preserved: ['document IDs', 'authors', 'createdAt of existing documents', 'comments', 'reactions', 'legacy URLs'], productionWritesPerformed: 0 }
  return { ...plan, planSha256: sha256(JSON.stringify(plan)) }
}

export async function executeMigration(plan, io, approvedHash) {
  const { planSha256, ...unsigned } = plan
  if (approvedHash !== planSha256 || sha256(JSON.stringify(unsigned)) !== planSha256) throw Error('Plan approval/hash mismatch')
  // All source bytes and all document preconditions are checked before the first upload.
  const bytes = await Promise.all(plan.media.map(async file => { const data = await io.readSource(file.source); if (data.length !== file.bytes || sha256(data) !== file.sha256) throw Error('Source hash mismatch'); return data }))
  await io.checkDocuments(plan.writes)
  for (let i = 0; i < plan.media.length; i++) {
    const file = plan.media[i], existing = await io.readObject(file.target)
    if (existing) { if (sha256(existing) !== file.sha256) throw Error('Existing target differs; never overwrite') }
    else await io.createObject(file, bytes[i])
    await io.checkPrivate(file.target)
    const check = await io.readObject(file.target)
    if (!check || sha256(check) !== file.sha256) throw Error('Uploaded bytes differ')
  }
  // One conditional Firestore commit; no existing body, author, timestamp or child document is replaced.
  await io.commit(plan.writes)
  return { project: plan.project, planSha256, objectsVerified: plan.media.length, documentWrites: plan.writes.length, originalsDeleted: 0 }
}

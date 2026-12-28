import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyzeStaging, markdown, REQUIRED_APPROVAL } from './device-import.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const prepared = path.join(root, '_import-local/ambony-2026-05/prepared')
const stagingV2Path = path.join(prepared, 'import-local-v2.json')
const photosV2Path = path.join(prepared, 'photo-upload-plan-v2.json')
const stagingV3Path = path.join(prepared, 'import-local-v3.json')
const photosV3Path = path.join(prepared, 'photo-upload-plan-v3.json')
// Full, explicitly approved preparation scope. No inspection/issue documents.
const deferred = new Set()

const staging = JSON.parse(await fs.readFile(stagingV2Path, 'utf8'))
const photoPlan = JSON.parse(await fs.readFile(photosV2Path, 'utf8'))

const stagedDevices = staging.stagedDevices.map(device => ({
  ...device,
  ...(['ambona-33', 'ambona-34'].includes(device.sourceId) ? {
    conditionScore: device.sourceId === 'ambona-33' ? 5 : null,
    conditionLabel: device.sourceId === 'ambona-34' ? '4+' : null,
    proposedStatus: 'do_ustalenia', approvedForUse: false,
    statusMappingApproved: true,
  } : {}),
  includeInFirstImport: !deferred.has(device.sourceId),
  deferredReason: deferred.has(device.sourceId)
    ? 'status i ocena wymagają uzupełnienia; urządzenie pozostaje poza pierwszym importem'
    : null,
}))

const currentModelTemplates = staging.currentModelTemplates.map(template => {
  const include = !deferred.has(template.sourceId)
  return {
    ...template,
    executable: include,
    blockedBy: include ? [] : [
      'Status urządzenia do ustalenia.',
      'Ocena urządzenia do ustalenia.',
      'Urządzenie pominięte w pierwszym imporcie.',
    ],
    includeInspection: false,
    inspection: null,
    includeIssues: false,
    issues: [],
    device: {
      ...template.device,
      data: {
        ...template.device.data,
        ...(['ambona-33', 'ambona-34'].includes(template.sourceId) ? {
          conditionScore: template.sourceId === 'ambona-33' ? 5 : null,
          conditionLabel: template.sourceId === 'ambona-34' ? '4+' : null,
          status: 'do_ustalenia', approvedForUse: false,
        } : {}),
        latestInspectionAt: null,
        latestInspectionId: null,
        openIssuesCount: 0,
      },
    },
    operationCollections: include ? ['devices', 'media'] : [],
  }
})

const items = photoPlan.items.map(item => {
  const excludedFromFirstImport = item.excludedFromImport === true || deferred.has(item.deviceId)
  return {
    ...item,
    excludedFromFirstImport,
    firstImportExclusionReason: item.excludedFromImport === true
      ? item.exclusionReason
      : deferred.has(item.deviceId)
        ? 'urządzenie 33/34 odłożone do uzupełnienia statusu i oceny'
        : null,
    uploadAllowed: !excludedFromFirstImport,
    proposedObjectPath: item.proposedObjectPath ?? `devices/${item.deviceId}/inventory-2026-05-09/${item.sha256}${path.extname(item.path)}`,
    primary: !excludedFromFirstImport && (item.primary === true || (item.origin === 'repository' && item.path.endsWith('-01.webp'))),
    primaryDecision: !excludedFromFirstImport ? item.primaryDecision : null,
    mediaTemplate: item.mediaTemplate ? {
      ...item.mediaTemplate,
      relatedType: 'device',
      relatedId: null,
    } : item.mediaTemplate,
  }
})

const stagingV3 = {
  ...staging,
  format: 'nemrod40-device-import-staging-v3',
  mode: 'first-import-plan-v3',
  applyRequiresApproval: REQUIRED_APPROVAL,
  productionWritesAllowed: true,
  firstImportCollections: ['devices', 'media'],
  excludedCollections: ['inspections', 'issues'],
  identityIndexPolicy: 'zaufane przygotowanie i weryfikacja pełnego indeksu przed urządzeniami; dry-run bez zapisów; aktywacja dopiero po zatwierdzeniu zakresu',
  currentModelTemplates,
  stagedDevices,
}

const photoPlanV3 = {
  ...photoPlan,
  format: 'nemrod40-photo-upload-plan-v3',
  mode: 'first-import-plan-v3',
  approvalRequired: REQUIRED_APPROVAL,
  uploads: items.filter(item => item.uploadAllowed).map(item => item.path),
  items,
}

await fs.writeFile(stagingV3Path, `${JSON.stringify(stagingV3, null, 2)}\n`)
await fs.writeFile(photosV3Path, `${JSON.stringify(photoPlanV3, null, 2)}\n`)
// Existing production identity comes from the reviewed snapshot; the final
// production preflight must revalidate it. This preparation performs no network IO.
const previous = JSON.parse(await fs.readFile(path.join(prepared, 'PLAN-IMPORTU-V3.json'), 'utf8'))
const existing = previous.indexPlan.entries.filter(entry => entry.source === 'existing').map(entry => ({ id: entry.deviceId, type: entry.type, number: entry.sourceNumber }))
const report = await analyzeStaging({ root, staging: stagingV3, photoPlan: photoPlanV3, production: {
  project: 'nemrod40pl', bucket: 'nemrod40pl.firebasestorage.app', devices: existing,
  deviceNumbers: [], objects: [], identityIndexExists: false, identityIndexReady: false,
} })
await fs.writeFile(path.join(prepared, 'PLAN-IMPORTU-V3.json'), JSON.stringify(report, null, 2) + '\n')
await fs.writeFile(path.join(prepared, 'PLAN-IMPORTU-V3.md'), markdown(report) + '\n')
await fs.writeFile(path.join(prepared, 'INDEKS-NUMEROW-V3.json'), JSON.stringify(report.indexPlan.manifest, null, 2) + '\n')
console.log(JSON.stringify({
  staging: path.relative(root, stagingV3Path).replaceAll('\\', '/'),
  photos: path.relative(root, photosV3Path).replaceAll('\\', '/'),
  devicesInFirstImport: stagedDevices.filter(device => device.includeInFirstImport).length,
  deferredDevices: stagedDevices.filter(device => !device.includeInFirstImport).map(device => device.sourceId),
  storageUploads: items.filter(item => item.uploadAllowed).length,
  mediaDocuments: items.filter(item => !item.excludedFromFirstImport).length,
  inspections: 0,
  issues: 0,
}, null, 2))

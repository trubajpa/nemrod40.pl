import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const prepared = path.join(root, '_import-local/ambony-2026-05/prepared')
const sourceStagingPath = path.join(prepared, 'import-local.json')
const sourcePhotosPath = path.join(prepared, 'photo-upload-plan.json')
const targetStagingPath = path.join(prepared, 'import-local-v2.json')
const targetPhotosPath = path.join(prepared, 'photo-upload-plan-v2.json')
const approval = 'POTWIERDZAM IMPORT ZGODNIE Z RAPORTEM DRY-RUN-IMPORTU-V2'
const inspectionTimestamp = '2026-05-08T22:00:00.000Z'
const validStatuses = new Set(['sprawne', 'wymaga_naprawy', 'wylaczone', 'archiwalne'])

const temporarySources = [
  'ambona-5', 'ambona-6', 'ambona-7', 'ambona-8', 'ambona-9',
  'ambona-brak-numeru-01', 'ambona-brak-numeru-02', 'ambona-brak-numeru-03',
  'ambona-brak-numeru-04', 'ambona-brak-numeru-05', 'urzadzenie-brak-numeru-01',
  'zwyzka-brak-numeru-01',
]
const temporaryNumbers = new Map(temporarySources.map((sourceId, index) => [sourceId, String(1001 + index)]))
const clone = value => structuredClone(value)
const timestamp = iso => ({ $firestore: 'Timestamp', iso })
const serverTimestamp = () => ({ $firestore: 'serverTimestamp' })
const binding = name => ({ $bind: name })

function makeTemplate(device) {
  const id = device.proposedDocumentId
  const score = typeof device.conditionScore === 'number' ? device.conditionScore : null
  const status = validStatuses.has(device.proposedStatus) ? device.proposedStatus : null
  const recommendations = Array.isArray(device.repairs) ? device.repairs : []
  const location = Array.isArray(device.location)
    ? { $firestore: 'GeoPoint', latitude: device.location[0], longitude: device.location[1] }
    : null
  const deviceData = {
    number: String(device.number),
    name: device.source?.nazwa || `${device.type} ${device.number}`,
    type: device.type,
    districtNumber: null,
    active: status !== 'archiwalne',
    archived: status === 'archiwalne',
    location,
    googleMaps: device.googleMaps,
    gpsStatus: device.gpsStatus,
    guardianUid: null,
    guardianName: device.guardian || 'do ustalenia',
    rewir: device.rewir || 'do ustalenia',
    description: device.description || 'do ustalenia',
    defects: Array.isArray(device.defects) ? device.defects : [],
    recommendations,
    numberNeedsVerification: device.numberTemporary === true,
    status,
    sourceStatus: device.sourceStatus || 'do ustalenia',
    conditionScore: score,
    conditionLabel: device.conditionLabel || null,
    inspectionDate: timestamp(inspectionTimestamp),
    inventoryUpdatedAt: null,
    latestInspectionAt: timestamp(inspectionTimestamp),
    latestInspectionId: 'inwentaryzacja-2026-05-09',
    currentPhotoId: null,
    openIssuesCount: recommendations.length,
    createdAt: serverTimestamp(), createdBy: binding('authenticatedImportUid'),
    updatedAt: serverTimestamp(), updatedBy: binding('authenticatedImportUid'), version: 1,
  }
  const inspection = {
    inspectionDate: timestamp(inspectionTimestamp),
    inspectorUid: null,
    inspectorName: 'nieustalony',
    conditionScore: score,
    conditionLabel: device.conditionLabel || null,
    statusAfterInspection: status,
    sourceStatus: device.sourceStatus || 'do ustalenia',
    description: device.description || 'do ustalenia',
    recommendations,
    approvedForUse: null,
    nextInspectionDate: null,
    createdAt: serverTimestamp(), createdBy: binding('authenticatedImportUid'), locked: true,
  }
  const issues = recommendations.map((description, index) => ({
    documentPath: `devices/${id}/issues/inwentaryzacja-2026-05-09-${String(index + 1).padStart(2, '0')}`,
    data: {
      title: `Prace z inwentaryzacji — ${device.sourceId} (${index + 1})`, description,
      priority: device.priority || 'do ustalenia', status: 'zgloszona', sourceType: 'inspection',
      sourceId: 'inwentaryzacja-2026-05-09', assignedUid: null, assignedName: null,
      dueDate: null, resolvedAt: null, resolvedByRepairId: null,
      createdAt: serverTimestamp(), createdBy: binding('authenticatedImportUid'),
      updatedAt: serverTimestamp(), updatedBy: binding('authenticatedImportUid'),
    },
  }))
  const blockedBy = []
  if (!status) blockedBy.push('Status urządzenia do ustalenia; obecny model Firestore wymaga wartości ze słownika.')
  if (score === null) blockedBy.push('Ocena oględzin do ustalenia; reguły wymagają liczbowej oceny oględzin.')
  blockedBy.push('Autor historycznych oględzin jest nieustalony; reguły wymagają inspectorUid bieżącego administratora.')
  return {
    sourceId: device.sourceId,
    executable: blockedBy.length === 1 && score !== null && status !== null,
    blockedBy,
    device: { documentPath: `devices/${id}`, data: deviceData },
    inspection: { documentPath: `devices/${id}/inspections/inwentaryzacja-2026-05-09`, data: inspection },
    issues,
  }
}

async function main() {
  const staging = JSON.parse(await fs.readFile(sourceStagingPath, 'utf8'))
  const photoPlan = JSON.parse(await fs.readFile(sourcePhotosPath, 'utf8'))
  const devices = staging.stagedDevices.map(source => {
    const device = clone(source)
    const temporaryNumber = temporaryNumbers.get(device.sourceId)
    device.sourceNumberConfirmed = device.numberConfirmed === true
    if (temporaryNumber) {
      device.originalNumber = device.number
      device.number = temporaryNumber
      device.proposedDocumentId = `${device.type}-${temporaryNumber}`
      device.numberConfirmed = true
      device.numberTemporary = true
      device.numberStatus = 'tymczasowy — wymaga późniejszej zmiany'
    } else {
      device.numberTemporary = false
      device.numberStatus = 'potwierdzony ze źródła'
    }
    device.guardian = device.guardian || 'do ustalenia'
    device.rewir = device.rewir || 'do ustalenia'
    device.description = device.description || 'do ustalenia'
    device.defects = Array.isArray(device.defects) ? device.defects : []
    if (Array.isArray(device.location)) {
      device.googleMaps = `https://maps.google.com/?q=${device.location[0]},${device.location[1]}`
      device.gpsStatus = 'GPS ze źródła'
    } else {
      device.location = null
      device.googleMaps = null
      device.gpsStatus = 'GPS do ustalenia'
    }
    device.inspectionDate = '2026-05-09'
    device.inspectionAuthor = { uid: null, name: 'nieustalony', status: 'autor do ustalenia' }
    device.decisionNotes = [...(device.missing || []), ...(device.decisions || [])]
    device.missing = []
    device.decisions = []
    device.modelBlockers = []
    device.globalBlockers = []
    device.statusMappingApproved = validStatuses.has(device.proposedStatus)
    device.readiness = validStatuses.has(device.proposedStatus) && typeof device.conditionScore === 'number'
      ? 'przygotowane-do-akceptacji-raportu'
      : 'braki-do-ustalenia'
    return device
  })
  const deviceBySource = new Map(devices.map(device => [device.sourceId, device]))
  const hashCounts = new Map()
  for (const item of photoPlan.items) hashCounts.set(item.sha256, (hashCounts.get(item.sha256) || 0) + 1)
  const items = photoPlan.items.map(source => {
    const item = clone(source)
    const duplicate = hashCounts.get(item.sha256) > 1
    const unassigned = !item.deviceId
    item.excludedFromImport = duplicate || unassigned
    item.exclusionReason = duplicate ? 'duplikat SHA-256 — poza importem' : unassigned ? 'brak przypisania — poza importem' : null
    item.primary = false
    item.primaryDecision = null
    if (!item.excludedFromImport) {
      const device = deviceBySource.get(item.deviceId)
      if (!device) throw new Error(`Brak urządzenia dla zdjęcia ${item.path}`)
      const extension = path.extname(item.path).toLowerCase() || '.jpg'
      item.proposedObjectPath = item.origin === 'repository' ? null : `devices/${device.proposedDocumentId}/inventory-2026-05-09/${item.sha256}${extension}`
      item.proposedDocumentPath = `devices/${device.proposedDocumentId}/media/${item.mediaDocumentId}`
      item.uploadAllowed = item.origin !== 'repository'
      item.providerDecision = item.origin === 'repository'
        ? 'istniejący statyczny plik repozytorium; bez uploadu'
        : 'Storage skonfigurowany; upload dopiero po zatwierdzeniu raportu'
    } else {
      item.uploadAllowed = false
    }
    return item
  })
  for (const device of devices) {
    const candidates = items.filter(item => item.deviceId === device.sourceId && !item.excludedFromImport).sort((a, b) => a.path.localeCompare(b.path))
    if (candidates[0]) {
      candidates[0].primary = true
      candidates[0].primaryDecision = 'proposal'
    }
  }
  const templates = devices.map(makeTemplate)
  const stagingV2 = {
    ...staging,
    format: 'nemrod40-device-import-staging-v2',
    mode: 'prepared-v2',
    productionWritesAllowed: true,
    applyRequiresApproval: approval,
    inspectionDate: '2026-05-09',
    historicalInspectionAuthorPolicy: 'nieustalony, jeśli źródło nie wskazuje autora',
    identityIndexPolicy: 'pozostaje false; importer nie zmienia indeksu',
    readyDocumentOperations: [],
    currentModelTemplates: templates,
    stagedDevices: devices,
    globalDecisions: [
      'Numery 1001–1012 są propozycjami tymczasowymi i wymagają późniejszej zmiany.',
      'Zdjęcia główne są propozycjami wymagającymi zatwierdzenia raportu V2.',
      'Duplikaty i zdjęcia nieprzypisane pozostają poza importem.',
    ],
  }
  const photoPlanV2 = {
    ...photoPlan,
    format: 'nemrod40-photo-upload-plan-v2',
    mode: 'prepared-v2',
    approvalRequired: approval,
    uploads: items.filter(item => item.uploadAllowed).map(item => item.path),
    items,
  }
  await fs.writeFile(targetStagingPath, `${JSON.stringify(stagingV2, null, 2)}\n`)
  await fs.writeFile(targetPhotosPath, `${JSON.stringify(photoPlanV2, null, 2)}\n`)
  console.log(JSON.stringify({
    staging: path.relative(root, targetStagingPath).replaceAll('\\', '/'),
    photos: path.relative(root, targetPhotosPath).replaceAll('\\', '/'),
    devices: devices.length,
    temporaryNumbers: devices.filter(device => device.numberTemporary).length,
    gps: devices.filter(device => device.location).length,
    photosIncluded: items.filter(item => item.deviceId && !item.excludedFromImport).length,
    photosExcluded: items.filter(item => item.excludedFromImport).length,
    primaryProposals: items.filter(item => item.primary).length,
  }, null, 2))
}

await main()

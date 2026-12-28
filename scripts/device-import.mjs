import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

export const REQUIRED_APPROVAL = 'POTWIERDZAM IMPORT 21 URZĄDZEŃ I 106 ZDJĘĆ V3'
const allowedTypes = new Set(['ambona', 'zwyzka', 'pasnik', 'inne'])
const allowedStatuses = new Set(['sprawne', 'wymaga_naprawy', 'wylaczone', 'archiwalne', 'do_ustalenia'])
const sourceRoot = '_import-local/ambony-2026-05'
const defaults = {
  staging: `${sourceRoot}/prepared/import-local-v3.json`,
  photos: `${sourceRoot}/prepared/photo-upload-plan-v3.json`,
  report: `${sourceRoot}/prepared/PLAN-IMPORTU-V3.json`,
  markdown: `${sourceRoot}/prepared/PLAN-IMPORTU-V3.md`,
  log: `${sourceRoot}/prepared/import-operations.ndjson`,
  checkpoint: `${sourceRoot}/prepared/import-checkpoint.json`,
}

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const inside = (parent, child) => {
  const relative = path.relative(parent, child)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}
const display = value => value === null || value === undefined || value === '' ? 'do ustalenia' : value
const unique = values => [...new Set(values.filter(Boolean))]

export function resolvePhotoPath(root, item) {
  const candidate = item.origin === 'repository'
    ? path.resolve(root, item.path)
    : path.resolve(root, sourceRoot, 'work/extracted/nemrod40-urzadzenia', item.path)
  if (!inside(root, candidate)) throw new Error(`Photo outside workspace: ${item.path}`)
  return candidate
}

export async function fileHashes(file) {
  const bytes = await fs.readFile(file)
  return {
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    md5: createHash('md5').update(bytes).digest('base64'),
  }
}

function expectedMaps(location) {
  return Array.isArray(location) && location.length === 2
    ? `https://maps.google.com/?q=${location[0]},${location[1]}`
    : null
}

function identity(device) {
  if (!device.proposedDocumentId || !device.numberConfirmed) return null
  const number = String(device.number).trim().toUpperCase()
  return { id: device.proposedDocumentId, type: device.type, number, key: `${device.type}-${number.toLowerCase()}` }
}

function detectSecrets(value) {
  const text = JSON.stringify(value)
  const patterns = [
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    /AIza[0-9A-Za-z_-]{30,}/,
    /(?:refresh_token|client_secret|private_key)\s*["':=]+\s*["'][^"']+/i,
  ]
  return patterns.filter(pattern => pattern.test(text)).map(pattern => pattern.source)
}

export async function analyzeStaging({ root, staging, photoPlan, production }) {
  const devices = staging.stagedDevices ?? []
  const photoItems = photoPlan.items ?? []
  const importPhotoItems = photoItems.filter(item => item.excludedFromImport !== true && item.excludedFromFirstImport !== true)
  const templates = new Map((staging.currentModelTemplates ?? []).map(item => [item.sourceId, item]))
  const errors = [], warnings = []
  if (devices.length !== 21) errors.push(`Oczekiwano 21 urządzeń, znaleziono ${devices.length}.`)
  if (staging.productionWritesAllowed !== true) errors.push('Staging ma productionWritesAllowed=false.')
  if (staging.mode === 'review-only') errors.push('Staging pozostaje w trybie review-only.')
  if (photoPlan.mode === 'plan-only') errors.push('Plan zdjęć pozostaje w trybie plan-only.')
  const expectedUploads = importPhotoItems.filter(item => item.uploadAllowed === true)
  if ((photoPlan.uploads ?? []).length !== expectedUploads.length) errors.push('Wykonywalna lista uploads nie obejmuje wszystkich plików przeznaczonych do Storage.')
  if (production.identityIndexReady !== true) warnings.push(production.identityIndexExists === false ? 'identityIndex: brak dokumentu; wymagane przygotowanie i weryfikacja zaufanego indeksu przed urządzeniami.' : 'identityIndex: ready:false lub brak pola ready; wymagane przygotowanie i weryfikacja indeksu.')
  if ([...templates.values()].some(template => template.includeInspection === true && template.inspection?.data?.inspectorUid == null)) errors.push("PERMISSION_DENIED: reguła tworzenia inspections wymaga inspectorUid == request.auth.uid; historyczne oględziny muszą pozostać poza pierwszym importem.")
  for (const match of detectSecrets({ staging, photoPlan })) errors.push(`W danych wejściowych wykryto możliwy sekret: ${match}`)

  const localPhotos = []
  for (const item of photoItems) {
    const file = resolvePhotoPath(root, item)
    let actual
    try { actual = await fileHashes(file) } catch { errors.push(`Brak pliku zdjęcia: ${item.path}`); continue }
    if (actual.sha256 !== item.sha256 || actual.bytes !== item.bytes) errors.push(`Niezgodny plik lub SHA-256: ${item.path}`)
    localPhotos.push({ ...item, sourceFile: path.relative(root, file).replaceAll('\\', '/'), actualMd5: actual.md5 })
  }

  const identities = devices.map(identity).filter(Boolean)
  const duplicateIds = identities.filter((item, index) => identities.findIndex(other => other.id === item.id) !== index)
  const duplicateKeys = identities.filter((item, index) => identities.findIndex(other => other.key === item.key) !== index)
  if (duplicateIds.length) errors.push(`Powtórzone ID w stagingu: ${unique(duplicateIds.map(x => x.id)).join(', ')}`)
  if (duplicateKeys.length) errors.push(`Powtórzone typ+numer w stagingu: ${unique(duplicateKeys.map(x => x.key)).join(', ')}`)

  const existingDevices = production.devices ?? []
  const existingNumbers = production.deviceNumbers ?? []
  const existingObjects = production.objects ?? []
  const collisions = []
  for (const item of identities) {
    if (existingDevices.some(row => row.id === item.id)) collisions.push(`Istnieje dokument devices/${item.id}.`)
    const sameIdentity = existingDevices.find(row => row.type === item.type && String(row.number).trim().toUpperCase() === item.number)
    if (sameIdentity) collisions.push(`Typ i numer ${item.type} ${item.number} istnieje jako devices/${sameIdentity.id}.`)
    const reservation = existingNumbers.find(row => row.id === item.key)
    if (reservation) collisions.push(`Istnieje rezerwacja deviceNumbers/${item.key} dla ${reservation.deviceId ?? 'nieznanego ID'}.`)
  }
  if (collisions.length) errors.push(...collisions)

  const rows = devices.map(device => {
    const id = identity(device)
    const expected = expectedMaps(device.location)
    const template = templates.get(device.sourceId)
    const stagedPhotos = localPhotos.filter(photo => photo.excludedFromImport !== true && (photo.deviceId === device.sourceId || (id && photo.deviceId === id.id)))
    const photos = stagedPhotos.filter(photo => photo.excludedFromFirstImport !== true)
    const primary = photos.filter(photo => photo.primary === true)
    const blockers = [
      ...(device.missing ?? []), ...(device.modelBlockers ?? []), ...(device.globalBlockers ?? []), ...(device.decisions ?? []),
    ]
    if (!id) blockers.push('Brak potwierdzonego numeru i docelowego ID.')
    if (!allowedTypes.has(device.type)) blockers.push(`Nieobsługiwany typ: ${device.type}`)
    if (id && id.id !== id.key) blockers.push(`ID ${id.id} nie odpowiada typowi i numerowi (${id.key}).`)
    if (id && !/^[0-9][A-Z0-9-]{0,31}$/.test(id.number)) blockers.push(`Nieprawidłowy numer: ${id.number}`)
    if (expected !== (device.googleMaps === 'do ustalenia' ? null : device.googleMaps)) blockers.push('Link Google Maps nie odpowiada współrzędnym.')
    if (Array.isArray(device.location) && (device.location.length !== 2 || Math.abs(device.location[0]) > 90 || Math.abs(device.location[1]) > 180)) blockers.push('Nieprawidłowe współrzędne GPS.')
    if (!device.proposedStatus) blockers.push('Status urządzenia: do ustalenia.')
    if (device.proposedStatus && !allowedStatuses.has(device.proposedStatus)) blockers.push(`Nieprawidłowy status: ${device.proposedStatus}`)
    if (device.conditionScore != null && device.conditionScore !== 'do ustalenia' && (typeof device.conditionScore !== 'number' || device.conditionScore < 0 || device.conditionScore > 5 || device.conditionScore * 2 % 1)) blockers.push('Nieprawidłowa ocena urządzenia.')
    if (device.proposedStatus === 'do_ustalenia' && template?.device.data.approvedForUse !== false) blockers.push('Status do_ustalenia wymaga approvedForUse:false.')
    if (!device.statusMappingApproved) blockers.push('Mapowanie statusu nie zostało zatwierdzone.')
    if (device.includeInFirstImport !== false && !template?.executable) blockers.push('Brak wykonywalnego szablonu dokumentów Firestore.')
    if (photos.some(photo => photo.uploadAllowed !== true && photo.origin !== 'repository')) blockers.push('Co najmniej jedno zdjęcie nie ma zgody uploadAllowed=true.')
    if (photos.length && primary.length !== 1) blockers.push(`Wymagane jedno zdjęcie główne; wskazano ${primary.length}.`)
    for (const photo of photos.filter(photo => photo.uploadAllowed === true)) {
      if (!photo.proposedObjectPath?.startsWith(`devices/${id?.id}/`)) blockers.push(`Nieprawidłowa ścieżka Storage: ${photo.path}`)
      if (existingObjects.some(object => object.name === photo.proposedObjectPath)) blockers.push(`Obiekt Storage już istnieje: ${photo.proposedObjectPath}`)
    }
    return {
      sourceId: device.sourceId,
      id: id?.id ?? null,
      type: device.type,
      number: id?.number ?? 'do ustalenia',
      numberTemporary: device.numberTemporary === true,
      includeInFirstImport: device.includeInFirstImport !== false,
      guardian: display(device.guardian),
      rewir: display(device.rewir),
      location: Array.isArray(device.location) ? device.location : null,
      googleMaps: expected,
      gpsStatus: device.gpsStatus ?? (expected ? 'GPS ze źródła' : 'GPS do ustalenia'),
      conditionScore: typeof device.conditionScore === 'number' ? device.conditionScore : null,
      conditionLabel: device.conditionLabel ?? null,
      sourceStatus: device.sourceStatus ?? 'do ustalenia',
      proposedStatus: device.proposedStatus ?? null,
      description: device.description ?? '',
      defects: device.defects ?? [],
      recommendations: device.repairs ?? [],
      photoCount: photos.length,
      stagedPhotoCount: stagedPhotos.length,
      primaryPhoto: primary[0]?.path ?? null,
      primaryPhotoProposal: primary[0]?.primaryDecision === 'proposal',
      photoStatuses: Object.fromEntries([...new Set(photos.map(photo => photo.state ?? 'do ustalenia'))].map(status => [status, photos.filter(photo => (photo.state ?? 'do ustalenia') === status).length])),
      blockers: unique(blockers),
      template: template ?? null,
      photos,
    }
  })

  const unassignedPhotos = localPhotos.filter(photo => !photo.deviceId)
  if (unassignedPhotos.length) warnings.push(`${unassignedPhotos.length} zdjęcia nie są przypisane do urządzenia.`)
  const duplicatePhotoHashes = [...new Set(localPhotos.map(photo => photo.sha256))]
    .map(sha256 => localPhotos.filter(photo => photo.sha256 === sha256))
    .filter(group => group.length > 1)
    .map(group => ({ sha256: group[0].sha256, paths: group.map(photo => photo.path) }))

  const indexEntries = [
    ...existingDevices.map(device => ({ key: `${device.type}-${String(device.number).trim().toLowerCase()}`, deviceId: device.id, type: device.type, number: String(device.number).trim().toUpperCase(), sourceNumber: device.number, source: 'existing', temporary: false })),
    ...rows.map(row => ({ key: `${row.type}-${String(row.number).trim().toLowerCase()}`, deviceId: row.id, type: row.type, number: String(row.number).trim().toUpperCase(), sourceNumber: row.number, source: 'planned', temporary: row.numberTemporary })),
  ].sort((a, b) => a.key.localeCompare(b.key))
  const indexConflicts = []
  for (const [position, entry] of indexEntries.entries()) {
    const sameKey = indexEntries.findIndex(other => other.key === entry.key)
    const sameId = indexEntries.findIndex(other => other.deviceId === entry.deviceId)
    if (sameKey !== position) indexConflicts.push(`Kolizja klucza indeksu ${entry.key}: ${indexEntries[sameKey].deviceId} / ${entry.deviceId}.`)
    if (sameId !== position) indexConflicts.push(`Powtórzone deviceId w indeksie: ${entry.deviceId}.`)
    const reservation = existingNumbers.find(row => row.id === entry.key)
    if (reservation && (reservation.deviceId !== entry.deviceId || reservation.type !== entry.type || String(reservation.number) !== entry.number)) indexConflicts.push(`Sprzeczna rezerwacja deviceNumbers/${entry.key}.`)
  }
  errors.push(...unique(indexConflicts))
  const indexManifestEntries = indexEntries.map(({ key, deviceId, type, number, sourceNumber }) => ({ key, deviceId, type, number, sourceNumber }))
  const indexPlan = {
    schema: 1,
    project: production.project,
    entries: indexEntries,
    digest: digest(indexManifestEntries),
    manifest: { schema: 1, project: production.project, entries: indexManifestEntries, digest: digest(indexManifestEntries) },
    existingReservationCount: existingNumbers.length,
    createOperations: indexEntries.filter(entry => !existingNumbers.some(row => row.id === entry.key)).map(entry => ({ operation: 'create-if-absent', documentPath: `deviceNumbers/${entry.key}`, data: { deviceId: entry.deviceId, type: entry.type, number: entry.number } })),
    conflicts: unique(indexConflicts),
    identityIndexReadyBefore: production.identityIndexReady === true,
    dryRunWrites: [],
    futureIndexApply: {
      buildMarker: { operation: 'create-or-update-with-precondition', documentPath: 'deviceRegistry/identityIndex', data: { ready: false, buildId: digest(indexManifestEntries), operator: '<operator>', startedAt: '<server-time>' } },
      reservations: indexEntries.filter(entry => !existingNumbers.some(row => row.id === entry.key)).map(entry => ({ operation: 'create-if-absent', documentPath: `deviceNumbers/${entry.key}`, data: { deviceId: entry.deviceId, type: entry.type, number: entry.number } })),
      verification: ['ponowny odczyt istniejących i 21 planowanych tożsamości', 'ponowny odczyt wszystkich deviceNumbers', 'porównanie liczby wpisów i SHA-256 manifestu'],
      setReadyTrue: true,
    },
  }
  const firstImportOperations = rows.filter(row => row.includeInFirstImport).map(row => ({
    sourceId: row.sourceId,
    deviceId: row.id,
    deviceDocument: `devices/${row.id}`,
    storageUploads: row.photos.filter(photo => photo.uploadAllowed === true).map(photo => photo.proposedObjectPath),
    mediaDocuments: row.photos.map(photo => `devices/${row.id}/media/${photo.mediaDocumentId}`),
    inspections: [],
    issues: [],
  }))
  const summary = {
    deviceCount: rows.length,
    types: Object.fromEntries([...allowedTypes].map(type => [type, rows.filter(row => row.type === type).length])),
    photoReferences: rows.reduce((sum, row) => sum + row.photoCount, 0),
    distinctPhotoFiles: new Set(rows.flatMap(row => row.photos.map(photo => photo.sha256))).size,
    excludedPhotoFiles: localPhotos.filter(photo => photo.excludedFromImport === true).length,
    deferredPhotoFiles: localPhotos.filter(photo => photo.excludedFromFirstImport === true && photo.excludedFromImport !== true).length,
    unassignedPhotos: unassignedPhotos.length,
    devicesWithGps: rows.filter(row => row.location).length,
    devicesWithoutGps: rows.filter(row => !row.location).map(row => row.sourceId),
    temporaryNumbers: rows.filter(row => row.numberTemporary).map(row => ({ sourceId: row.sourceId, number: row.number, id: row.id })),
    confirmedSourceNumbers: rows.filter(row => !row.numberTemporary).map(row => ({ sourceId: row.sourceId, number: row.number, id: row.id })),
    dataReadyDevices: rows.filter(row => row.includeInFirstImport && row.id && allowedStatuses.has(row.template?.device?.data?.status) && row.primaryPhoto).map(row => row.sourceId),
    firstImportDeviceCount: rows.filter(row => row.includeInFirstImport).length,
    omittedDevices: rows.filter(row => !row.includeInFirstImport).map(row => ({ sourceId: row.sourceId, reason: row.blockers.join('; ') || 'odłożone do późniejszego etapu' })),
    firstImportStorageUploads: firstImportOperations.reduce((sum, operation) => sum + operation.storageUploads.length, 0),
    firstImportMediaDocuments: firstImportOperations.reduce((sum, operation) => sum + operation.mediaDocuments.length, 0),
    indexEntryCount: indexEntries.length,
    indexCreateOperationCount: indexPlan.createOperations.length,
    confirmedIdentities: rows.filter(row => row.id).length,
    unresolvedIdentities: rows.filter(row => !row.id).map(row => row.sourceId),
    existingDeviceCount: existingDevices.length,
    existingStorageObjects: existingObjects.length,
    identityIndexReady: production.identityIndexReady === true,
    collisionCount: collisions.length,
    blockedDeviceCount: rows.filter(row => row.includeInFirstImport && row.blockers.length).length,
  }
  const input = {
    stagingSha256: digest(staging), photoPlanSha256: digest(photoPlan),
    productionSnapshotSha256: digest({ devices: existingDevices, deviceNumbers: existingNumbers, objects: existingObjects, identityIndexReady: production.identityIndexReady === true }),
  }
  const result = {
    schema: 1, project: production.project, bucket: production.bucket, generatedAt: new Date().toISOString(),
    input, summary, errors: unique(errors), warnings, duplicatePhotoHashes, indexPlan, firstImportOperations,
    excludedPhotos: localPhotos.filter(photo => photo.excludedFromImport === true).map(photo => ({ path: photo.path, deviceId: photo.deviceId ?? null, reason: photo.exclusionReason ?? 'poza importem', sha256: photo.sha256 })),
    unassignedPhotos: unassignedPhotos.map(photo => photo.path), rows,
  }
  result.readyForApply = result.errors.length === 0 && summary.deviceCount === 21 && summary.blockedDeviceCount === 0 && summary.collisionCount === 0
  result.manifestSha256 = digest({ ...result, generatedAt: undefined, manifestSha256: undefined })
  return result
}

export function markdown(report) {
  const lines = [
    '# PLAN-IMPORTU-V3 — dry-run indeksu i pierwszego importu', '',
    `- Projekt: \`${report.project}\``, `- Bucket: \`${report.bucket}\``,
    `- Manifest SHA-256: \`${report.manifestSha256}\``,
    `- Gotowy do apply: **${report.readyForApply ? 'TAK' : 'NIE'}**`,
    `- Urządzenia: ${report.summary.deviceCount}; zdjęcia przypisane: ${report.summary.photoReferences}; unikalne pliki: ${report.summary.distinctPhotoFiles}; GPS: ${report.summary.devicesWithGps}/${report.summary.deviceCount}.`, '',
    '- Kolekcja `inspections`: **POMINIĘTA w pierwszym imporcie**.',
    '- Kolekcja `issues`: **POMINIĘTA w pierwszym imporcie**.',
    '- `deviceRegistry/identityIndex.ready`: bez zmian; dry-run nie planuje zapisu znacznika.', '',
    '## Urządzenia', '',
    '| ID źródłowe | Typ | Numer | Opiekun | Rewir | GPS / Maps | Status źródłowy → aplikacja | Ocena | Zdjęcia | Główne | Blokady |',
    '|---|---|---|---|---|---|---|---:|---:|---|---|',
    ...report.rows.map(row => `| ${row.sourceId} | ${row.type} | ${row.number}${row.numberTemporary ? ' (TYMCZASOWY)' : ''} | ${row.guardian} | ${row.rewir} | ${row.location ? `${row.location.join(', ')} · ${row.googleMaps}` : row.gpsStatus} | ${row.sourceStatus} → ${row.proposedStatus ?? 'do ustalenia'} | ${row.conditionScore ?? row.conditionLabel ?? 'do ustalenia'} | ${row.photoCount}${row.stagedPhotoCount !== row.photoCount ? ` (${row.stagedPhotoCount} w stagingu)` : ''} | ${row.primaryPhoto ?? 'pominięte'}${row.primaryPhotoProposal ? ' (propozycja)' : ''} | ${row.includeInFirstImport ? (row.blockers.join('; ') || 'brak') : `POMINIĘTE: ${row.blockers.join('; ') || 'odłożone'}`} |`),
    '', '## Dry-run pełnego indeksu numerów', '',
    `- Wpisy indeksu: ${report.indexPlan.entries.length} (${report.indexPlan.entries.filter(item => item.source === 'existing').length} istniejących + ${report.indexPlan.entries.filter(item => item.source === 'planned').length} planowanych).`,
    `- Operacje create-if-absent: ${report.indexPlan.createOperations.length}.`,
    `- Kolizje: ${report.indexPlan.conflicts.length}.`,
    `- SHA-256 indeksu: \`${report.indexPlan.digest}\`.`,
    '- Dry-run nie wykonuje żadnego zapisu.',
    '- Przyszły etap budowy indeksu utworzy/uzupełni znacznik wyłącznie z `ready:false`, następnie rezerwacje `create-if-absent` i ponowną weryfikację.',
    '- Po pełnej weryfikacji zaufany etap indeksu ustawi `ready:true`; dopiero potem powstaną urządzenia.', '',
    '| Klucz | Device ID | Źródło | Numer tymczasowy | Planowana operacja |',
    '|---|---|---|---|---|',
    ...report.indexPlan.entries.map(entry => `| ${entry.key} | ${entry.deviceId} | ${entry.source === 'existing' ? 'produkcja' : 'plan 21'} | ${entry.temporary ? 'TAK' : 'nie'} | ${report.indexPlan.createOperations.some(operation => operation.documentPath === `deviceNumbers/${entry.key}`) ? 'create-if-absent' : 'już istnieje i jest zgodne'} |`),
    '', '## Dokładne operacje pierwszego importu', '',
    `- Dokumenty devices: ${report.summary.firstImportDeviceCount}.`,
    `- Obiekty Storage: ${report.summary.firstImportStorageUploads}.`,
    `- Dokumenty media: ${report.summary.firstImportMediaDocuments}.`,
    '- Dokumenty inspections: 0.', '- Dokumenty issues: 0.',
    ...report.firstImportOperations.flatMap(operation => [
      '', `### ${operation.sourceId} → ${operation.deviceId}`, '',
      `- CREATE ${operation.deviceDocument} (warunek: nie istnieje).`,
      ...operation.storageUploads.map(item => `- UPLOAD create-only ${item}.`),
      ...operation.mediaDocuments.map(item => `- CREATE ${item} (warunek: nie istnieje).`),
    ]),
    '', '## Urządzenia pominięte w pierwszym imporcie', '', ...(report.summary.omittedDevices.length ? report.summary.omittedDevices.map(item => `- ${item.sourceId}: ${item.reason}`) : ['- brak']),
    '', '## Urządzenia przygotowane w stagingu', '', ...(report.summary.dataReadyDevices.length ? report.summary.dataReadyDevices.map(item => `- ${item}`) : ['- brak']),
    '', '## Numery potwierdzone ze źródła', '', ...report.summary.confirmedSourceNumbers.map(item => `- ${item.sourceId} → ${item.number} (${item.id})`),
    '', '## Numery tymczasowe', '', ...(report.summary.temporaryNumbers.length ? report.summary.temporaryNumbers.map(item => `- ${item.sourceId} → ${item.number} (${item.id}); wymaga późniejszej zmiany`) : ['- brak']),
    '', '## Braki GPS', '', ...(report.summary.devicesWithoutGps.length ? report.summary.devicesWithoutGps.map(item => `- ${item}: GPS do ustalenia; współrzędne i link Maps pozostają puste`) : ['- brak']),
    '', '## Proponowane zdjęcia główne', '', ...report.rows.map(row => `- ${row.sourceId}: ${row.primaryPhoto ?? 'brak propozycji'}`),
    '', '## Konflikty i zdjęcia pominięte', '',
    `- Kolizje ID, typ+numer i rezerwacji w produkcji: ${report.summary.collisionCount}.`,
    ...(report.duplicatePhotoHashes.length ? report.duplicatePhotoHashes.map(item => `- Duplikat SHA-256 ${item.sha256}: ${item.paths.join(', ')}`) : ['- Brak duplikatów.']),
    ...report.excludedPhotos.map(item => `- Pominięte: ${item.path}${item.deviceId ? ` (${item.deviceId})` : ''} — ${item.reason}`),
    ...(report.unassignedPhotos.length ? report.unassignedPhotos.map(item => `- Nieprzypisane, poza importem: ${item}`) : []),
    '', '## Błędy globalne', '', ...(report.errors.length ? report.errors.map(item => `- ${item}`) : ['- brak']),
    '', '## Opisy, usterki i zalecenia', '',
    ...report.rows.flatMap(row => [`### ${row.sourceId}`, '', `Opis: ${row.description || 'do ustalenia'}`, '', `Usterki: ${row.defects.length ? row.defects.join('; ') : 'do ustalenia'}`, '', `Zalecenia: ${row.recommendations.length ? row.recommendations.join('; ') : 'do ustalenia'}`, '']),
    '', '## Ostrzeżenia', '', ...(report.warnings.length ? report.warnings.map(item => `- ${item}`) : ['- brak']), '',
  ]
  return lines.join('\n')
}

export function decodeValue(value) {
  if ('nullValue' in value) return null
  if ('stringValue' in value) return value.stringValue
  if ('booleanValue' in value) return value.booleanValue
  if ('integerValue' in value) return Number(value.integerValue)
  if ('doubleValue' in value) return value.doubleValue
  if ('timestampValue' in value) return new Date(value.timestampValue).toISOString()
  if ('geoPointValue' in value) return [value.geoPointValue.latitude, value.geoPointValue.longitude]
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(decodeValue)
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields ?? {}).map(([key, item]) => [key, decodeValue(item)]))
  throw new Error('Unsupported Firestore value')
}
function encodeValue(value) {
  if (value === null) return { nullValue: null }
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'boolean') return { booleanValue: value }
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } }
  if (value.__timestamp) return { timestampValue: value.__timestamp }
  if (value.__geo) return { geoPointValue: { latitude: value.__geo[0], longitude: value.__geo[1] } }
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encodeValue(item)])) } }
}
function bind(value, uid, transforms, prefix = '') {
  if (Array.isArray(value)) return value.map((item, i) => bind(item, uid, transforms, `${prefix}.${i}`))
  if (!value || typeof value !== 'object') return value
  if (value.$bind) {
    if (value.$bind !== 'authenticatedImportUid') throw new Error('Unsupported import binding')
    return uid
  }
  if (value.$firestore === 'serverTimestamp') { transforms.push(prefix); return undefined }
  if (value.$firestore === 'Timestamp') return { __timestamp: value.iso }
  if (value.$firestore === 'GeoPoint') return { __geo: [value.latitude, value.longitude] }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, bind(item, uid, transforms, prefix ? `${prefix}.${key}` : key)]).filter(([, item]) => item !== undefined))
}
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value
const contentHash = value => digest(canonical(value))
const auditKeys = new Set(['createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'uploadedAt', 'uploadedBy'])

export function plannedWrites(row, report, uid) {
  if (!row.template?.executable || row.template.inspection || row.template.issues?.length || row.template.includeInspection || row.template.includeIssues) throw new Error('Import must contain devices and media only')
  const photos = row.photos
  const primary = photos.find(photo => photo.primary)
  const paths = photos.map(photo => photo.proposedObjectPath)
  const device = {
    ...row.template.device.data, guardianName: row.guardian, rewir: row.rewir === 'do ustalenia' ? null : row.rewir,
    name: row.numberTemporary ? `${row.template.device.data.name} (numer tymczasowy ${row.number})` : row.template.device.data.name,
    description: row.description, defects: row.defects, recommendations: row.recommendations,
    numberNeedsVerification: row.numberTemporary, numberTemporary: row.numberTemporary,
    numberStatus: row.numberTemporary ? 'tymczasowy' : 'potwierdzony ze źródła',
    googleMaps: row.googleMaps, photoPaths: paths, primaryPhotoPath: primary?.proposedObjectPath ?? null,
    currentPhotoId: primary?.mediaDocumentId ?? null, latestInspectionAt: null, latestInspectionId: null, openIssuesCount: 0,
  }
  const operations = [{ documentPath: `devices/${row.id}`, data: device }, ...photos.map(photo => ({
    documentPath: `devices/${row.id}/media/${photo.mediaDocumentId}`,
    data: { ...photo.mediaTemplate, path: photo.proposedObjectPath, storageProvider: 'firebase_storage',
      photoStatus: ['aktualne', 'archiwalne'].includes(photo.state) ? photo.state : null,
      relatedType: 'device', relatedId: null, isCurrent: photo === primary, replacedBy: null, hidden: false,
      sha256: photo.sha256, bytes: photo.bytes,
    },
  }))]
  return operations.map(operation => {
    const transforms = [], data = bind(operation.data, uid, transforms)
    const semantic = Object.fromEntries(Object.entries(data).filter(([key]) => !auditKeys.has(key)))
    data.importSha256 = contentHash(semantic)
    data.importManifestSha256 = report.manifestSha256
    return { update: { name: `projects/${report.project}/databases/(default)/documents/${operation.documentPath}`,
      fields: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encodeValue(value)])) },
      currentDocument: { exists: false },
      ...(transforms.length ? { updateTransforms: transforms.map(fieldPath => ({ fieldPath, setToServerValue: 'REQUEST_TIME' })) } : {}),
    }
  })
}

export class ImportError extends Error {
  constructor(code, status = null) { super(code); this.status = status }
}
// The execution adapter always uses Firebase Auth. IAM is confined to the
// trusted legacy index builder and read-only management/rules checks.
export function authImportClient({ project, bucket, idToken, firestoreHost, storageHost, fetchImpl = fetch }) {
  if (!idToken) throw new ImportError('Firebase Auth ID token required in memory')
  if (firestoreHost || storageHost) {
    if (project !== 'demo-nemrod40' || firestoreHost !== '127.0.0.1:8080' || storageHost !== '127.0.0.1:9199') throw new ImportError('Only local demo emulators allowed')
  } else if (project !== 'nemrod40pl' || bucket !== 'nemrod40pl.firebasestorage.app') throw new ImportError('Project/bucket mismatch')
  const db = `${firestoreHost ? 'http://' + firestoreHost : 'https://firestore.googleapis.com'}/v1/projects/${project}/databases/(default)/documents`
  const storage = `${storageHost ? 'http://' + storageHost : 'https://firebasestorage.googleapis.com'}/v0/b/${bucket}/o`
  async function request(url, options = {}, binary = false) {
    const scheme = url.startsWith(storage) ? 'Firebase ' : 'Bearer '
    let response
    try { response = await fetchImpl(url, { ...options, headers: { Authorization: scheme + idToken, ...options.headers }, redirect: 'error', signal: AbortSignal.timeout(30000) }) }
    catch { throw new ImportError('NETWORK_ERROR') }
    if (!response.ok) throw new ImportError(`HTTP_ERROR_${response.status}`, response.status)
    try { return binary ? Buffer.from(await response.arrayBuffer()) : await response.json() }
    catch { throw new ImportError('INVALID_RESPONSE') }
  }
  const document = document => ({ id: document.name.split('/').at(-1), data: Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, decodeValue(value)])) })
  async function get(documentPath) { try { return document(await request(db + '/' + documentPath)) } catch (error) { if (error.status === 404) return null; throw error } }
  async function all(collection) {
    const records = []; let pageToken
    do {
      const page = await request(db + '/' + collection + '?pageSize=300' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''))
      records.push(...(page.documents ?? []).map(document)); pageToken = page.nextPageToken
    } while (pageToken)
    return records
  }
  async function objects(prefix) {
    const records = []; let pageToken
    do {
      const page = await request(storage + '?prefix=' + encodeURIComponent(prefix) + '&maxResults=1000' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''))
      records.push(...(page.items ?? []).map(item => ({ name: item.name, size: Number(item.size), md5Hash: item.md5Hash, sha256: item.metadata?.sha256 }))); pageToken = page.nextPageToken
    } while (pageToken)
    return records
  }
  async function verifyPhoto(photo) {
    let bytes
    try { bytes = await request(storage + '/' + encodeURIComponent(photo.proposedObjectPath) + '?alt=media', {}, true) }
    catch (error) { if (error.status === 404) return false; throw error }
    if (bytes.length !== photo.bytes || createHash('sha256').update(bytes).digest('hex') !== photo.sha256) throw new ImportError('PHOTO_CONTENT_CONFLICT:' + photo.mediaDocumentId)
    return true
  }
  async function upload(photo, bytes) {
    // Firebase's create rule (resource == null) prevents replacing an existing
    // object, including a race between the existence read and this request.
    const boundary = 'nemrod-' + createHash('sha256').update(bytes).digest('hex')
    const metadata = JSON.stringify({ name: photo.proposedObjectPath, contentType: photo.contentType ?? (photo.path.endsWith('.webp') ? 'image/webp' : 'image/jpeg'), metadata: { sha256: photo.sha256 } })
    const contentType = photo.contentType ?? (photo.path.endsWith('.webp') ? 'image/webp' : 'image/jpeg')
    const body = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)])
    await request(storage + '?name=' + encodeURIComponent(photo.proposedObjectPath), { method: 'POST', headers: { 'X-Goog-Upload-Protocol': 'multipart', 'Content-Type': 'multipart/related; boundary=' + boundary }, body })
  }
  return { get, all, objects, verifyPhoto, upload,
    create: write => request(db + ':commit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [write] }) }),
  }
}

export function verifyImportDocument(existing, write) {
  if (!existing) return false
  const expected = Object.fromEntries(Object.entries(write.update.fields).filter(([key]) => !auditKeys.has(key)).map(([key, value]) => [key, decodeValue(value)]))
  const actual = Object.fromEntries(Object.entries(existing.data).filter(([key]) => !auditKeys.has(key)))
  if (contentHash(actual) !== contentHash(expected)) throw new ImportError('DOCUMENT_CONTENT_CONFLICT:' + existing.id)
  return true
}
export function validateImportManifest(report) {
  if (digest({ ...report, generatedAt: undefined, manifestSha256: undefined }) !== report.manifestSha256) throw new ImportError('MANIFEST_CHANGED')
  const rows = report.rows.filter(row => row.includeInFirstImport !== false)
  if (!report.readyForApply || rows.length !== 21 || rows.flatMap(row => row.photos).length !== 106 || report.summary.excludedPhotoFiles !== 4) throw new ImportError('FULL_V3_SCOPE_REQUIRED:21_devices_106_photos_4_excluded')
  if (new Set(rows.map(row => row.id)).size !== rows.length || new Set(rows.flatMap(row => row.photos.map(p => p.sha256))).size !== 106 || new Set(rows.flatMap(row => row.photos.map(p => p.proposedObjectPath))).size !== 106) throw new ImportError('DUPLICATE_IMPORT_IDENTITIES')
  for (const [id, score, label] of [['ambona-33', 5, null], ['ambona-34', null, '4+']]) {
    const row = rows.find(row => row.id === id), data = row?.template.device.data
    if (!data || data.conditionScore !== score || data.conditionLabel !== label || data.status !== 'do_ustalenia' || data.approvedForUse !== false || row.photos.length !== 4) throw new ImportError('SOURCE_33_34_MISMATCH')
  }
  return rows
}

// Read all records before any mutation. Existing objects/docs are accepted only
// after full content comparison; no checkpoint is trusted as proof of a write.
export async function inspectImport({ report, client, uid }) {
  const rows = validateImportManifest(report), counts = { devices: 0, photos: 0, media: 0 }
  const { dryRun } = await import('./device-number-index.mjs')
  const planned = rows.map(row => ({ id: row.id, data: { type: row.type, number: row.number } }))
  const index = await dryRun(client, report.project, planned)
  if (index.digest !== report.indexPlan.digest) throw new ImportError('PRODUCTION_IDENTITIES_CHANGED')
  const marker = await client.get('deviceRegistry/identityIndex')
  if (marker?.data.buildId && marker.data.buildId !== index.digest) throw new ImportError('OTHER_INDEX_BUILD')
  if (marker?.data.ready === true && marker.data.digest !== index.digest) throw new ImportError('OTHER_ACTIVE_INDEX')
  if (marker?.data.ready === true && (await client.all('deviceNumbers')).length !== index.entries.length) throw new ImportError('ACTIVE_INDEX_INCOMPLETE')
  for (const row of rows) {
    const writes = plannedWrites(row, report, uid)
    if (verifyImportDocument(await client.get(`devices/${row.id}`), writes[0])) counts.devices++
    const media = await client.all(`devices/${row.id}/media`)
    if (media.some(doc => !row.photos.some(photo => photo.mediaDocumentId === doc.id))) throw new ImportError('UNEXPECTED_MEDIA:' + row.id)
    const objects = await client.objects(`devices/${row.id}/`)
    if (objects.some(object => !row.photos.some(photo => photo.proposedObjectPath === object.name))) throw new ImportError('UNEXPECTED_PHOTO:' + row.id)
    for (const [i, photo] of row.photos.entries()) {
      if (await client.verifyPhoto(photo)) counts.photos++
      if (verifyImportDocument(media.find(doc => doc.id === photo.mediaDocumentId), writes[i + 1])) counts.media++
    }
  }
  return { rows, index, marker, counts, remaining: { devices: rows.length - counts.devices, photos: 106 - counts.photos, media: 106 - counts.media } }
}
export async function applyImport({ report, client, uid, approval, manifestSha256, root = process.cwd(), prepareIndex, afterStage = async () => {} }) {
  if (approval !== REQUIRED_APPROVAL || manifestSha256 !== report.manifestSha256) throw new ImportError('EXPLICIT_SCOPE_AND_MANIFEST_APPROVAL_REQUIRED')
  // Verify EVERY local file before creating even the index marker.
  for (const row of validateImportManifest(report)) for (const photo of row.photos) {
    const actual = await fileHashes(resolvePhotoPath(root, photo))
    if (actual.sha256 !== photo.sha256 || actual.bytes !== photo.bytes || actual.md5 !== photo.actualMd5) throw new ImportError('LOCAL_PHOTO_CHANGED')
  }
  const preview = await inspectImport({ report, client, uid })
  if (typeof prepareIndex !== 'function') throw new ImportError('TRUSTED_INDEX_BUILDER_REQUIRED')
  await prepareIndex(preview.index, preview.rows.map(row => ({ id: row.id, data: { type: row.type, number: row.number } })))
  const state = await client.get('deviceRegistry/identityIndex')
  if (!state || state.data.ready !== true || state.data.digest !== preview.index.digest) throw new ImportError(state ? 'identityIndex: ready:false or digest mismatch' : 'identityIndex: brak dokumentu')
  // Revalidate all sources/reservations after the trusted index preparation.
  const verified = await inspectImport({ report, client, uid })
  const reservations = await client.all('deviceNumbers')
  if (reservations.length !== verified.index.entries.length) throw new ImportError('INCOMPLETE_INDEX')
  for (const row of verified.rows) {
    const writes = plannedWrites(row, report, uid)
    const createOnce = async write => {
      const documentPath = write.update.name.split('/documents/')[1]
      if (verifyImportDocument(await client.get(documentPath), write)) return
      try { await client.create(write) } catch (error) {
        if (![409, 412].includes(error.status) || !verifyImportDocument(await client.get(documentPath), write)) throw error
      }
      if (!verifyImportDocument(await client.get(documentPath), write)) throw new ImportError('DOCUMENT_NOT_CREATED')
    }
    await createOnce(writes[0])
    await afterStage('device', row.id)
    for (const photo of row.photos) {
      if (!await client.verifyPhoto(photo)) {
        const bytes = await fs.readFile(resolvePhotoPath(root, photo))
        if (bytes.length !== photo.bytes || createHash('sha256').update(bytes).digest('hex') !== photo.sha256) throw new ImportError('LOCAL_PHOTO_CHANGED')
        try { await client.upload(photo, bytes) } catch (error) {
          if (![403, 409, 412].includes(error.status) || !await client.verifyPhoto(photo)) throw error
        }
      }
      if (!await client.verifyPhoto(photo)) throw new ImportError('PHOTO_NOT_CREATED')
      await afterStage('photo', photo.mediaDocumentId)
    }
    for (const write of writes.slice(1)) { await createOnce(write); await afterStage('media', write.update.name.split('/').at(-1)) }
    await afterStage('verified-device', row.id)
  }
  const final = await inspectImport({ report, client, uid })
  if (Object.values(final.remaining).some(value => value !== 0)) throw new ImportError('INCOMPLETE_IMPORT')
  return { verified: true, counts: final.counts }
}

// Read the existing CLI session without invoking CLI loggers or writing refreshed
// credentials. OAuth here is for management reads and the trusted index only.
export async function managementToken() {
  const require = createRequire(import.meta.url)
  const configPath = path.join(require('xdg-basedir').config, 'configstore', 'firebase-tools.json')
  let account
  try { account = JSON.parse(await fs.readFile(configPath, 'utf8')) } catch { throw new ImportError('CLI_SESSION_UNAVAILABLE') }
  if (account.tokens?.access_token && Date.now() < account.tokens.expires_at) return account.tokens.access_token
  const source = await fs.readFile(new URL('../node_modules/firebase-tools/lib/api.js', import.meta.url), 'utf8')
  const setting = name => source.match(new RegExp('const ' + name + ' = .*?envOverride\\("[^" ]+", "([^" ]+)"\\)'))?.[1]
  if (!account.tokens?.refresh_token || !setting('clientId') || !setting('clientSecret')) throw new ImportError('CLI_SESSION_UNAVAILABLE')
  let response
  try { response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: account.tokens.refresh_token, client_id: setting('clientId'), client_secret: setting('clientSecret') }), redirect: 'error', signal: AbortSignal.timeout(30000) }) }
  catch { throw new ImportError('MANAGEMENT_AUTH_NETWORK_ERROR') }
  if (!response.ok) throw new ImportError('MANAGEMENT_AUTH_HTTP_' + response.status)
  const result = await response.json()
  if (!result.access_token) throw new ImportError('MANAGEMENT_AUTH_INVALID_RESPONSE')
  return result.access_token
}
export async function preflightWithIdToken({ idToken }) {
  if (typeof idToken !== 'string' || !idToken) throw new ImportError('ID token required')
  const { runPreflight } = await import('./preflight-import-v3.mjs')
  return runPreflight({ idToken, persist: false })
}
export async function run(argv, root = process.cwd()) {
  const mode = argv[0], options = { ...defaults }
  const aliases = { '--staging': 'staging', '--photos': 'photos', '--report': 'report', '--markdown': 'markdown', '--project': 'project', '--bucket': 'bucket', '--confirm-project': 'confirmProject', '--approval': 'approval', '--manifest-sha256': 'manifestSha256' }
  for (let i = 1; i < argv.length; i += 2) {
    if (!aliases[argv[i]] || argv[i + 1] === undefined) throw new ImportError('UNKNOWN_ARGUMENT')
    options[aliases[argv[i]]] = argv[i + 1]
  }
  if (!['dry-run', 'apply'].includes(mode) || options.project !== 'nemrod40pl' || options.confirmProject !== options.project || options.bucket !== 'nemrod40pl.firebasestorage.app') throw new ImportError('EXPLICIT_NEMROD_PROJECT_AND_BUCKET_REQUIRED')
  const report = JSON.parse(await fs.readFile(path.resolve(root, options.report), 'utf8'))
  validateImportManifest(report)
  if (mode === 'apply' && (options.approval !== REQUIRED_APPROVAL || options.manifestSha256 !== report.manifestSha256)) throw new ImportError('EXPLICIT_SCOPE_AND_MANIFEST_APPROVAL_REQUIRED')
  const { googleLogin } = await import('./import-login-server.mjs')
  const { verifyAdministrator, loginConfig } = await import('./import-login.mjs')
  const session = {}
  try {
    session.idToken = await googleLogin(await loginConfig(), { mode: mode === 'apply' ? 'apply' : 'preflight' })
    const { uid } = await verifyAdministrator(session.idToken)
    const preflight = await preflightWithIdToken({ idToken: session.idToken })
    if (preflight.errors.length) throw new ImportError('PREFLIGHT_FAILED_NO_WRITES')
    if (mode === 'dry-run') { console.log(JSON.stringify(preflight)); return preflight }
    const client = authImportClient({ project: options.project, bucket: options.bucket, idToken: session.idToken })
    const result = await applyImport({ report, client, uid, approval: options.approval, manifestSha256: options.manifestSha256, root,
      prepareIndex: async (manifest, plannedDevices) => {
        const { indexClient, applyIndex } = await import('./device-number-index.mjs')
        const credential = {}
        try {
          credential.token = await managementToken()
          const trusted = indexClient({ project: options.project, token: credential.token, production: true, confirmProject: options.project })
          await applyIndex(trusted, manifest, { project: options.project, operator: uid, activate: true, plannedDevices })
        } finally { credential.token = undefined }
      },
    })
    console.log(JSON.stringify(result)); return result
  } finally { session.idToken = undefined }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run(process.argv.slice(2)).catch(error => {
  console.error(error instanceof ImportError ? error.message : 'Import stopped; credentials omitted. Existing data retained.'); process.exitCode = 1
})

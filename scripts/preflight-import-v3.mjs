import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileHashes, resolvePhotoPath, validateImportManifest, authImportClient, inspectImport, managementToken } from './device-import.mjs'
const project = 'nemrod40pl', bucket = 'nemrod40pl.firebasestorage.app'
const directory = '_import-local/ambony-2026-05/prepared/'
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const load = async name => JSON.parse(await fs.readFile(directory + name, 'utf8'))
export class PreflightReadError extends Error {
  constructor(code, httpStatus = null) {
    super(code)
    this.code = code
    this.httpStatus = httpStatus
  }
}

// Never include response bodies, headers, URLs or original errors in diagnostics.
export async function readOnlyJson(url, authorization, fetchImpl = fetch) {
  let response
  try {
    response = await fetchImpl(url, { method: 'GET', headers: { Authorization: authorization }, redirect: 'error', signal: AbortSignal.timeout(30000) })
  } catch (error) {
    throw new PreflightReadError(error?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR')
  }
  if (!response.ok) throw new PreflightReadError('HTTP_ERROR', response.status)
  try { return await response.json() } catch { throw new PreflightReadError('INVALID_JSON', response.status) }
}

async function indexPermissions(oauth) {
  const required = ['datastore.entities.get', 'datastore.entities.list', 'datastore.entities.create', 'datastore.entities.update', 'datastore.databases.get']
  let response
  // testIamPermissions is an inspection API; it changes no IAM policy or data.
  try { response = await fetch(`https://cloudresourcemanager.googleapis.com/v1/projects/${project}:testIamPermissions`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + oauth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissions: required }), redirect: 'error', signal: AbortSignal.timeout(30000),
  }) } catch { throw new PreflightReadError('NETWORK_ERROR') }
  if (!response.ok) throw new PreflightReadError('HTTP_ERROR', response.status)
  let data
  try { data = await response.json() } catch { throw new PreflightReadError('INVALID_JSON') }
  return { required, missing: required.filter(permission => !data.permissions?.includes(permission)) }
}

export async function runPreflight({ idToken, persist = false } = {}) {
  const result = { project, bucket, checkedAt: new Date().toISOString(), checks: {}, errors: [], productionWrites: 0, stoppedBeforeFirstWrite: true }
  let stage = 'administrator'
  function check(name, valid, detail) {
    result.checks[name] = { valid, detail }
    if (!valid) result.errors.push(name + ': ' + JSON.stringify(detail))
  }
  try {
    if (!idToken) throw new PreflightReadError('FIREBASE_AUTH_REQUIRED')
    const { verifyAdministrator } = await import('./import-login.mjs')
    const { uid } = await verifyAdministrator(idToken)
    check('administrator', true, 'active admin verified with Firebase Auth')
    stage = 'git'
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    const head = git('rev-parse', 'HEAD'), origin = git('rev-parse', 'origin/main'), remote = git('ls-remote', 'origin', 'refs/heads/main').split(/\s+/)[0]
    check('git', head === origin && head === remote, { head, origin, remote })
    stage = 'manifests'
    const [report, index, staging, photos] = await Promise.all(['PLAN-IMPORTU-V3.json', 'INDEKS-NUMEROW-V3.json', 'import-local-v3.json', 'photo-upload-plan-v3.json'].map(load))
    const rows = validateImportManifest(report)
    check('project', report.project === project && index.project === project && report.bucket === bucket, project)
    check('indexManifest', hash(index.entries) === index.digest && index.digest === report.indexPlan.digest, index.digest)
    check('stagingManifest', hash(staging) === report.input.stagingSha256 && hash(photos) === report.input.photoPlanSha256, 'staging + photos')
    check('scope', rows.length === 21 && rows.flatMap(row => row.photos).length === 106, { devices: rows.length, photos: rows.flatMap(row => row.photos).length, excluded: report.summary.excludedPhotoFiles })
    for (const row of rows) for (const photo of row.photos) {
      const actual = await fileHashes(resolvePhotoPath(process.cwd(), photo))
      if (actual.sha256 !== photo.sha256 || actual.md5 !== photo.actualMd5 || actual.bytes !== photo.bytes || actual.bytes > 10 * 1024 * 1024) throw new PreflightReadError('LOCAL_PHOTO_CHANGED')
    }
    check('localPhotos', true, 106)
    stage = 'production-data-read'
    const client = authImportClient({ project, bucket, idToken })
    const preview = await inspectImport({ report, client, uid })
    result.identityIndex = { exists: Boolean(preview.marker), ready: preview.marker?.data.ready ?? null }
    result.counts = preview.counts
    result.remaining = preview.remaining
    check('productionIndex', preview.index.digest === index.digest, { entries: preview.index.entries.length, reservations: (await client.all('deviceNumbers')).length, identityIndex: result.identityIndex })
    check('collisions', true, 'all device documents, media and object content checked; matching imports resumable')
    stage = 'deployed-rules-read'
    const oauth = await managementToken()
    for (const [service, file] of [['cloud.firestore', 'firestore.rules'], ['firebase.storage/' + bucket, 'storage.rules']]) {
      const release = await readOnlyJson(`https://firebaserules.googleapis.com/v1/projects/${project}/releases/${service}`, 'Bearer ' + oauth)
      const ruleset = await readOnlyJson('https://firebaserules.googleapis.com/v1/' + release.rulesetName, 'Bearer ' + oauth)
      const actual = ruleset.source?.files.find(item => item.name === file)?.content
      const local = await fs.readFile(file, 'utf8')
      check('deployedRules:' + file, actual?.replaceAll('\r\n', '\n') === local.replaceAll('\r\n', '\n'), release.rulesetName)
    }
    const iam = await readOnlyJson(`https://cloudresourcemanager.googleapis.com/v1/projects/${project}`, 'Bearer ' + oauth)
    check('managementProject', iam.projectId === project, iam.projectId)
    const permissions = await indexPermissions(oauth)
    check('trustedIndexPermissions', permissions.missing.length === 0, permissions)
    result.manifestSha256 = report.manifestSha256
    result.indexPreparationRequired = preview.marker?.data.ready !== true
    check('ruleEnforcedSession', true, 'ID token in memory; only GET requests against production data')
  } catch (error) {
    result.failure = { stage, code: error instanceof PreflightReadError ? error.code : 'CHECK_ERROR', httpStatus: error.httpStatus ?? error.status ?? null }
    result.errors.push(`Preflight failed at ${stage}: ${result.failure.code}${result.failure.httpStatus === null ? '' : ' HTTP ' + result.failure.httpStatus}`)
  }
  result.status = result.errors.length ? 'PREFLIGHT FAILED - NO WRITES' : 'PREFLIGHT PASSED - NO WRITES'
  if (persist) await fs.writeFile(directory + 'PREFLIGHT-WYKONANIA-V3.json', JSON.stringify(result, null, 2) + '\n')
  return result
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.error('Run npm run import:login. Firebase Auth is required; this entry point performs no writes.')
  process.exitCode = 1
}

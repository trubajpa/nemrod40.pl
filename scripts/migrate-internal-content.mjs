import { createRequire } from 'node:module'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { buildMigrationPlan, executeMigration } from './internal-content-plan.mjs'
const require = createRequire(new URL('../functions/package.json', import.meta.url))
const option = (args, name) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined

async function main() {
  const args = process.argv.slice(2), project = option(args, '--project'), apply = args.includes('--apply')
  if (!['nemrod40pl', 'demo-nemrod40'].includes(project)) throw Error('Use --project nemrod40pl or demo-nemrod40')
  const sourceRoot = path.resolve(option(args, '--source-root') ?? '.internal-media.local/source'), planFile = option(args, '--plan') ?? '.internal-media.local/plan.json'
  const manifestFile = option(args, '--manifest')
  if (manifestFile && project !== 'demo-nemrod40') throw Error('Invalid manifest override: demo project only')
  const emulator = process.env.FIRESTORE_EMULATOR_HOST
  if (emulator && (project !== 'demo-nemrod40' || emulator !== '127.0.0.1:8080' || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199')) throw Error('Invalid emulator configuration')
  if (apply && project === 'nemrod40pl' && process.env.NEMROD_APPROVED_MEDIA_MIGRATION !== '1.1.2') throw Error('Production migration requires explicit release approval')
  const cli = require('firebase-tools/lib/auth'), account = emulator ? null : cli.getProjectDefaultAccount(process.cwd())
  const accessToken = async () => emulator ? 'owner' : (await cli.getAccessToken(account.tokens.refresh_token, ['https://www.googleapis.com/auth/cloud-platform', 'https://www.googleapis.com/auth/firebase'])).access_token
  const firestore = `${emulator ? 'http://' + emulator : 'https://firestore.googleapis.com'}/v1/projects/${project}/databases/(default)/documents`
  const bucket = emulator ? project : 'nemrod40pl.firebasestorage.app'
  async function request(url, options = {}, allow404 = false) {
    const response = await fetch(url, { ...options, headers: { Authorization: 'Bearer ' + await accessToken(), ...options.headers }, redirect: 'error', signal: AbortSignal.timeout(60000) })
    if (allow404 && response.status === 404) return null
    if (!response.ok) throw Error('Migration API HTTP ' + response.status)
    return response
  }
  if (!apply) {
    const docs = []; let token
    do { const page = await (await request(firestore + '/announcements?pageSize=1000' + (token ? '&pageToken=' + encodeURIComponent(token) : ''))).json(); docs.push(...page.documents ?? []); token = page.nextPageToken } while (token)
    const manifest = JSON.parse(await readFile(manifestFile ?? new URL('./internal-media-manifest.json', import.meta.url), 'utf8'))
    const plan = buildMigrationPlan(docs, manifest, project)
    for (const file of plan.media) { const data = await readFile(path.join(sourceRoot, file.source)); const { sha256 } = await import('./internal-content-plan.mjs'); if (data.length !== file.bytes || sha256(data) !== file.sha256) throw Error('Source mismatch') }
    await writeFile(planFile, JSON.stringify(plan, null, 2))
    console.log(JSON.stringify({ mode: 'plan', project, planSha256: plan.planSha256, existingDocuments: plan.existingDocuments, newDocuments: 1, protectedCopies: plan.media.length, productionWrites: 0 }, null, 2)); return
  }
  const plan = JSON.parse(await readFile(planFile, 'utf8'))
  if (plan.project !== project) throw Error('Plan project mismatch')
  const objectUrl = name => emulator ? `http://127.0.0.1:9199/v0/b/${bucket}/o/${encodeURIComponent(name)}` : `https://storage.googleapis.com/storage/v1/b/${bucket}/o/${encodeURIComponent(name)}`
  const io = {
    readSource: name => { const resolved = path.resolve(sourceRoot, name); if (!resolved.startsWith(sourceRoot + path.sep)) throw Error('Source path escaped its root'); return readFile(resolved) },
    async checkDocuments(writes) { for (const w of writes) { const r = await request(firestore + '/' + w.update.name.split('/documents/')[1], {}, true); if (w.currentDocument.exists === false) { if (r) throw Error('Unexpected existing document') } else if (!r || (await r.json()).updateTime !== w.currentDocument.updateTime) throw Error('Stale plan; review again') } },
    async readObject(name) { const r = await request(objectUrl(name) + '?alt=media', {}, true); return r ? Buffer.from(await r.arrayBuffer()) : null },
    async checkPrivate(name) {
      const meta = await (await request(objectUrl(name))).json()
      if (meta.metadata?.firebaseStorageDownloadTokens || meta.acl?.some(a => ['allUsers', 'allAuthenticatedUsers'].includes(a.entity))) throw Error('Existing object has public access/token; review separately')
      const url = `${emulator ? 'http://127.0.0.1:9199' : 'https://firebasestorage.googleapis.com'}/v0/b/${bucket}/o/${encodeURIComponent(name)}?alt=media`
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); await r.body?.cancel()
      if (![401, 403].includes(r.status)) throw Error('Uploaded object is not anonymously denied')
    },
    async createObject(file, bytes) {
      const meta = { name: file.target, contentType: file.contentType, cacheControl: 'private,no-store' }
      const boundary = 'nemrod-media-' + file.sha256
      const body = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${file.contentType}\r\n\r\n`), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)])
      const url = `${emulator ? 'http://127.0.0.1:9199' : 'https://storage.googleapis.com'}/upload/storage/v1/b/${bucket}/o?uploadType=multipart&ifGenerationMatch=0`
      await request(url, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body })
    },
    async commit(writes) { await request(firestore + ':commit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) }) },
  }
  const result = await executeMigration(plan, io, option(args, '--approved-plan-sha'))
  await writeFile(planFile + '.receipt.json', JSON.stringify({ ...result, completedAt: new Date().toISOString() }, null, 2)); console.log(JSON.stringify(result, null, 2))
}
main().catch(error => { console.error(/^(Use |Invalid |Production migration|Source |Plan |Stale |Unexpected |Existing |Uploaded |Migration API|Unmapped |Missing |Inventory )/.test(error.message) ? error.message : 'Migration stopped; inspect the plan and receipt before retrying.'); process.exitCode = 1 })

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

const root = path.resolve(process.argv[2] ?? 'dist')
const manifest = JSON.parse(await readFile(new URL('./internal-media-manifest.json', import.meta.url), 'utf8'))
const restricted = manifest.media.filter(file => !file.source.startsWith('images/brand/'))
const hashes = new Set(restricted.map(file => file.sha256))
const failures = []
let count = 0
async function visit(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name)
    if (entry.isDirectory()) { await visit(file); continue }
    const relative = path.relative(root, file).split(path.sep).join('/'), bytes = await readFile(file)
    count++
    if (restricted.some(item => item.source === relative) || hashes.has(createHash('sha256').update(bytes).digest('hex'))) failures.push(relative)
    if (/\.(html|js|css|json|map|svg|txt)$/i.test(file) && /biesiad|inwentaryzacja urządzeń łowieckich|images\/devices\/ambona-3[34]|videos\/biesiada|internal-device-inventory/i.test(bytes.toString('utf8'))) failures.push(relative + ': restricted metadata/reference')
  }
}
await visit(root)
if (failures.length) { console.error('Restricted material in public artifact:', [...new Set(failures)].join(', ')); process.exitCode = 1 }
else console.log(`Private artifact check passed (${count} files; no restricted originals or metadata).`)

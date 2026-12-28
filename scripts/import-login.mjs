import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { googleLogin } from './import-login-server.mjs'
import { preflightWithIdToken } from './device-import.mjs'

export const PROJECT = 'nemrod40pl'
export const BUCKET = 'nemrod40pl.firebasestorage.app'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Errors crossing this boundary must never contain HTTP bodies or credentials.
export class LoginError extends Error {}
async function jsonRequest(url, options, fetchImpl) {
  try {
    const response = await fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(30000) })
    if (!response.ok) throw new LoginError(`Kontrola Firebase nie powiodła się (HTTP ${response.status}).`)
    return await response.json()
  } catch (error) {
    if (error instanceof LoginError) throw error
    throw new LoginError('Błąd połączenia lub odpowiedzi Firebase.')
  }
}

export async function verifyAdministrator(idToken, fetchImpl = fetch) {
  let claims
  try { claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8')) } catch { throw new LoginError('Nieprawidłowy ID token.') }
  if (claims.aud !== PROJECT || claims.iss !== `https://securetoken.google.com/${PROJECT}` || typeof claims.email !== 'string' || !claims.sub || !(claims.exp > Date.now() / 1000))
    throw new LoginError('ID token nie należy do nemrod40pl lub wygasł.')
  if (claims.firebase?.sign_in_provider !== 'google.com') throw new LoginError('Wymagane jest logowanie przez Google.')
  // Decoding above only binds the project. Firestore verifies signature and access.
  const data = await jsonRequest(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/authorizedUsers/${encodeURIComponent(claims.email)}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  }, fetchImpl)
  if (data.fields?.active?.booleanValue !== true || data.fields?.role?.stringValue !== 'admin')
    throw new LoginError('Konto nie jest aktywnym administratorem nemrod40pl.')
  return { administrator: true, uid: claims.sub }
}

export async function loginPreflight({ authenticate = googleLogin, fetchImpl = fetch, preflight = preflightWithIdToken, config } = {}) {
  const session = {}
  try {
    session.idToken = await authenticate(config)
    await verifyAdministrator(session.idToken, fetchImpl)
    return await preflight({ idToken: session.idToken })
  } finally {
    session.idToken = undefined
  }
}

export async function loginConfig() {
  // Public web API key from the application's checked-in config, never an .env.
  const config = await fs.readFile(path.join(root, 'src/lib/firebaseConfig.ts'), 'utf8')
  const apiKey = config.match(/apiKey:.*\?\?\s*'([^']+)'/)?.[1]
  if (!apiKey) throw new LoginError('Brak publicznego klucza API w konfiguracji aplikacji.')
  return { apiKey, projectId: PROJECT, authDomain: PROJECT + '.firebaseapp.com' }
}
async function main() {
  if (process.argv.length !== 2) throw new LoginError('Ta komenda nie przyjmuje argumentów ani trybu zapisu.')
  process.chdir(root)
  console.log('Projekt: nemrod40pl. Tylko preflight; zatrzymanie przed pierwszym zapisem danych.')
  const result = await loginPreflight({ config: await loginConfig() })
  console.log(JSON.stringify({ ...result, productionWrites: 0, stoppedBeforeFirstWrite: true }, null, 2))
  if (result.errors.length) process.exitCode = 2
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => {
  console.error(error instanceof LoginError ? error.message : 'Preflight przerwany. Nie wykonano zapisu danych produkcyjnych.')
  process.exitCode = 1
})

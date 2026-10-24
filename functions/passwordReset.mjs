import { HttpsError } from 'firebase-functions/v2/https'

export const PASSWORD_RESET_CONTINUE_URL = 'https://nemrod40.pl/logowanie'
export const PASSWORD_RESET_COOLDOWN_MS = 120_000

export function passwordResetState(user, profile) {
  if (!user.email) return 'no-email'
  if (user.disabled || profile?.active !== true || !['admin', 'member'].includes(profile.role)) return 'inactive'
  const providers = user.providerData ?? []
  if (!providers.length || providers.some(provider => provider.providerId === 'password')) return 'available'
  return providers.some(provider => provider.providerId === 'google.com') ? 'google-only' : 'other-provider'
}

// Native Firebase delivery: never request, read, return or persist an action link.
export async function sendNativePasswordReset(email, projectId, fetchImpl = fetch) {
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST
  let base, key
  if (emulator) {
    if (emulator !== '127.0.0.1:9099' || !projectId?.startsWith('demo-')) throw new HttpsError('failed-precondition', 'Nieprawidłowa konfiguracja testowej wysyłki.')
    base = `http://${emulator}/identitytoolkit.googleapis.com/v1`
    key = 'fake-emulator-key'
  } else {
    if (projectId !== 'nemrod40pl') throw new HttpsError('failed-precondition', 'Wysyłka nie jest skonfigurowana dla tego projektu.')
    base = 'https://identitytoolkit.googleapis.com/v1'
    // Public web API key, also present in src/lib/firebaseConfig.ts; not a credential.
    key = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyD8R_NWbPp-T8luTXpRm1cvZd9EWwxda0U'
  }
  try {
    const response = await fetchImpl(`${base}/accounts:sendOobCode?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-Locale': 'pl' },
      body: JSON.stringify({ requestType: 'PASSWORD_RESET', email, continueUrl: PASSWORD_RESET_CONTINUE_URL, canHandleCodeInApp: false }),
      redirect: 'error', signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) throw new Error('Delivery not confirmed')
    // Discard the response. No link or provider payload enters application logs.
    await response.body?.cancel()
  } catch {
    throw new HttpsError('unavailable', 'Nie udało się potwierdzić wysyłki. Sprawdź skrzynkę i spróbuj ponownie za 2 minuty.')
  }
}

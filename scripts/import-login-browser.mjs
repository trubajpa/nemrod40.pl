import { initializeApp, deleteApp, setLogLevel } from 'firebase/app'
import { initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth'

// No redirect fallback: the Firebase session lives only in this page's memory.
export async function transferGoogleToken(auth, nonce, { popup = signInWithPopup, logout = signOut, send = fetch } = {}) {
  const session = {}
  try {
    const provider = new GoogleAuthProvider()
    provider.setCustomParameters({ prompt: 'select_account' })
    session.credential = await popup(auth, provider)
    session.idToken = await session.credential.user.getIdToken()
    const response = await send('/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Login-Nonce': nonce },
      body: JSON.stringify({ idToken: session.idToken }), cache: 'no-store', credentials: 'omit', redirect: 'error',
    })
    if (!response.ok) throw new Error('local-transfer-failed')
  } finally {
    session.credential = null
    session.idToken = null
    await logout(auth).catch(() => {})
  }
}

async function startPage() {
  setLogLevel('silent')
  const settings = JSON.parse(document.getElementById('settings').textContent)
  history.replaceState(null, '', '/')
  const app = initializeApp(settings.config, 'local-import-preflight')
  const auth = initializeAuth(app, { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver })
  const button = document.getElementById('login'), status = document.getElementById('status')
  button.addEventListener('click', async () => {
    button.disabled = true
    status.textContent = 'Zaloguj się w oknie Google.'
    try {
      await transferGoogleToken(auth, settings.nonce)
      status.textContent = settings.mode === 'apply'
        ? 'Logowanie przekazane do zatwierdzonego importu. Wynik preflightu i wykonania pojawi się w terminalu. Możesz zamknąć tę kartę.'
        : 'Logowanie przekazane. Wynik kontroli administratora i preflight pojawi się w terminalu. Możesz zamknąć tę kartę.'
      await deleteApp(app)
    } catch (error) {
      const messages = {
        'auth/unauthorized-domain': 'Firebase nie zezwala na logowanie z localhost. Dodaj localhost w Authentication → Settings → Authorized domains i uruchom komendę ponownie.',
        'auth/popup-blocked': 'Przeglądarka zablokowała okno Google. Zezwól na wyskakujące okno i spróbuj ponownie.',
        'auth/popup-closed-by-user': 'Okno Google zostało zamknięte. Możesz spróbować ponownie.',
        'auth/operation-not-allowed': 'Logowanie Google jest wyłączone w tym projekcie Firebase.',
      }
      status.textContent = messages[error?.code] ?? 'Logowanie lub przekazanie sesji nie powiodło się. Uruchom komendę ponownie. Nie wykonano importu.'
      button.disabled = false
    }
  })
}

if (typeof document !== 'undefined') startPage().catch(() => {
  document.getElementById('status').textContent = 'Nie udało się uruchomić logowania Google. Nie wykonano importu.'
})

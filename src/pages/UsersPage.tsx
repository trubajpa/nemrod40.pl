import { useEffect, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { changeUserAccess, listUsersPage, sendUserPasswordReset, type ManagedUser, type UserChange } from '../auth/userManagement'
import './users.css'

const statusLabels = { active: 'Aktywny', pending: 'Oczekuje', 'no-access': 'Bez dostępu' }
const date = (value: string | null) => value ? new Date(value).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' }) : '—'
const resetHint = (item: ManagedUser) => {
  if (item.passwordResetState === 'google-only') return 'Logowanie przez Google. Dodanie hasła wymaga osobnego połączenia metod przez właściciela po zalogowaniu na to samo konto.'
  if (item.passwordResetState === 'other-provider') return 'Konto korzysta z innej metody logowania. Właściciel musi osobno połączyć metody na tym samym koncie.'
  if (item.passwordResetState === 'inactive' || item.disabled || item.status !== 'active') return 'Link można wysłać tylko do aktywnego członka.'
  if (!item.passwordResetState) return 'Odśwież listę, aby sprawdzić możliwość wysłania linku.'
  return ''
}
export function UsersPage() {
  const { role, user } = useAuth()
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [revoke, setRevoke] = useState<ManagedUser | null>(null)
  const [reset, setReset] = useState<{ person: ManagedUser; requestId: string } | null>(null)
  const [sent, setSent] = useState<Record<string, number>>({})
  const mutationInProgress = useRef(false)
  useEffect(() => {
    const expirations = Object.values(sent)
    if (!expirations.length) return
    const timer = window.setTimeout(() => setSent(current => Object.fromEntries(Object.entries(current).filter(([, until]) => until > Date.now()))), Math.max(0, Math.min(...expirations) - Date.now()) + 10)
    return () => window.clearTimeout(timer)
  }, [sent])
  useEffect(() => {
    if (role !== 'admin') return
    let disposed = false
    async function load() {
      try {
        const all: ManagedUser[] = []
        let token: string | undefined
        do {
          const result = await listUsersPage(token)
          if (disposed) return
          all.push(...result.users)
          token = result.nextPageToken ?? undefined
        } while (token)
        setUsers(all); setLoading(false)
      } catch (cause) { if (!disposed) { setError(cause instanceof Error ? cause.message : 'Nie udało się pobrać użytkowników.'); setLoading(false) } }
    }
    void load()
    return () => { disposed = true }
  }, [role, revision])
  if (role !== 'admin') return <Navigate to="/panel" replace />
  const term = search.trim().toLocaleLowerCase('pl-PL')
  const filtered = users.filter(item => (status === 'all' || item.status === status) && `${item.displayName} ${item.email}`.toLocaleLowerCase('pl-PL').includes(term))
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 50) - 1))
  async function change(input: UserChange) {
    if (mutationInProgress.current) return
    mutationInProgress.current = true
    setBusy(true); setError(''); setMessage('')
    try {
      await changeUserAccess(input)
      setRevoke(null); setUsers([]); setLoading(true); setRevision(value => value + 1)
      setMessage('Zmiana została zapisana.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Nie udało się zmienić uprawnień.') }
    finally { mutationInProgress.current = false; setBusy(false) }
  }
  async function sendReset() {
    if (!reset || mutationInProgress.current) return
    mutationInProgress.current = true
    setBusy(true); setError(''); setMessage('')
    try {
      await sendUserPasswordReset({ uid: reset.person.uid, email: reset.person.email, requestId: reset.requestId, confirmed: true })
      setSent(value => ({ ...value, [reset.person.uid]: Date.now() + 120_000 }))
      setMessage(`Wysłano link — ${reset.person.displayName || 'Członek'} (${reset.person.email}).`)
      setReset(null)
    } catch (cause) {
      const code = typeof cause === 'object' && cause !== null && 'code' in cause ? String(cause.code) : ''
      const messages: Record<string, string> = {
        'functions/unauthenticated': 'Zaloguj się ponownie jako administrator.',
        'functions/permission-denied': 'Brak aktualnych uprawnień administratora.',
        'functions/resource-exhausted': 'Wiadomość jest już wysyłana lub została niedawno wysłana. Spróbuj ponownie za 2 minuty.',
        'functions/failed-precondition': 'Dane konta lub metoda logowania zmieniły się. Odśwież listę. Dla konta Google użyj logowania Google; dodanie hasła wymaga osobnego połączenia metod.',
        'functions/not-found': 'Nie znaleziono konta odbiorcy. Odśwież listę.',
      }
      setError(messages[code] ?? 'Nie udało się potwierdzić wysyłki. Sprawdź skrzynkę odbiorcy i spróbuj ponownie za 2 minuty.')
    } finally { mutationInProgress.current = false; setBusy(false) }
  }
  return <section className="member-page"><div className="container member-shell users-shell">
    <Link to="/panel">← Wróć do panelu</Link><header className="member-header"><span className="eyebrow">Administracja</span><h1>Użytkownicy</h1><p>Konta Firebase Auth, uprawnienia do aplikacji i wnioski o dostęp. Odebranie dostępu zachowuje konto logowania.</p></header>
    <div className="users-filters"><label>Szukaj po imieniu lub e-mailu<input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(0) }}/></label><label>Status<select value={status} onChange={event => { setStatus(event.target.value); setPage(0) }}><option value="all">Wszystkie</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><button className="button outline" disabled={busy || loading} onClick={() => { setUsers([]); setLoading(true); setError(''); setRevision(value => value + 1) }}>Odśwież</button></div>
    {error && <p className="form-message error" role="alert">{error}</p>}{message && <p className="form-message success" role="status">{message}</p>}
    {loading ? <p role="status">Wczytywanie wszystkich kont…</p> : <><p>Liczba pasujących kont: {filtered.length}</p><div className="users-table-scroll"><table className="users-table"><thead><tr><th>Imię i nazwisko</th><th>E-mail</th><th>Rola</th><th>Status</th><th>Ostatnie logowanie</th><th>Akcje</th></tr></thead><tbody>{filtered.slice(currentPage * 50, (currentPage + 1) * 50).map(item => <tr key={item.uid}>
      <td>{item.displayName || '—'}</td><td>{item.email || '—'}{item.disabled && <small>Konto Auth zablokowane</small>}{item.email && item.emailVerified === false && <small>E-mail niepotwierdzony</small>}{item.accessRequest && <small>Wniosek: {date(item.accessRequest.requestedAt)}</small>}</td><td>{item.role || 'brak'}</td><td>{statusLabels[item.status]}</td><td>{date(item.lastSignInTime)}</td><td><div className="users-actions">
        {item.status === 'pending' && !item.disabled && <><button disabled={busy} onClick={() => void change({ uid: item.uid, action: 'approve' })}>Zatwierdź jako member</button><button disabled={busy} onClick={() => void change({ uid: item.uid, action: 'reject' })}>Odrzuć</button></>}
        {item.status === 'active' && <><button disabled={busy || item.uid === user?.uid} onClick={() => void change({ uid: item.uid, action: 'role', role: item.role === 'admin' ? 'member' : 'admin' })}>{item.role === 'admin' ? 'Zmień na member' : 'Zmień na admin'}</button><button disabled={busy} onClick={() => setRevoke(item)}>Odbierz dostęp</button></>}
        {item.status === 'no-access' && <span>Brak aktywnego dostępu</span>}
        {item.email && <div><button disabled={busy || item.status !== 'active' || item.disabled || item.passwordResetState !== 'available' || !!sent[item.uid]} onClick={() => { setError(''); setMessage(''); setReset({ person: item, requestId: crypto.randomUUID() }) }}>Wyślij link do ustawienia hasła</button>
          {sent[item.uid] ? <small>Wysłano link</small> : resetHint(item) && <small>{resetHint(item)}</small>}
        </div>}
      </div></td></tr>)}</tbody></table></div>{!filtered.length && <p>Brak pasujących użytkowników.</p>}
      {filtered.length > 50 && <div className="users-pagination"><button disabled={busy || currentPage === 0} onClick={() => setPage(currentPage - 1)}>Poprzednia</button><span>Strona {currentPage + 1} z {Math.ceil(filtered.length / 50)}</span><button disabled={busy || (currentPage + 1) * 50 >= filtered.length} onClick={() => setPage(currentPage + 1)}>Następna</button></div>}
    </>}
    {revoke && <div className="users-confirm-backdrop"><section className="users-confirm" role="dialog" aria-modal="true" aria-labelledby="revoke-title"><h2 id="revoke-title">Odebrać dostęp użytkownikowi?</h2><p>{revoke.displayName} — {revoke.email}</p><p>Użytkownik utraci dostęp do strefy członkowskiej. Konto Firebase Auth pozostanie. Po ponownym zalogowaniu może znów zgłosić wniosek.</p><div className="actions"><button className="button" autoFocus disabled={busy} onClick={() => setRevoke(null)}>Anuluj</button><button className="button outline" disabled={busy} onClick={() => void change({ uid: revoke.uid, action: 'revoke', confirmed: true })}>Potwierdź odebranie dostępu</button></div>{error && <p role="alert">{error}</p>}</section></div>}
    {reset && <div className="users-confirm-backdrop"><section className="users-confirm" role="dialog" aria-modal="true" aria-labelledby="reset-title">
      <h2 id="reset-title">Wysłać link do ustawienia hasła?</h2>
      <p><strong>{reset.person.displayName || 'Członek'}</strong><br/>{reset.person.email}</p>
      <p>Firebase wyśle polską wiadomość do ustawienia pierwszego hasła lub zmiany zapomnianego hasła. Odbiorca sam ustawi hasło, a następnie przejdzie do logowania.</p>
      <p>Konto, adres e-mail i uprawnienia pozostaną bez zmian.</p>
      <div className="actions"><button className="button" autoFocus disabled={busy} onClick={() => setReset(null)}>Anuluj</button><button className="button outline" disabled={busy} onClick={() => void sendReset()}>{busy ? 'Wysyłanie…' : 'Potwierdź wysłanie linku'}</button></div>
      {error && <p role="alert">{error}</p>}
    </section></div>}
  </div></section>
}

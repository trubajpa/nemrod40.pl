import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import './navigation.css'

export const APP_VERSION = '1.1.1'

export function Navigation() {
  const { user, role, isActiveMember, loading, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const header = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const location = useLocation()

  function closeMenus() {
    setOpen(false)
    header.current?.querySelectorAll('details[open]').forEach(detail => detail.removeAttribute('open'))
  }

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!header.current?.contains(event.target as Node)) closeMenus()
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])

  const item = (to: string, label: string) => <NavLink to={to} end={to === '/'} onClick={closeMenus}>{label}</NavLink>
  async function signOut() {
    setBusy(true); setError(false)
    try { await logout(); closeMenus() } catch { setError(true) } finally { setBusy(false) }
  }

  return <header className="site-header" ref={header} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeMenus()
  }} onKeyDown={event => {
    if (event.key !== 'Escape') return
    const detail = (event.target as HTMLElement).closest('details')
    if (detail?.open) { detail.open = false; detail.querySelector('summary')?.focus() }
    else { closeMenus(); toggle.current?.focus() }
  }}>
    <div className="container header-inner">
      <Link className="brand" to="/" onClick={closeMenus} aria-label="Nemrod – strona główna"><img src="/images/brand/logo-nemrod-v2.png" alt="" width="64" height="64"/><span><strong>Nemrod</strong><small>Koło Łowieckie nr 40 w Krzczonowie</small></span></Link>
      <button ref={toggle} className="menu-toggle" type="button" aria-label={open ? 'Zamknij menu' : 'Otwórz menu'} aria-expanded={open} aria-controls="main-nav" onClick={() => { closeMenus(); setOpen(!open) }}><span aria-hidden="true">{open ? '✕' : '☰'}</span></button>
      <nav id="main-nav" className={open ? 'nav grouped-nav open' : 'nav grouped-nav'} aria-label="Główna nawigacja" key={location.pathname}>
        {item('/', 'Start')}
        <details className="nav-group" name="main-navigation"><summary>O kole<DisclosureIcon/></summary><div className="nav-submenu">{item('/o-kole', 'Historia i tradycja')}{item('/zarzad', 'Zarząd')}{item('/dzialalnosc', 'Działalność')}{isActiveMember && item('/panel/czlonkowie', 'Członkowie koła')}</div></details>
        <details className="nav-group" name="main-navigation"><summary>Informacje<DisclosureIcon/></summary><div className="nav-submenu">{item('/aktualnosci', 'Aktualności')}{item('/galeria', 'Galeria')}{isActiveMember && <>{item('/forum', 'Forum')}{item('/panel/urzadzenia', 'Rejestr urządzeń łowieckich')}</>}</div></details>
        {item('/kontakt', 'Kontakt')}
      </nav>
      <div className="header-account">
        {user ? <details className="nav-group" name="main-navigation"><summary aria-label="Menu konta" onClick={() => setOpen(false)}><AccountIcon/><span>Konto</span></summary><div className="nav-submenu"><span className="account-email">{user.email}</span>{item(isActiveMember ? '/konto' : '/logowanie', 'Moje konto')}{isActiveMember && role === 'admin' && item('/panel/uzytkownicy', 'Zarządzanie użytkownikami')}<button type="button" disabled={busy} onClick={() => void signOut()}>{busy ? 'Wylogowywanie…' : 'Wyloguj się'}</button></div></details> : <Link className="login-link" to="/logowanie" onClick={closeMenus} aria-label="Zaloguj się" aria-disabled={loading}><AccountIcon/><span>Zaloguj się</span></Link>}
      </div>
    </div>
    {error && <p className="container form-message error" role="alert">Nie udało się wylogować. Sprawdź połączenie i spróbuj ponownie.</p>}
    <div className="container build-revision" aria-label="Wersja aplikacji">Wersja {APP_VERSION} · {import.meta.env.VITE_BUILD_REVISION ?? 'lokalna'}</div>
  </header>
}

function AccountIcon() {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 22v-2a8 8 0 0 1 16 0v2"/></svg>
}

function DisclosureIcon() {
  return <svg className="disclosure-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10"/><path className="disclosure-vertical" d="M8 3v10"/></svg>
}

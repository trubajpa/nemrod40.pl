import { useState } from 'react'
import { useAuth } from '../auth/useAuth'
import type { Publication } from './model'
import { approvePublication } from './repository'
import { PublicationEditForm } from './PublicationEditForm'

export function PublicationActions({ item }: { item: Publication }) {
  const { isActiveMember, role } = useAuth()
  const [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('')
  if (!isActiveMember || role !== 'admin') return null
  async function approve() {
    setBusy(true); setError('')
    try { await approvePublication(item.id); setMessage('Aktualność została zatwierdzona do publikacji publicznej.') }
    catch { setError('Nie udało się zatwierdzić publikacji. Sprawdź połączenie i uprawnienia.') }
    finally { setBusy(false) }
  }
  return <section className="publication-actions" aria-label="Zarządzanie aktualnością">
    {!editing ? <button className="button outline" type="button" onClick={() => { setEditing(true); setMessage('') }}>Edytuj</button> : <PublicationEditForm key={item.id} item={item} onCancel={() => setEditing(false)} onSaved={() => {
      setEditing(false)
      setMessage('Zmiany zapisane. Publiczna publikacja zmian wymaga ponownego zatwierdzenia.')
    }}/>}
    {!editing && item.publicStatus === 'pending' && item.placements.some(p => p === 'news' || p === 'activity') && <button className="button" type="button" disabled={busy} onClick={() => void approve()}>{busy ? 'Zatwierdzanie…' : 'Zatwierdź publikację publiczną'}</button>}
    {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
  </section>
}

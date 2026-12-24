import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { isPublicPublication, publicationState, publicationDate, publicationUrl, type Publication } from './model'
import { subscribeNews } from './repository'
import { PublicationForm } from './PublicationForm'
import { PublicationPhoto } from './PublicationPhoto'
import './announcements.css'

// The historical component name stays internal; all lists now use /aktualnosci.
export function AnnouncementsPage() {
  const { user, profile, isActiveMember, role, loading } = useAuth()
  const [loaded, setLoaded] = useState<{ member: boolean; items: Publication[]; error: boolean } | null>(null)
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  useEffect(() => {
    if (loading) return
    return subscribeNews(isActiveMember, items => setLoaded({ member: isActiveMember, items, error: false }), () => setLoaded({ member: isActiveMember, items: [], error: true }))
  }, [isActiveMember, loading])
  const current = loaded?.member === isActiveMember && !loading ? loaded : null
  const admin = isActiveMember && role === 'admin'
  return <>
    <header className="page-hero"><div className="container"><span className="eyebrow">Z życia koła</span><h1>Aktualności</h1><p>Oficjalne publikacje koła, relacje i informacje dla członków.</p></div></header>
    <section className="section"><div className="container">
      {isActiveMember && user && <div className="news-create"><button className="button" type="button" aria-expanded={creating} aria-controls="news-create-form" onClick={() => setCreating(!creating)}>{admin ? 'Dodaj aktualność' : 'Zaproponuj aktualność'}</button>
        {creating && <div id="news-create-form"><PublicationForm name={profile?.displayName ?? ''} title={admin ? 'Dodaj aktualność' : 'Zaproponuj aktualność'} initialPlacements={admin ? ['members', 'news'] : ['members']} onCreated={id => { setCreating(false); navigate(`/aktualnosci/wpis/${encodeURIComponent(id)}`) }}/><button className="text-button" onClick={() => setCreating(false)}>Zamknij formularz</button></div>}
      </div>}
      {!current ? <p role="status">Wczytujemy aktualności…</p> : current.error ? <p role="alert">Nie udało się odczytać aktualności. Sprawdź połączenie i spróbuj ponownie.</p> : <>
        {!current.items.length && <p>Nie ma jeszcze aktualności.</p>}
        <div className="publications-feed">{current.items.map(item => <article className="news-card" key={item.id}><Link to={publicationUrl(item)}>
          {item.mainPhoto && <div className="card-image"><PublicationPhoto path={item.mainPhoto} alt={item.subject}/></div>}
          <div className="card-body"><div className="meta"><span>{item.category || item.kind}</span><time>{publicationDate(item)}</time></div><h2>{item.subject}</h2><p>{item.body.length > 240 ? item.body.slice(0, 240) + '…' : item.body}</p>{isActiveMember && <p className="publication-visibility">{isPublicPublication(item) ? 'Publiczna' : 'Tylko dla zalogowanych'}{publicationState(item) === 'pending' ? ' · oczekuje na zatwierdzenie' : ''}</p>}<span className="text-link">Czytaj więcej →</span></div>
        </Link></article>)}</div>
      </>}
    </div></section>
  </>
}

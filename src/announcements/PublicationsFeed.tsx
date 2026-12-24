import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { publicationDate, publicationUrl, type Placement, type Publication } from './model'
import { subscribePublications } from './repository'
import { PublicationPhoto } from './PublicationPhoto'
import './announcements.css'
import { useAuth } from '../auth/useAuth'

export function PublicationsFeed({ placement, compact = false }: { placement: Placement; compact?: boolean }) {
  const { isActiveMember } = useAuth()
  const [loaded, setLoaded] = useState<{ member: boolean; items: Publication[] } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => subscribePublications(placement, isActiveMember, rows => { setLoaded({ member: isActiveMember, items: rows }); setError('') }, () => { setLoaded(null); setError('Wpisy są chwilowo niedostępne.') }), [placement, isActiveMember])
  const items = loaded?.member === isActiveMember ? loaded.items : []
  return <div className="publications-feed">{error && <p role="status">{error}</p>}{(compact ? items.slice(0, 3) : items).map(item => <article className="news-card" key={item.id}>
    <Link to={publicationUrl(item)}>
      {item.mainPhoto && <div className="card-image"><PublicationPhoto path={item.mainPhoto} alt={item.subject} /></div>}
      <div className="card-body"><div className="meta"><span>{item.category || item.kind}</span><time>{publicationDate(item)}</time></div>
        <h3>{item.subject}</h3><p>{item.body.length > 240 ? item.body.slice(0, 240) + '…' : item.body}</p><span className="text-link">Czytaj więcej →</span>
      </div>
    </Link>
  </article>)}</div>
}

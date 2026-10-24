import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { publicationDate, publicationUrl, type Placement, type Publication } from './model'
import { subscribePublications } from './repository'
import { PublicationPhoto } from './PublicationPhoto'
import './announcements.css'

export function PublicationsFeed({ placement, compact = false }: { placement: Placement; compact?: boolean }) {
  const [items, setItems] = useState<Publication[]>([])
  const [error, setError] = useState('')
  useEffect(() => subscribePublications(placement, false, rows => { setItems(rows); setError('') }, () => { setItems([]); setError('Wpisy są chwilowo niedostępne.') }), [placement])
  return <div className="publications-feed">{error && <p role="status">{error}</p>}{(compact ? items.slice(0, 3) : items).map(item => <article className="news-card" key={item.id}>
    <Link to={publicationUrl(item)}>
      {item.mainPhoto && <div className="card-image"><PublicationPhoto path={item.mainPhoto} alt={item.subject} /></div>}
      <div className="card-body"><div className="meta"><span>{item.category || item.kind}</span><time>{publicationDate(item)}</time></div>
        <h3>{item.subject}</h3><p>{item.body.length > 240 ? item.body.slice(0, 240) + '…' : item.body}</p><span className="text-link">Czytaj więcej →</span>
      </div>
    </Link>
  </article>)}</div>
}

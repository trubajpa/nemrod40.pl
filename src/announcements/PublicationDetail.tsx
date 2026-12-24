import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { isPublicPublication, publicationState, publicationDate, type Publication } from './model'
import { ProtectedVideo } from './ProtectedVideo'
import { subscribePublication } from './repository'
import { PublicationPhoto } from './PublicationPhoto'
import './announcements.css'
import { useAuth } from '../auth/useAuth'
import { PublicationActions } from './PublicationActions'
import { PublicationDiscussion } from './PublicationDiscussion'

export function PublicationDetail({ id }: { id: string }) {
  const { isActiveMember } = useAuth()
  const [loaded, setLoaded] = useState<{ id: string; item: Publication | null } | null>(null)
  useEffect(() => subscribePublication(id, item => setLoaded({ id, item }), () => setLoaded({ id, item: null })), [id, isActiveMember])
  if (loaded?.id !== id) return <section className="section"><div className="container"><p role="status">Wczytywanie wpisu…</p></div></section>
  const item = loaded.item
  if (!item || (!isActiveMember && !isPublicPublication(item))) return <section className="section"><div className="container"><h1>Wpis niedostępny</h1><p>Wpis jest niedostępny lub wymaga uprawnień członkowskich.</p><Link to="/aktualnosci">Wróć do aktualności</Link></div></section>
  return <article className="publication-detail">
    <header className="page-hero"><div className="container"><span className="eyebrow">{item.category || item.kind} · {publicationDate(item)}</span><h1>{item.subject}</h1><p>{item.authorName}</p></div></header>
    <section className="section"><div className="container article">
      {item.mainPhoto && <PublicationPhoto path={item.mainPhoto} alt={item.subject} />}
      <p className="announcement-body">{item.body}</p>
      {isActiveMember && item.video && <ProtectedVideo path={item.video}/>}
      {item.photos.some(path => path !== item.mainPhoto) && <><h2>Galeria</h2><div className="publication-gallery">{item.photos.filter(path => path !== item.mainPhoto).map((path, index) => <PublicationPhoto key={path} path={path} alt={`${item.subject} — zdjęcie ${index + 1}`} />)}</div></>}
      {item.ready && <PublicationDiscussion key={item.id} id={item.id}/>}
      <div className="publication-bottom" role="group" aria-label="Nawigacja i ustawienia publikacji"><Link to="/aktualnosci">Wróć do aktualności</Link>
        <span className="publication-visibility">{isPublicPublication(item) ? 'Publikacja publiczna' : 'Tylko dla zalogowanych'}</span>
        {publicationState(item) !== 'published' && <span className="publication-visibility">{publicationState(item) === 'draft' ? 'Szkic' : 'Oczekuje na zatwierdzenie'}</span>}
        <PublicationActions key={item.id} item={item}/>
      </div>
    </div></section>
  </article>
}

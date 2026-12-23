import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { publicationDate, type Publication } from './model'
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
  if (!item || !item.ready || (!isActiveMember && (item.publicStatus !== 'approved' || !item.placements.some(place => place === 'news' || place === 'activity')))) return <section className="section"><div className="container"><h1>Wpis niedostępny</h1><p>Wpis jest niedostępny lub wymaga uprawnień członkowskich.</p><Link to="/aktualnosci">Wróć do aktualności</Link></div></section>
  return <article>
    <header className="page-hero"><div className="container"><span className="eyebrow">{item.category || item.kind} · {publicationDate(item)}</span><h1>{item.subject}</h1><p>{item.authorName}</p></div></header>
    <section className="section"><div className="container article">
      {isActiveMember && <p className="publication-visibility">{item.publicStatus === 'approved' ? 'Publikacja publiczna' : item.publicStatus === 'pending' ? 'Dla członków · oczekuje na zatwierdzenie publiczne' : 'Tylko dla członków'}</p>}
      <PublicationActions key={item.id} item={item}/>
      {item.mainPhoto && <PublicationPhoto path={item.mainPhoto} alt={item.subject} />}
      <p className="announcement-body">{item.body}</p>
      {item.video && <video className="video" controls preload="metadata"><source src={item.video} type="video/mp4" />Twoja przeglądarka nie obsługuje filmu.</video>}
      {item.photos.some(path => path !== item.mainPhoto) && <><h2>Galeria</h2><div className="publication-gallery">{item.photos.filter(path => path !== item.mainPhoto).map((path, index) => <PublicationPhoto key={path} path={path} alt={`${item.subject} — zdjęcie ${index + 1}`} />)}</div></>}
      <PublicationDiscussion key={item.id} id={item.id}/>
      <Link to="/aktualnosci">Wróć do aktualności</Link>
    </div></section>
  </article>
}

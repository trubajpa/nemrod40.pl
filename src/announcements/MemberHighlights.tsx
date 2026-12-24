import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { publicationUrl, type Publication } from './model'
import { subscribeHighlights } from './repository'
import { PublicationPhoto } from './PublicationPhoto'
import { ProtectedVideo } from './ProtectedVideo'

export function MemberHighlights({ area }: { area: string }) {
  const { isActiveMember } = useAuth()
  const [rows, setRows] = useState<Publication[]>([])
  useEffect(() => {
    if (!isActiveMember) return
    return subscribeHighlights(area, setRows, () => setRows([]))
  }, [area, isActiveMember])
  if (!isActiveMember) return null
  return <>{rows.map(item => <section key={item.id} className="section member-highlight"><div className="container">
    <h2>{item.subject}</h2><p className="announcement-body">{item.body}</p>
    <div className="publication-gallery">{item.photos.map(path => <PublicationPhoto key={path} path={path} alt={item.subject}/>)}</div>
    {item.video && <ProtectedVideo key={item.video} path={item.video}/>}
    <Link to={publicationUrl(item)}>Otwórz publikację</Link>
  </div></section>)}</>
}

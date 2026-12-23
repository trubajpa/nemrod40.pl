import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/useAuth'
import { addAnnouncementComment, subscribeDetails, toggleReaction, type Comment, type Vote } from './repository'

export function PublicationDiscussion({ id }: { id: string }) {
  const { user, profile, isActiveMember } = useAuth()
  const [comments, setComments] = useState<Comment[]>([]), [votes, setVotes] = useState<Vote[]>([])
  const [body, setBody] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => {
    if (!isActiveMember) return
    return subscribeDetails(id, setComments, setVotes, () => { setComments([]); setVotes([]); setError('Nie udało się odczytać komentarzy lub reakcji.') })
  }, [id, isActiveMember])
  if (!isActiveMember || !user) return null
  async function act(action: () => Promise<void>) {
    if (busy) return
    setBusy(true); setError('')
    try { await action() } catch { setError('Nie udało się zapisać. Sprawdź połączenie i aktualne uprawnienia.') } finally { setBusy(false) }
  }
  const mine = votes.find(vote => vote.uid === user.uid)?.type
  function comment(event: FormEvent) {
    event.preventDefault()
    if (body.trim()) void act(async () => { await addAnnouncementComment(id, body, profile?.displayName ?? ''); setBody('') })
  }
  return <section className="announcement-card publication-discussion" aria-label="Komentarze i reakcje">
    <h2>Komentarze i reakcje</h2>
    <p className="announcement-meta">Dyskusja widoczna wyłącznie dla członków koła.</p>
    <div className="announcement-reactions"><button type="button" aria-label="Serduszko" aria-pressed={mine === 'heart'} disabled={busy} onClick={() => void act(() => toggleReaction(id))}>♥ {votes.filter(vote => vote.type === 'heart').length}</button><span>{comments.length} komentarzy</span></div>
    {error && <p role="alert">{error}</p>}
    <div className="announcement-comments">{comments.map(item => <div className="announcement-comment" key={item.id}><p className="announcement-meta"><strong>{item.authorName}</strong> · <time>{item.createdAt ? new Date(item.createdAt).toLocaleString('pl-PL') : 'Zapisywanie…'}</time></p><p className="announcement-body">{item.body}</p></div>)}</div>
    <form onSubmit={comment}><label>Komentarz<textarea value={body} onChange={event => setBody(event.target.value)} required maxLength={2000}/></label><button className="button outline" disabled={busy || !body.trim()}>Dodaj komentarz</button></form>
  </section>
}

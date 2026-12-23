import { useCallback, useState, type FormEvent } from 'react'
import { kinds, type Kind, type Placement, type Publication } from './model'
import { updatePublication } from './repository'
import { PublicationPhoto } from './PublicationPhoto'
import { photoStorageEnabled } from '../devices/photoStorage'

function NewPhotoPreview({ file }: { file: File }) {
  const attach = useCallback((node: HTMLImageElement | null) => {
    if (!node) return
    const url = URL.createObjectURL(file)
    node.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <img ref={attach} alt={`Nowe zdjęcie: ${file.name}`} />
}

export function PublicationEditForm({ item, onCancel, onSaved }: { item: Publication; onCancel: () => void; onSaved: () => void }) {
  const [original] = useState(item)
  const [subject, setSubject] = useState(item.subject), [body, setBody] = useState(item.body), [kind, setKind] = useState<Kind>(item.kind)
  const [category, setCategory] = useState(item.category ?? ''), [dateLabel, setDateLabel] = useState(item.dateLabel ?? '')
  const [placements, setPlacements] = useState<Placement[]>(item.placements)
  const [photos, setPhotos] = useState<(string | File)[]>(item.photos), [mainPhoto, setMainPhoto] = useState<string | File | null>(item.mainPhoto || null)
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setMessage('')
    try {
      await updatePublication(original, { subject, body, kind, category, dateLabel, placements, photos, mainPhoto })
      onSaved()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nie udało się zapisać zmian. Spróbuj ponownie.')
    } finally { setBusy(false) }
  }
  function move(index: number, step: number) {
    setPhotos(current => { const copy = [...current]; [copy[index], copy[index + step]] = [copy[index + step], copy[index]]; return copy })
  }
  return <form className="publication-editor" aria-label={`Edycja: ${original.subject}`} onSubmit={event => void submit(event)}>
    <h3>Edytuj wpis</h3>
    <fieldset disabled={busy}>
      <label>Tytuł wpisu<input value={subject} onChange={event => setSubject(event.target.value)} required maxLength={160} /></label>
      <label>Treść wpisu<textarea value={body} onChange={event => setBody(event.target.value)} required maxLength={10000} /></label>
      <label>Typ wpisu<select value={kind} onChange={event => setKind(event.target.value as Kind)}>{kinds.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Kategoria wpisu<input value={category} onChange={event => setCategory(event.target.value)} maxLength={80} placeholder="np. Edukacja przyrodnicza" /></label>
      <label>Data wydarzenia<input value={dateLabel} onChange={event => setDateLabel(event.target.value)} maxLength={80} placeholder="np. wrzesień 2026" /></label>
      <p>Możesz podać sam miesiąc i rok. Data utworzenia wpisu pozostaje bez zmian.</p>
      <fieldset><legend>Miejsca wyświetlania wpisu</legend>
        <label><input type="checkbox" checked disabled />Dostęp dla członków koła</label>
        {([['news', 'Aktualności'], ['activity', 'Działalność']] as const).map(([value, label]) => <label key={value}><input type="checkbox" checked={placements.includes(value)} onChange={event => setPlacements(current => event.target.checked ? [...current, value] : current.filter(place => place !== value))} />{label}</label>)}
      </fieldset>
      <label>Dodaj zdjęcia do wpisu<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={!photoStorageEnabled} onChange={event => {
        const selected = Array.from(event.target.files ?? [])
        if (photos.length + selected.length > 12 || selected.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024)) { setMessage('Wybierz do 12 zdjęć JPG, PNG lub WebP, każde do 10 MB.'); return }
        setPhotos(current => [...current, ...selected]); if (!mainPhoto) setMainPhoto(selected[0] ?? null)
        event.target.value = ''
      }} /></label>
      <ol className="publication-edit-gallery">{photos.map((photo, index) => <li key={`${typeof photo === 'string' ? photo : photo.name}-${index}`}>
        {typeof photo === 'string' ? <PublicationPhoto path={photo} alt={`Zdjęcie ${index + 1} wpisu`} /> : <NewPhotoPreview file={photo} />}
        <span>{index + 1}. {typeof photo === 'string' ? photo.split('/').at(-1) : photo.name}</span>
        <label><input type="radio" name={`edit-main-${item.id}`} checked={mainPhoto === photo} onChange={() => setMainPhoto(photo)} />Zdjęcie główne {index + 1}</label>
        <button type="button" aria-label={`Przesuń zdjęcie ${index + 1} wcześniej`} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
        <button type="button" aria-label={`Przesuń zdjęcie ${index + 1} później`} disabled={index === photos.length - 1} onClick={() => move(index, 1)}>↓</button>
        <button type="button" aria-label={`Usuń zdjęcie ${index + 1} z galerii`} onClick={() => { setPhotos(current => current.filter((_, i) => i !== index)); if (mainPhoto === photo) setMainPhoto(photos.find((_, i) => i !== index) ?? null) }}>Usuń z galerii</button>
      </li>)}</ol>
      <p>{placements.some(value => value !== 'members') ? 'Po zapisaniu wpis i zdjęcia będą widoczne dla członków. Publiczna publikacja zmian wymaga ponownego zatwierdzenia.' : 'Po zapisaniu wpis i zdjęcia będą dostępne tylko dla członków.'}</p>
      <button className="button" disabled={!subject.trim() || !body.trim()}>{busy ? 'Zapisywanie…' : 'Zapisz zmiany wpisu'}</button>
      <button className="button outline" type="button" onClick={onCancel}>Anuluj edycję</button>
    </fieldset>
    {message && <p role="alert">{message}</p>}
  </form>
}

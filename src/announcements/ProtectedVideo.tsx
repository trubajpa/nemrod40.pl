import { useEffect, useState } from 'react'
import { storagePhotoBlob } from '../lib/storagePhotos'
import { useAuth } from '../auth/useAuth'

export function ProtectedVideo({ path }: { path: string }) {
  const { isActiveMember } = useAuth()
  const [requested, setRequested] = useState(false), [url, setUrl] = useState(''), [error, setError] = useState(false)
  useEffect(() => {
    if (!isActiveMember || !requested || !/^memberMedia\/[A-Za-z0-9_-]+\/[a-f0-9]{64}\.mp4$/.test(path)) return
    let active = true, objectUrl = ''
    storagePhotoBlob(path).then(value => { objectUrl = value; if (active) setUrl(value); else URL.revokeObjectURL(value) }).catch(() => { if (active) setError(true) })
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [path, requested, isActiveMember])
  if (!isActiveMember) return null
  if (!/^memberMedia\/[A-Za-z0-9_-]+\/[a-f0-9]{64}\.mp4$/.test(path)) return <p role="status">Film wymaga przygotowania chronionej kopii.</p>
  return <div>{!requested ? <button className="button outline" onClick={() => setRequested(true)}>Załaduj film dla członków</button> : url ? <video className="video" controls preload="metadata" src={url}/> : <p role="status">{error ? 'Nie udało się odczytać filmu. Sprawdź połączenie i uprawnienia.' : 'Wczytywanie filmu…'}</p>}</div>
}

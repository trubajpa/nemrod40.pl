import { useEffect, useState } from 'react'
import { storagePhotoBlob } from '../lib/storagePhotos'
import { validPortraitPath } from './directory'

export function MemberPortrait({ uid, path }: { uid: string; path: string }) {
  const [resolved, setResolved] = useState({ path: '', url: '' })
  useEffect(() => {
    if (!validPortraitPath(uid, path)) return
    let alive = true, url = ''
    storagePhotoBlob(path).then(value => {
      url = value
      if (alive) setResolved({ path, url })
      else URL.revokeObjectURL(value)
    }).catch(() => {})
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [uid, path])
  return validPortraitPath(uid, path) && resolved.path === path && resolved.url ? <img className="member-portrait" src={resolved.url} alt="" loading="lazy" /> : null
}

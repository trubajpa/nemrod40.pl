import { collection, doc, onSnapshot, query, where, addDoc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore'
import { auth, db } from '../lib/firebase'
import { kinds, normalizePublication, publicationSections, publicationVisibility, publicationState, legacyPublicStatus, type Visibility, type Kind, type Placement, type Publication } from './model'
import { uploadPublicationPhoto } from './photos'
export { kinds }
export type { Kind }
export type Announcement = Publication
export type Reaction = 'heart'
export interface Comment { id: string; body: string; authorName: string; createdAt: number }
export interface Vote { uid: string; type: string }
export interface PublicationMetadata { category?: string; dateLabel?: string; visibility?: Visibility }
export interface PublicationEditInput {
  subject: string; body: string; kind: Kind; category: string; dateLabel: string
  placements: Placement[]; photos: (string | File)[]; mainPhoto: string | File | null
  visibility?: Visibility
}
const uid = () => { if (!auth.currentUser) throw new Error('Zaloguj się ponownie.'); return auth.currentUser.uid }
const time = (value: { toMillis?: () => number } | undefined) => value?.toMillis?.() ?? 0
export function subscribePublications(placement: Placement, member: boolean, next: (rows: Publication[]) => void, error: () => void) {
  const source = member ? collection(db, 'announcements') : query(collection(db, 'announcements'), where('visibility', '==', 'public'), where('workflowState', '==', 'published'), where('internalOnly', '==', false), where('ready', '==', true), where('placements', 'array-contains', placement))
  return onSnapshot(source, snapshot => next(snapshot.docs.map(row => normalizePublication(row.id, row.data())).filter(row => row.ready && (placement === 'members' ? row.placements.includes('members') : publicationSections(row).includes(placement))).sort((a, b) => b.createdAt - a.createdAt)), error)
}
export function subscribeAnnouncements(next: (rows: Publication[]) => void, error: () => void) {
  return subscribePublications('members', true, next, error)
}
export function subscribeNews(member: boolean, next: (rows: Publication[]) => void, error: () => void) {
  return subscribePublications('news', member, next, error)
}
export function subscribeHighlights(area: string, next: (rows: Publication[]) => void, error: () => void) {
  return onSnapshot(collection(db, 'announcements'), snapshot => next(snapshot.docs.map(row => normalizePublication(row.id, row.data())).filter(row => row.ready && row.featuredAreas?.includes(area))), error)
}
export function subscribePublication(id: string, next: (item: Publication | null) => void, error: () => void) {
  return onSnapshot(doc(db, 'announcements', id), snapshot => next(snapshot.exists() ? normalizePublication(snapshot.id, snapshot.data()) : null), error)
}
export function subscribeDetails(id: string, comments: (rows: Comment[]) => void, votes: (rows: Vote[]) => void, error: () => void) {
  const stopComments = onSnapshot(collection(db, 'announcements', id, 'comments'), snapshot => comments(snapshot.docs.map(row => ({ ...row.data(), id: row.id, createdAt: time(row.data().createdAt) }) as Comment).sort((a, b) => a.createdAt - b.createdAt)), error)
  const stopVotes = onSnapshot(collection(db, 'announcements', id, 'reactions'), snapshot => votes(snapshot.docs.map(row => ({ uid: row.id, type: row.data().type }))), error)
  return () => { stopComments(); stopVotes() }
}
export async function createPublication(subject: string, body: string, kind: Kind, authorName: string, placements: Placement[], files: File[] = [], mainIndex = 0, metadata: PublicationMetadata = {}) {
  if (files.length > 12) throw new Error('Maksymalnie 12 zdjęć.')
  if ((metadata.category?.length ?? 0) > 80 || (metadata.dateLabel?.length ?? 0) > 80) throw Error('Kategoria i data mogą mieć maksymalnie 80 znaków.')
  if (!placements.some(p => p === 'news' || p === 'activity') || placements.some(p => !['news', 'activity', 'members'].includes(p))) throw Error('Wybierz co najmniej jedną sekcję.')
  const selected = [...new Set<Placement>(['members', ...placements])], visibility = metadata.visibility ?? 'members'
  if (!['members', 'public'].includes(visibility)) throw Error('Nieprawidłowa widoczność.')
  const ref = await addDoc(collection(db, 'announcements'), { subject: subject.trim(), body: body.trim(), kind, authorName, authorUid: uid(), createdAt: serverTimestamp(), placements: selected, visibility, workflowState: 'draft', internalOnly: false, publicStatus: legacyPublicStatus(visibility, 'draft'), photos: [], mainPhoto: '', ready: false, approvedBy: null, approvedAt: null,
    ...(metadata.category !== undefined ? { category: metadata.category.trim() } : {}), ...(metadata.dateLabel !== undefined ? { dateLabel: metadata.dateLabel.trim() } : {}) })
  const photos: string[] = []
  for (const file of files) photos.push(await uploadPublicationPhoto(ref.id, file))
  const state = visibility === 'public' ? 'pending' : 'published'
  await updateDoc(ref, { photos, mainPhoto: photos[mainIndex] ?? '', ready: true, workflowState: state, publicStatus: legacyPublicStatus(visibility, state) })
  return ref.id
}
export async function updatePublication(item: Publication, input: PublicationEditInput) {
  const subject = input.subject.trim(), body = input.body.trim()
  if (!subject || subject.length > 160 || !body || body.length > 10000 || !kinds.includes(input.kind) || input.category.length > 80 || input.dateLabel.length > 80) throw Error('Popraw tytuł, treść, kategorię lub datę wpisu.')
  if (!input.placements.some(p => p === 'news' || p === 'activity') || input.placements.some(value => !['members', 'news', 'activity'].includes(value))) throw Error('Wybierz co najmniej jedną sekcję.')
  const visibility = input.visibility ?? publicationVisibility(item)
  if (!['members', 'public'].includes(visibility) || (item.internalOnly && visibility !== 'members')) throw Error('Nieprawidłowa widoczność.')
  if (input.photos.length > 12 || new Set(input.photos).size !== input.photos.length || (input.photos.length ? !input.photos.includes(input.mainPhoto!) : input.mainPhoto !== null)) throw Error('Wybierz zdjęcie główne i maksymalnie 12 różnych zdjęć.')
  for (const photo of input.photos) {
    if (typeof photo === 'string' && !item.photos.includes(photo)) throw Error('Zdjęcie nie należy do tego wpisu.')
    if (typeof photo !== 'string' && (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || !photo.size || photo.size > 10 * 1024 * 1024)) throw Error('Zdjęcie musi być JPG, PNG lub WebP do 10 MB.')
  }
  const photos: string[] = []
  for (const photo of input.photos) photos.push(typeof photo === 'string' ? photo : await uploadPublicationPhoto(item.id, photo))
  const mainPhoto = photos[input.photos.indexOf(input.mainPhoto!)] ?? ''
  const placements = [...new Set<Placement>(['members', ...input.placements])]
  const ref = doc(db, 'announcements', item.id), editorUid = uid()
  await runTransaction(db, async transaction => {
    const current = await transaction.get(ref)
    if (!current.exists()) throw Error('Wpis nie istnieje.')
    const version = current.data().editVersion ?? 0
    if (version !== (item.editVersion ?? 0)) throw Error('Wpis został zmieniony. Otwórz edycję ponownie, aby nie nadpisać zmian.')
    const state = publicationState(normalizePublication(item.id, current.data()))
    transaction.update(ref, { subject, body, kind: input.kind, category: input.category.trim(), dateLabel: input.dateLabel.trim(), placements, photos, mainPhoto, visibility, workflowState: state, internalOnly: current.data().internalOnly === true,
      publicStatus: legacyPublicStatus(visibility, state),
      editVersion: version + 1, updatedAt: serverTimestamp(), updatedBy: editorUid })
  })
}
export async function createAnnouncement(subject: string, body: string, kind: Kind, authorName: string) {
  return createPublication(subject, body, kind, authorName, ['news'])
}
export async function approvePublication(id: string) {
  const ref = doc(db, 'announcements', id)
  await runTransaction(db, async tx => {
    const current = await tx.get(ref)
    if (!current.exists()) throw Error('Wpis nie istnieje.')
    const item = normalizePublication(id, current.data())
    tx.update(ref, { workflowState: 'published', publicStatus: legacyPublicStatus(publicationVisibility(item), 'published'), approvedBy: uid(), approvedAt: serverTimestamp() })
  })
}
export async function addAnnouncementComment(id: string, body: string, authorName: string) {
  await addDoc(collection(db, 'announcements', id, 'comments'), { body: body.trim(), authorName, authorUid: uid(), createdAt: serverTimestamp() })
}
export async function toggleReaction(id: string, type: Reaction = 'heart') {
  const userUid = uid(), ref = doc(db, 'announcements', id, 'reactions', userUid)
  await runTransaction(db, async transaction => {
    const existing = await transaction.get(ref)
    if (existing.exists() && existing.data().type === type) transaction.delete(ref)
    else transaction.set(ref, { uid: userUid, type, createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(), updatedAt: serverTimestamp() })
  })
}

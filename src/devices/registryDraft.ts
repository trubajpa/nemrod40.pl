/** Offline review model. No Firebase dependency and no persistence side effects. */
export const registryTypes = ['ambona', 'zwyzka', 'pasnik', 'inne'] as const
export type RegistryType = typeof registryTypes[number]
export type PhotoStatus = 'aktualne' | 'archiwalne' | null
export interface RegistryPhoto { path: string; status: PhotoStatus }
export interface RegistryFields {
  type: RegistryType
  number: string | null
  guardianName: string
  rewir: string | null
  location: [number, number] | null
  conditionScore: number | null
  conditionLabel: string | null
  description: string
  defects: string[]
  recommendations: string[]
  sourceStatus: string
  photoPaths: string[]
  primaryPhotoPath: string | null
  photoStatuses: Record<string, PhotoStatus>
}
export interface RegistryDraft extends RegistryFields {
  id: string
  numberCandidate: string | null
  numberNeedsVerification: boolean
  numberStatus: string
  photos: RegistryPhoto[]
  revision: number
  googleMaps: string | null
  editHistory: { revision: number; changedAt: string; before: RegistryFields; after: RegistryFields }[]
}
export const registryEditableFields = ['type', 'number', 'guardianName', 'rewir', 'location', 'conditionScore', 'conditionLabel', 'description', 'defects', 'recommendations', 'sourceStatus', 'photoPaths', 'primaryPhotoPath', 'photoStatuses'] as const
export function editableFields(record: RegistryFields): RegistryFields {
  return structuredClone(Object.fromEntries(registryEditableFields.map(key => [key, record[key]]))) as unknown as RegistryFields
}
const fail = (message: string): never => { throw new Error(message) }
const normalizedNumber = (value: string) => value.trim().toUpperCase()

/** Return a new record, preserving its stable ID, source history, comments and photo catalog. */
export function editRegistryDraft<T extends RegistryDraft>(records: readonly T[], id: string, revision: number, input: RegistryFields, changedAt: string): T {
  const old = records.find(record => record.id === id) ?? fail('Nieznane urządzenie.')
  if (old.revision !== revision) fail('Dane zmieniły się. Otwórz formularz ponownie.')
  if (Object.keys(input).some(key => !registryEditableFields.includes(key as typeof registryEditableFields[number]))) fail('Niedozwolone pole.')
  const next = editableFields(input)
  if (!registryTypes.includes(next.type)) fail('Nieprawidłowy typ.')
  if (next.number !== null && typeof next.number !== 'string') fail('Numer musi być tekstem.')
  next.number = next.number === null || next.number.trim() === '' ? null : normalizedNumber(next.number)
  if (next.number !== null && !/^[0-9][A-Z0-9-]{0,31}$/.test(next.number)) fail('Nieprawidłowy numer; dopuszczalne np. 4A, 4B.')
  if (old.number !== null && next.number === null) fail('Nie usuwaj istniejącego numeru.')
  if (next.number && records.some(record => record.id !== id && record.type === next.type && [record.number, record.numberCandidate].some(number => number && normalizedNumber(number) === next.number))) fail('Numer zajęty lub oczekuje na potwierdzenie dla tego typu.')
  if (next.conditionScore !== null && (!Number.isFinite(next.conditionScore) || next.conditionScore < 0 || next.conditionScore > 5 || next.conditionScore * 2 % 1 !== 0)) fail('Ocena: 0–5 co 0,5 albo brak.')
  if (next.location !== null && (!Array.isArray(next.location) || next.location.length !== 2 || next.location.some(value => !Number.isFinite(value)) || Math.abs(next.location[0]) > 90 || Math.abs(next.location[1]) > 180)) fail('GPS: poprawna para współrzędnych albo brak.')
  for (const key of ['guardianName', 'description', 'sourceStatus'] as const) {
    if (typeof next[key] !== 'string' || next[key].length > 20000) fail('Nieprawidłowy tekst.')
  }
  next.guardianName = next.guardianName.trim() || 'do ustalenia'
  for (const key of ['rewir', 'conditionLabel'] as const) {
    if (next[key] !== null && (typeof next[key] !== 'string' || next[key].length > 200)) fail('Nieprawidłowa etykieta.')
    next[key] = next[key]?.trim() || null
  }
  for (const key of ['defects', 'recommendations', 'photoPaths'] as const) {
    if (!Array.isArray(next[key]) || next[key].some(value => typeof value !== 'string' || value.length > 20000)) fail('Nieprawidłowa lista.')
  }
  const catalog = new Set(old.photos.map(photo => photo.path))
  if (new Set(next.photoPaths).size !== next.photoPaths.length || next.photoPaths.some(path => !catalog.has(path))) fail('Zdjęcie spoza przypisanej galerii lub duplikat.')
  if (next.photoPaths.length ? !next.primaryPhotoPath || !next.photoPaths.includes(next.primaryPhotoPath) : next.primaryPhotoPath !== null) fail('Wybierz zdjęcie główne z galerii.')
  if (!next.photoStatuses || typeof next.photoStatuses !== 'object' || Object.keys(next.photoStatuses).length !== catalog.size || [...catalog].some(path => !Object.hasOwn(next.photoStatuses, path)) || Object.entries(next.photoStatuses).some(([path, status]) => !catalog.has(path) || ![null, 'aktualne', 'archiwalne'].includes(status))) fail('Nieprawidłowe statusy zdjęć.')
  if (!Number.isFinite(Date.parse(changedAt))) fail('Nieprawidłowa data zmiany.')
  const identityChanged = old.type !== next.type || old.number !== next.number
  return {
    ...structuredClone(old), ...next,
    googleMaps: next.location ? `https://maps.google.com/?q=${next.location.join(',')}` : null,
    numberNeedsVerification: old.numberNeedsVerification || identityChanged,
    numberStatus: identityChanged ? 'edited-unconfirmed' : old.numberStatus,
    revision: revision + 1,
    editHistory: [...structuredClone(old.editHistory), { revision: revision + 1, changedAt, before: editableFields(old), after: structuredClone(next) }],
  }
}

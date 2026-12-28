import { describe, expect, it } from 'vitest'
import { editableFields, editRegistryDraft, type RegistryDraft } from './registryDraft'

const fixture = (id = 'stable-id', number = '33'): RegistryDraft & { comments: string[]; sourceHistory: string[] } => ({
  id, number, type: 'ambona', guardianName: 'do ustalenia', rewir: null, location: null,
  conditionScore: null, conditionLabel: '4+', description: 'Opis źródłowy', defects: ['Drabina'], recommendations: ['Sprawdzić'], sourceStatus: 'do ustalenia',
  photoPaths: ['a.jpg', 'b.jpg'], primaryPhotoPath: 'a.jpg', photoStatuses: { 'a.jpg': null, 'b.jpg': 'aktualne' },
  photos: [{ path: 'a.jpg', status: null }, { path: 'b.jpg', status: 'aktualne' }],
  numberCandidate: null, numberNeedsVerification: false, numberStatus: 'source-confirmed', revision: 0, googleMaps: null, editHistory: [], comments: ['Komentarz'], sourceHistory: ['Oględziny'],
})
const date = '2026-09-29T10:00:00.000Z'
describe('offline registry editing', () => {
  it('keeps identity, history, comments and source photo catalog on renumbering', () => {
    const old = fixture(), fields = { ...editableFields(old), number: ' 4b ' }
    const result = editRegistryDraft([old], old.id, 0, fields, date)
    expect(result.number).toBe('4B'); expect(result.id).toBe(old.id)
    expect(result.comments).toEqual(old.comments); expect(result.sourceHistory).toEqual(old.sourceHistory)
    expect(result.photos).toEqual(old.photos); expect(result.editHistory[0].before.number).toBe('33')
    expect(result.numberNeedsVerification).toBe(true); expect(old.number).toBe('33')
  })
  it.each(['4a', '5'])('rejects occupied or reserved number %s', number => {
    const a = fixture(), b = { ...fixture('other', '4A'), numberCandidate: '5' }
    expect(() => editRegistryDraft([a, b], a.id, 0, { ...editableFields(a), number }, date)).toThrow('Numer zajęty')
  })
  it('allows equal number for a different type and checks changing type', () => {
    const a = fixture(), b = { ...fixture('other'), type: 'pasnik' as const }
    expect(() => editRegistryDraft([a, b], a.id, 0, editableFields(a), date)).not.toThrow()
    expect(() => editRegistryDraft([a, b], a.id, 0, { ...editableFields(a), type: 'pasnik' }, date)).toThrow('Numer zajęty')
  })
  it.each([0, 0.5, 3.5, 5, null])('preserves valid or absent score %s and descriptive label', conditionScore => {
    const a = fixture();const result = editRegistryDraft([a], a.id, 0, { ...editableFields(a), conditionScore }, date)
    expect(result.conditionScore).toBe(conditionScore);expect(result.conditionLabel).toBe('4+')
  })
  it.each([-1, 5.5, 3.2, NaN])('rejects score %s', conditionScore => {
    const a = fixture();expect(() => editRegistryDraft([a], a.id, 0, { ...editableFields(a), conditionScore }, date)).toThrow('Ocena')
  })
  it('validates GPS and recomputes map link', () => {
    const a = fixture();expect(() => editRegistryDraft([a], a.id, 0, { ...editableFields(a), location: [91, 22] }, date)).toThrow('GPS')
    expect(editRegistryDraft([a], a.id, 0, { ...editableFields(a), location: [51, 22] }, date).googleMaps).toBe('https://maps.google.com/?q=51,22')
  })
  it('does not archive photos when selecting a cover, preserves excluded references', () => {
    const a = fixture();const result = editRegistryDraft([a], a.id, 0, { ...editableFields(a), primaryPhotoPath: 'b.jpg', photoPaths: ['b.jpg'] }, date)
    expect(result.photos).toEqual(a.photos);expect(result.photoStatuses).toEqual(a.photoStatuses)
  })
  it('rejects an unknown photo and a cover outside the gallery', () => {
    const a = fixture()
    expect(() => editRegistryDraft([a], a.id, 0, { ...editableFields(a), photoPaths: ['unknown.jpg'] }, date)).toThrow('spoza')
    expect(() => editRegistryDraft([a], a.id, 0, { ...editableFields(a), primaryPhotoPath: 'b.jpg', photoPaths: ['a.jpg'] }, date)).toThrow('główne')
  })
  it('rejects stale changes', () => { const a = fixture();expect(() => editRegistryDraft([a], a.id, 1, editableFields(a), date)).toThrow('zmieniły') })
  it('keeps missing numbers and temporary review flags', () => {
    const a = { ...fixture(), number: null, numberNeedsVerification: true }
    expect(editRegistryDraft([a], a.id, 0, editableFields(a), date).number).toBeNull()
    expect(editRegistryDraft([a], a.id, 0, editableFields(a), date).numberNeedsVerification).toBe(true)
  })
})

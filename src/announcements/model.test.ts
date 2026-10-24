import { expect, it } from 'vitest'
import { archive, mergeArchive, normalizePublication, publicationDate, publicationUrl } from './model'
it('zachowuje sześć aktualności, adresy i film oraz nie powiela zaimportowanych wpisów', () => {
  expect(archive).toHaveLength(6)
  expect(archive.some(item => item.video)).toBe(true)
  const imported = { ...archive[0], id: 'imported', subject: 'Nowa przyczepa transportowa' }
  expect(mergeArchive([imported, ...archive.slice(1)], 'news')).toHaveLength(6)
  expect(mergeArchive([imported], 'news')[0].id).toBe('imported')
  expect(mergeArchive([], 'activity')).toHaveLength(0)
})
it('nie przywraca statycznej wersji wpisu wycofanego z sekcji i zachowuje adres po edycji', () => {
  const edited = { ...archive[0], subject: 'Nowy tytuł', body: 'Poprawiona treść', dateLabel: 'wrzesień 2026' }
  expect(publicationUrl(edited)).toBe(publicationUrl(archive[0]))
  expect(publicationDate(edited)).toBe('wrzesień 2026')
  expect(mergeArchive([], 'news')).toEqual([])
  expect(mergeArchive([{ ...edited, placements: ['members'] }], 'news')).toEqual([])
})
it('stare ogłoszenie jest prywatne i zachowuje identyfikator oraz datę', () => {
  const row = normalizePublication('old', { subject: 'Stary wpis', createdAt: { toMillis: () => 42 } })
  expect(row.id).toBe('old'); expect(row.createdAt).toBe(42)
  expect(row.publicStatus).toBe('private'); expect(row.placements).toEqual(['members'])
  expect(row.photos).toEqual([])
})

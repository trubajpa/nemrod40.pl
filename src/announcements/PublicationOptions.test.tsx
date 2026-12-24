import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { PublicationForm } from './PublicationForm'
import { PublicationEditForm } from './PublicationEditForm'
import { archive, publicationState, publicationVisibility, publicationSections } from './model'
const calls = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }))
vi.mock('./repository', () => ({ createPublication: calls.create, updatePublication: calls.update, kinds: ['inne'] }))
vi.mock('../devices/photoStorage', () => ({ photoStorageEnabled: false }))
vi.mock('./PublicationPhoto', () => ({ PublicationPhoto: () => null }))
beforeEach(() => { calls.create.mockReset().mockResolvedValue('new'); calls.update.mockReset().mockResolvedValue(undefined) })
it('nowy wpis ma dokładnie trzy checkboxy i domyślnie prywatną widoczność', () => {
  render(<PublicationForm name="Jan"/>)
  expect(screen.getAllByRole('checkbox')).toHaveLength(3)
  expect(screen.getByLabelText('Aktualności')).toBeChecked()
  expect(screen.getByLabelText('Działalność')).not.toBeChecked()
  expect(screen.getByLabelText('Publiczne')).not.toBeChecked()
  expect(screen.getByText('Odznaczone — dostęp tylko dla zalogowanych członków')).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('Aktualności'))
  expect(screen.getByRole('alert')).toHaveTextContent('Wybierz co najmniej jedną sekcję')
  expect(screen.getByRole('button', { name: 'Zapisz wpis' })).toBeDisabled()
})
it.each(['private', 'pending', 'approved'] as const)('zapis starego wpisu %s odczytuje widoczność bez automatycznej zmiany statusu', async publicStatus => {
  const item = { ...archive[0], kind: 'inne' as const, publicStatus, photos: [], mainPhoto: '' }
  render(<PublicationEditForm item={item} onCancel={vi.fn()} onSaved={vi.fn()}/>)
  expect(screen.getAllByRole('checkbox')).toHaveLength(3)
  expect(screen.getByLabelText('Publiczne')).toHaveProperty('checked', publicStatus !== 'private')
  fireEvent.click(screen.getByText('Zapisz zmiany wpisu'))
  await waitFor(() => expect(calls.update).toHaveBeenCalledWith(item, expect.objectContaining({ visibility: publicStatus === 'private' ? 'members' : 'public', placements: ['news'] })))
  expect(publicationState(item)).toBe(publicStatus === 'pending' ? 'pending' : 'published')
})
it('wewnętrzny materiał nie może otrzymać widoczności publicznej, nawet z dawnym statusem approved', () => {
  const item = { ...archive[0], internalOnly: true }
  render(<PublicationEditForm item={item} onCancel={vi.fn()} onSaved={vi.fn()}/>)
  expect(screen.getByLabelText('Publiczne')).not.toBeChecked()
  expect(screen.getByLabelText('Publiczne')).toBeDisabled()
  expect(publicationVisibility(item)).toBe('members')
  expect(publicationSections({ placements: ['members'] })).toEqual(['news'])
})

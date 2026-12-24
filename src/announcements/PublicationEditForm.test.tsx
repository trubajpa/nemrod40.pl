import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PublicationEditForm } from './PublicationEditForm'
import type { Publication } from './model'
const update = vi.hoisted(() => vi.fn())
vi.mock('./repository', () => ({ updatePublication: update }))
vi.mock('../devices/photoStorage', () => ({ photoStorageEnabled: true }))
vi.mock('./PublicationPhoto', () => ({ PublicationPhoto: ({ path, alt }: { path: string; alt: string }) => <img src={path} alt={alt} /> }))
const item: Publication = { id: 'post', subject: 'Stary tytuł', body: 'Treść', kind: 'czyn', authorName: 'Autor', createdAt: 1000, placements: ['members', 'news'], publicStatus: 'approved', ready: true, photos: ['publications/post/a.jpg', 'publications/post/b.jpg'], mainPhoto: 'publications/post/a.jpg', editVersion: 2 }
beforeEach(() => {
  vi.clearAllMocks(); update.mockResolvedValue(undefined)
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:preview'); static revokeObjectURL = vi.fn() })
})
afterEach(() => vi.unstubAllGlobals())
it('saves title, body, category, placements, selected cover and gallery order without changing identity', async () => {
  const saved = vi.fn()
  render(<PublicationEditForm item={item} onCancel={vi.fn()} onSaved={saved} />)
  fireEvent.change(screen.getByLabelText('Tytuł wpisu'), { target: { value: 'Nowy tytuł' } })
  fireEvent.change(screen.getByLabelText('Treść wpisu'), { target: { value: 'Nowa treść' } })
  fireEvent.change(screen.getByLabelText('Kategoria wpisu'), { target: { value: 'Prace gospodarcze' } })
  fireEvent.click(screen.getByLabelText('Działalność'))
  fireEvent.click(screen.getByRole('button', { name: 'Przesuń zdjęcie 2 wcześniej' }))
  fireEvent.click(screen.getByLabelText('Zdjęcie główne 1'))
  fireEvent.click(screen.getByRole('button', { name: 'Zapisz zmiany wpisu' }))
  await waitFor(() => expect(update).toHaveBeenCalledWith(item, expect.objectContaining({ subject: 'Nowy tytuł', body: 'Nowa treść', category: 'Prace gospodarcze', placements: ['news', 'activity'], visibility: 'public', photos: ['publications/post/b.jpg', 'publications/post/a.jpg'], mainPhoto: 'publications/post/b.jpg' })))
  expect(saved).toHaveBeenCalledOnce()
})
it('previews a new photo locally and releases the blob when cancelling without saving', () => {
  const cancel = vi.fn(), view = render(<PublicationEditForm item={item} onCancel={cancel} onSaved={vi.fn()} />)
  const file = new File(['image'], 'new.jpg', { type: 'image/jpeg' })
  fireEvent.change(screen.getByLabelText('Dodaj zdjęcia do wpisu'), { target: { files: [file] } })
  expect(screen.getByAltText('Nowe zdjęcie: new.jpg')).toHaveAttribute('src', 'blob:preview')
  fireEvent.click(screen.getByText('Anuluj edycję')); expect(cancel).toHaveBeenCalledOnce(); expect(update).not.toHaveBeenCalled()
  view.unmount(); expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
})
it('keeps the opened version and unsaved text when another administrator changes the post', async () => {
  const saved = vi.fn(), view = render(<PublicationEditForm item={item} onCancel={vi.fn()} onSaved={saved} />)
  fireEvent.change(screen.getByLabelText('Treść wpisu'), { target: { value: 'Moje zmiany' } })
  view.rerender(<PublicationEditForm item={{ ...item, editVersion: 3 }} onCancel={vi.fn()} onSaved={saved} />)
  update.mockRejectedValue(Error('Wpis został zmieniony. Otwórz edycję ponownie.'))
  fireEvent.click(screen.getByText('Zapisz zmiany wpisu'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Wpis został zmieniony')
  expect(update.mock.calls[0][0].editVersion).toBe(2)
  expect(screen.getByLabelText('Treść wpisu')).toHaveValue('Moje zmiany'); expect(saved).not.toHaveBeenCalled()
})

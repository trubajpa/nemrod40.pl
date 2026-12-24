import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PublicationForm } from './PublicationForm'
const create = vi.hoisted(() => vi.fn())
vi.mock('../devices/photoStorage', () => ({ photoStorageEnabled: true }))
vi.mock('./repository', () => ({ kinds: ['inne', 'aktualność'], createPublication: create }))
beforeEach(() => { create.mockReset().mockResolvedValue('new') })
it('zachowuje prywatność propozycji członka i jawny wybór miejsc publicznych', async () => {
  render(<PublicationForm name="Jan Testowy"/>)
  expect(screen.getByText(/Tylko dla zalogowanych —/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Tytuł'), { target: { value: 'Ognisko' } })
  fireEvent.change(screen.getByLabelText('Treść'), { target: { value: 'Zapraszamy wszystkich.' } })
  fireEvent.change(screen.getByLabelText('Typ'), { target: { value: 'aktualność' } })
  fireEvent.click(screen.getByLabelText('Działalność'))
  fireEvent.click(screen.getByLabelText('Publiczne')); fireEvent.click(screen.getByText('Zapisz wpis'))
  await waitFor(() => expect(create).toHaveBeenCalledWith('Ognisko', 'Zapraszamy wszystkich.', 'aktualność', 'Jan Testowy', ['news', 'activity'], [], 0, { category: '', dateLabel: '', visibility: 'public' }))
  expect(await screen.findByText(/Wpis dostępny dla członków/)).toBeInTheDocument()
})
it('zachowuje wiele zdjęć, zdjęcie główne i kolejność galerii', async () => {
  render(<PublicationForm name="Jan Testowy"/>)
  const a = new File(['a'], 'a.jpg', { type: 'image/jpeg' }), b = new File(['b'], 'b.jpg', { type: 'image/jpeg' })
  fireEvent.change(screen.getByLabelText(/Zdjęcia \(maksymalnie/), { target: { files: [a, b] } })
  fireEvent.click(screen.getByRole('button', { name: 'Przesuń a.jpg później' }))
  fireEvent.change(screen.getByLabelText('Tytuł'), { target: { value: 'Galeria' } }); fireEvent.change(screen.getByLabelText('Treść'), { target: { value: 'Zdjęcia.' } }); fireEvent.click(screen.getByText('Zapisz wpis'))
  await waitFor(() => expect(create).toHaveBeenCalledWith('Galeria', 'Zdjęcia.', 'inne', 'Jan Testowy', ['news'], [b, a], 1, { category: '', dateLabel: '', visibility: 'members' }))
})

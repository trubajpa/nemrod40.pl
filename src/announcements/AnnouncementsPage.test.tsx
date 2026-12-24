import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AnnouncementsPage } from './AnnouncementsPage'
import { archive } from './model'
const mocks = vi.hoisted(() => ({ auth: vi.fn(), subscribe: vi.fn(), create: vi.fn() }))
vi.mock('../auth/useAuth', () => ({ useAuth: mocks.auth }))
vi.mock('../devices/photoStorage', () => ({ photoStorageEnabled: true }))
vi.mock('./PublicationPhoto', () => ({ PublicationPhoto: () => null }))
vi.mock('./repository', () => ({ kinds: ['inne', 'aktualność'], subscribeNews: mocks.subscribe, createPublication: mocks.create }))
const member = { user: { uid: 'member' }, profile: { displayName: 'Jan Testowy' }, isActiveMember: true, loading: false, role: 'member' }
beforeEach(() => {
  vi.clearAllMocks(); mocks.auth.mockReturnValue(member)
  mocks.subscribe.mockImplementation((_member, next) => { next([archive[0], { ...archive[1], id: 'private', legacySlug: undefined, subject: 'Wewnętrzny wpis', publicStatus: 'private', placements: ['members'] }]); return vi.fn() })
  mocks.create.mockResolvedValue('new')
})
const view = () => render(<MemoryRouter><AnnouncementsPage/></MemoryRouter>)
it('członek ma jedną listę także prywatnych wpisów pod stałymi adresami', () => {
  view()
  expect(mocks.subscribe).toHaveBeenCalledWith(true, expect.any(Function), expect.any(Function))
  expect(screen.getByRole('link', { name: /Wewnętrzny wpis/ })).toHaveAttribute('href', '/aktualnosci/wpis/private')
  expect(screen.getByRole('link', { name: name => name.includes(archive[0].subject) })).toHaveAttribute('href', `/aktualnosci/${archive[0].legacySlug}`)
  expect(screen.queryByRole('button', { name: 'Dodaj aktualność' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Zaproponuj aktualność' })).toBeInTheDocument()
})
it('administrator dodaje aktualność na liście, bez osobnego panelu', async () => {
  mocks.auth.mockReturnValue({ ...member, role: 'admin' }); view()
  fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktualność' }))
  expect(screen.getByLabelText('Aktualności')).toBeChecked()
  fireEvent.change(screen.getByLabelText('Tytuł'), { target: { value: 'Ognisko' } })
  fireEvent.change(screen.getByLabelText('Treść'), { target: { value: 'Zapraszamy.' } })
  fireEvent.click(screen.getByText('Zapisz wpis'))
  await waitFor(() => expect(mocks.create).toHaveBeenCalledWith('Ognisko', 'Zapraszamy.', 'inne', 'Jan Testowy', ['news'], [], 0, { category: '', dateLabel: '', visibility: 'members' }))
})
it('gość używa zapytania publicznego i nie dostaje formularza', () => {
  mocks.auth.mockReturnValue({ user: null, isActiveMember: false, loading: false })
  mocks.subscribe.mockImplementation((_member, next) => { next([archive[0]]); return vi.fn() }); view()
  expect(mocks.subscribe).toHaveBeenCalledWith(false, expect.any(Function), expect.any(Function))
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
it('wylogowanie natychmiast usuwa poprzednią prywatną listę, zanim przyjdzie odpowiedź publiczna', () => {
  const { rerender } = view(); expect(screen.getByText('Wewnętrzny wpis')).toBeInTheDocument()
  mocks.auth.mockReturnValue({ user: null, isActiveMember: false, loading: false }); mocks.subscribe.mockImplementation(() => vi.fn())
  rerender(<MemoryRouter><AnnouncementsPage/></MemoryRouter>)
  expect(screen.queryByText('Wewnętrzny wpis')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Wczytujemy')
})
it('błąd listy nie pokazuje kopii danych', () => {
  mocks.subscribe.mockImplementation((_member, _next, error) => { error(); return vi.fn() }); view()
  expect(screen.getByRole('alert')).toHaveTextContent('Nie udało się odczytać aktualności')
  expect(screen.queryByText(archive[0].subject)).not.toBeInTheDocument()
})

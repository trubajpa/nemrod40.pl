import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { PublicationDetail } from './PublicationDetail'
import { archive, type Publication } from './model'
const subscribe = vi.hoisted(() => vi.fn())
const mocks = vi.hoisted(() => ({ auth: vi.fn(), details: vi.fn(), update: vi.fn(), approve: vi.fn(), comment: vi.fn(), toggle: vi.fn() }))
vi.mock('../auth/useAuth', () => ({ useAuth: mocks.auth }))
vi.mock('./repository', () => ({ kinds: ['inne', 'aktualność'], subscribePublication: subscribe, subscribeDetails: mocks.details, updatePublication: mocks.update, approvePublication: mocks.approve, addAnnouncementComment: mocks.comment, toggleReaction: mocks.toggle }))
vi.mock('./PublicationPhoto', () => ({ PublicationPhoto: ({ path, alt }: { path: string; alt: string }) => <img src={path} alt={alt} /> }))
beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockReturnValue({ isActiveMember: false, user: null })
  subscribe.mockImplementation((_id, next) => { next(archive[0]); return vi.fn() })
  mocks.details.mockImplementation((_id, comments, votes) => { comments([{ id: 'c', body: 'Zachowany komentarz', authorName: 'Autor', createdAt: 1000 }]); votes([]); return vi.fn() })
  mocks.update.mockResolvedValue(undefined); mocks.approve.mockResolvedValue(undefined); mocks.comment.mockResolvedValue(undefined); mocks.toggle.mockResolvedValue(undefined)
})
it('shows edited server content at the same legacy ID and hides a withdrawn article', () => {
  let emit: (item: Publication | null) => void = () => {}
  subscribe.mockImplementation((_id, next) => { emit = next; next({ ...archive[0], subject: 'Poprawiony tytuł', body: 'Poprawiony tekst', dateLabel: 'wrzesień 2026' }); return vi.fn() })
  render(<MemoryRouter><PublicationDetail id={archive[0].id} /></MemoryRouter>)
  expect(subscribe).toHaveBeenCalledWith(archive[0].id, expect.any(Function), expect.any(Function))
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Poprawiony tytuł')
  expect(screen.getByText('Poprawiony tekst')).toBeInTheDocument()
  act(() => emit({ ...archive[0], publicStatus: 'pending' }))
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Wpis niedostępny')
  expect(screen.queryByText('Poprawiony tekst')).not.toBeInTheDocument()
})
it('does not reveal the static archive after an access error', () => {
  subscribe.mockImplementation((_id, _next, error) => { error(); return vi.fn() })
  render(<MemoryRouter><PublicationDetail id={archive[0].id} /></MemoryRouter>)
  expect(screen.getByText('Wpis niedostępny')).toBeInTheDocument()
  expect(screen.queryByText(archive[0].subject)).not.toBeInTheDocument()
})
const member = { isActiveMember: true, user: { uid: 'member' }, profile: { displayName: 'Jan' }, role: 'member' }
const view = () => render(<MemoryRouter><PublicationDetail id={archive[0].id}/></MemoryRouter>)
it('każdy admin edytuje cudzą aktualność bezpośrednio pod jej treścią i zatwierdza zmiany', async () => {
  mocks.auth.mockReturnValue({ ...member, role: 'admin' }); view()
  fireEvent.click(screen.getByRole('button', { name: 'Edytuj' }))
  fireEvent.change(screen.getByLabelText('Tytuł wpisu'), { target: { value: 'Poprawiony wpis' } })
  fireEvent.click(screen.getByText('Zapisz zmiany wpisu'))
  await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ id: archive[0].id, authorName: archive[0].authorName }), expect.objectContaining({ subject: 'Poprawiony wpis' })))
  act(() => subscribe.mock.calls[0][1]({ ...archive[0], publicStatus: 'pending' }))
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(archive[0].subject)
  fireEvent.click(screen.getByRole('button', { name: 'Zatwierd\u017a publikacj\u0119' }))
  await waitFor(() => expect(mocks.approve).toHaveBeenCalledWith(archive[0].id))
})
it('członek komentuje i reaguje pod aktualnością bez prawa do edycji', async () => {
  mocks.auth.mockReturnValue(member); view()
  expect(screen.getByText('Zachowany komentarz')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edytuj' })).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Komentarz'), { target: { value: 'Będę.' } }); fireEvent.click(screen.getByText('Dodaj komentarz'))
  await waitFor(() => expect(mocks.comment).toHaveBeenCalledWith(archive[0].id, 'Będę.', 'Jan'))
  fireEvent.click(screen.getByRole('button', { name: 'Serduszko' }))
  await waitFor(() => expect(mocks.toggle).toHaveBeenCalledWith(archive[0].id))
})
it('gość nie odczytuje dyskusji, nie komentuje i nie edytuje', () => {
  view(); expect(mocks.details).not.toHaveBeenCalled()
  expect(screen.queryByLabelText('Komentarz')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edytuj' })).not.toBeInTheDocument()
})
it('places visibility and administrator editing after the discussion beside the return link', () => {
  mocks.auth.mockReturnValue({ ...member, role: 'admin' }); view()
  const bar = screen.getByRole('group', { name: 'Nawigacja i ustawienia publikacji' })
  expect(bar).toContainElement(screen.getByRole('button', { name: 'Edytuj' }))
  expect(bar).toContainElement(screen.getByRole('link', { name: 'Wróć do aktualności' }))
  expect(bar).toContainElement(screen.getByText('Publikacja publiczna'))
  expect(screen.getByText('Zachowany komentarz').compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})
it('wylogowanie usuwa prywatną treść oraz dyskusję z otwartego widoku', () => {
  mocks.auth.mockReturnValue(member)
  subscribe.mockImplementation((_id, next) => { next({ ...archive[0], publicStatus: 'private' }); return vi.fn() })
  const { rerender } = view(); expect(screen.getByText('Zachowany komentarz')).toBeInTheDocument()
  mocks.auth.mockReturnValue({ isActiveMember: false, user: null }); subscribe.mockImplementation(() => vi.fn())
  rerender(<MemoryRouter><PublicationDetail id={archive[0].id}/></MemoryRouter>)
  expect(screen.queryByText(archive[0].body)).not.toBeInTheDocument()
  expect(screen.queryByText('Zachowany komentarz')).not.toBeInTheDocument()
})
it('odmowa zapisu komentarza zachowuje jego treść i pokazuje komunikat', async () => {
  mocks.auth.mockReturnValue(member); mocks.comment.mockRejectedValue(new Error('permission-denied')); view()
  fireEvent.change(screen.getByLabelText('Komentarz'), { target: { value: 'Będę.' } }); fireEvent.click(screen.getByText('Dodaj komentarz'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się zapisać')
  expect(screen.getByLabelText('Komentarz')).toHaveValue('Będę.')
})

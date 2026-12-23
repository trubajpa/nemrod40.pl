import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { Navigation } from './Navigation'

const mocks = vi.hoisted(() => ({ useAuth: vi.fn(), logout: vi.fn() }))
vi.mock('../auth/useAuth', () => ({ useAuth: mocks.useAuth }))
beforeEach(() => {
  mocks.logout.mockReset().mockResolvedValue(undefined)
  mocks.useAuth.mockReturnValue({ user: null, role: null, isActiveMember: false, loading: false, logout: mocks.logout })
})
const renderNav = () => render(<MemoryRouter><Navigation/></MemoryRouter>)

it('gość ma dwie grupy i logowanie, bez wejścia do strefy ani danych członków', () => {
  renderNav()
  expect(screen.getByText('O kole', { selector: 'summary' })).toBeInTheDocument()
  expect(screen.getByText('Informacje', { selector: 'summary' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Zaloguj się' })).toHaveAttribute('href', '/logowanie')
  expect(screen.queryByText('Strefa członkowska')).not.toBeInTheDocument()
  expect(screen.queryByText('Forum')).not.toBeInTheDocument()
  expect(screen.queryByText('Rejestr urządzeń łowieckich')).not.toBeInTheDocument()
})

it.each(['member', 'admin'])('%s dostaje istniejące widoki; tylko administrator zarządza użytkownikami', async role => {
  mocks.useAuth.mockReturnValue({ user: { email: 'member@example.test' }, role, isActiveMember: true, loading: false, logout: mocks.logout })
  renderNav()
  await userEvent.click(screen.getByText('Informacje', { selector: 'summary' }))
  expect(screen.getByRole('link', { name: 'Rejestr urządzeń łowieckich' })).toHaveAttribute('href', '/panel/urzadzenia')
  expect(screen.getByRole('link', { name: 'Forum' })).toHaveAttribute('href', '/forum')
  expect(screen.getByRole('link', { name: 'Aktualności' })).toHaveAttribute('href', '/aktualnosci')
  expect(screen.queryByText('Ogłoszenia')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Otwórz menu' }))
  await userEvent.click(screen.getByLabelText('Menu konta'))
  expect(screen.getByRole('button', { name: 'Otwórz menu' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('link', { name: 'Moje konto' })).toHaveAttribute('href', '/konto')
  expect(screen.queryByText('Zarządzanie użytkownikami') !== null).toBe(role === 'admin')
  await userEvent.click(screen.getByRole('button', { name: 'Wyloguj się' }))
  expect(mocks.logout).toHaveBeenCalledOnce()
})

it('podmenu pozwala przejść Tab do linku, Escape oddaje fokus; menu telefonu zamyka się po wyborze', async () => {
  renderNav()
  const summary = screen.getByText('O kole', { selector: 'summary' })
  summary.focus()
  // jsdom does not implement native summary activation by Enter/Space.
  // Opening uses the native disclosure; Tab and Escape are exercised below.
  await userEvent.click(summary)
  expect(summary.closest('details')).toHaveAttribute('open')
  await userEvent.tab()
  expect(screen.getByRole('link', { name: 'Historia i tradycja' })).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  expect(summary.closest('details')).not.toHaveAttribute('open')
  expect(summary).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Otwórz menu' }))
  await userEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Kontakt' }))
  expect(screen.getByRole('button', { name: 'Otwórz menu' })).toHaveAttribute('aria-expanded', 'false')
})

it('kliknięcie poza nagłówkiem zamyka menu, a błąd wylogowania jest czytelny', async () => {
  mocks.useAuth.mockReturnValue({ user: { email: 'member@example.test' }, role: 'member', isActiveMember: true, logout: mocks.logout })
  mocks.logout.mockRejectedValue(new Error('offline'))
  renderNav()
  await userEvent.click(screen.getByLabelText('Menu konta'))
  await userEvent.click(screen.getByRole('button', { name: 'Wyloguj się' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się wylogować')
  fireEvent.pointerDown(document.body)
  expect(screen.getByLabelText('Menu konta').closest('details')).not.toHaveAttribute('open')
})

import { render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import App from './App'
vi.mock('./navigation/Navigation', () => ({ Navigation: () => null }))
vi.mock('./auth/useAuth', () => ({ useAuth: () => ({ user: null, isActiveMember: false, loading: false }) }))
vi.mock('./announcements/AnnouncementsPage', () => ({ AnnouncementsPage: () => { const location = useLocation(); return <h1>Aktualności {location.pathname}</h1> } }))
vi.mock('./announcements/PublicationDetail', () => ({ PublicationDetail: ({ id }: { id: string }) => <h1>Publikacja {id}</h1> }))
vi.mock('./pages/LoginPage', () => ({ LoginPage: () => <h1>Logowanie</h1> }))
beforeEach(() => vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined))
it.each(['/panel/informacje', '/panel/ogloszenia'])('stary adres %s prowadzi do wspólnych Aktualności także dla gościa', path => {
  render(<MemoryRouter initialEntries={[path]}><App/></MemoryRouter>)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Aktualności /aktualnosci')
})
it.each([['/aktualnosci/stary-slug', 'legacy-stary-slug'], ['/aktualnosci/wpis/niezmienne-id', 'niezmienne-id']])('zachowuje identyfikator publikacji pod adresem %s', (path, id) => {
  render(<MemoryRouter initialEntries={[path]}><App/></MemoryRouter>)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Publikacja ' + id)
})
it('rejestr pozostaje chroniony po scaleniu list aktualności', () => {
  render(<MemoryRouter initialEntries={['/panel/urzadzenia']}><App/></MemoryRouter>)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Logowanie')
})

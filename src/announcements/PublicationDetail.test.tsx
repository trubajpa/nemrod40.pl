import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { PublicationDetail } from './PublicationDetail'
import { archive, type Publication } from './model'
const subscribe = vi.hoisted(() => vi.fn())
vi.mock('./repository', () => ({ subscribePublication: subscribe }))
vi.mock('./PublicationPhoto', () => ({ PublicationPhoto: ({ path, alt }: { path: string; alt: string }) => <img src={path} alt={alt} /> }))
beforeEach(() => vi.clearAllMocks())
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

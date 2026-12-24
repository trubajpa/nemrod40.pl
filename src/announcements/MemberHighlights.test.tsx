import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { MemberHighlights } from './MemberHighlights'
import { ProtectedVideo } from './ProtectedVideo'
import { archive } from './model'
const mocks = vi.hoisted(() => ({ auth: vi.fn(), subscribe: vi.fn(), blob: vi.fn() }))
vi.mock('../auth/useAuth', () => ({ useAuth: mocks.auth }))
vi.mock('./repository', () => ({ subscribeHighlights: mocks.subscribe }))
vi.mock('../lib/storagePhotos', () => ({ storagePhotoBlob: mocks.blob }))
vi.mock('./PublicationPhoto', () => ({ PublicationPhoto: () => null }))
beforeEach(() => {
  vi.clearAllMocks(); mocks.auth.mockReturnValue({ isActiveMember: false })
  mocks.subscribe.mockImplementation((_area, next) => { next([{ ...archive[0], subject: 'Protected title', body: 'Protected body', photos: [] }]); return vi.fn() })
  mocks.blob.mockResolvedValue('blob:private')
  URL.revokeObjectURL = vi.fn()
})
it('does not request internal metadata as a guest and removes it immediately at logout', () => {
  const { rerender } = render(<MemoryRouter><MemberHighlights area="home"/></MemoryRouter>)
  expect(mocks.subscribe).not.toHaveBeenCalled(); expect(screen.queryByText('Protected title')).not.toBeInTheDocument()
  mocks.auth.mockReturnValue({ isActiveMember: true }); rerender(<MemoryRouter><MemberHighlights area="home"/></MemoryRouter>)
  expect(screen.getByText('Protected title')).toBeInTheDocument()
  mocks.auth.mockReturnValue({ isActiveMember: false }); rerender(<MemoryRouter><MemberHighlights area="home"/></MemoryRouter>)
  expect(screen.queryByText('Protected body')).not.toBeInTheDocument()
})
it('never loads a legacy public movie or any movie for a guest', () => {
  const { rerender, container } = render(<ProtectedVideo path="/videos/old.mp4"/>)
  expect(container).toBeEmptyDOMElement(); expect(mocks.blob).not.toHaveBeenCalled()
  mocks.auth.mockReturnValue({ isActiveMember: true }); rerender(<ProtectedVideo path="/videos/old.mp4"/>)
  expect(screen.getByRole('status')).toBeInTheDocument(); expect(container.querySelector('video')).toBeNull()
  expect(mocks.blob).not.toHaveBeenCalled()
})
it('loads an authenticated blob only on demand and revokes it without starting playback', async () => {
  mocks.auth.mockReturnValue({ isActiveMember: true })
  const path = `memberMedia/fixture/${'a'.repeat(64)}.mp4`
  const { container, unmount } = render(<ProtectedVideo path={path}/>)
  expect(mocks.blob).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button'))
  await waitFor(() => expect(container.querySelector('video')).toHaveAttribute('src', 'blob:private'))
  expect(mocks.blob).toHaveBeenCalledWith(path)
  expect(container.querySelector('video')).not.toHaveAttribute('autoplay')
  act(() => unmount()); expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:private')
})

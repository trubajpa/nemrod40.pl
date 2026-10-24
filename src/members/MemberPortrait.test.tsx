import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import { MemberPortrait } from './MemberPortrait'
import { validPortraitPath } from './directory'
const mocks = vi.hoisted(() => ({ blob: vi.fn() }))
vi.mock('../lib/storagePhotos', () => ({ storagePhotoBlob: mocks.blob }))
afterEach(() => { cleanup(); vi.restoreAllMocks(); mocks.blob.mockReset() })
const path = `memberPortraits/verified-uid/${'a'.repeat(64)}.png`
it('accepts only the verified UID path and rejects public and cross-user paths', () => {
  expect(validPortraitPath('verified-uid', path)).toBe(true)
  for (const invalid of ['https://example.test/portrait.png', '/images/portrait.png', path.replace('verified-uid', 'another-uid')]) {
    expect(validPortraitPath('verified-uid', invalid)).toBe(false)
  }
})
it('reads a protected blob and releases it on unmount', async () => {
  mocks.blob.mockResolvedValue('blob:private-portrait')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const view = render(<MemberPortrait uid="verified-uid" path={path} />)
  await waitFor(() => expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:private-portrait'))
  view.unmount()
  expect(revoke).toHaveBeenCalledWith('blob:private-portrait')
})
it('does not fetch a portrait for a different UID or reveal a failed read', async () => {
  const view = render(<MemberPortrait uid="different" path={path} />)
  expect(mocks.blob).not.toHaveBeenCalled()
  mocks.blob.mockRejectedValue(Error('Denied'))
  view.rerender(<MemberPortrait uid="verified-uid" path={path} />)
  await waitFor(() => expect(mocks.blob).toHaveBeenCalledOnce())
  expect(view.container.querySelector('img')).toBeNull()
})

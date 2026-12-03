import { afterEach, describe, expect, it, vi } from 'vitest'
import { __testOnly, isNewerVersion } from '../update.js'

describe('isNewerVersion', () => {
  it('compares patch versions numerically instead of lexically', () => {
    expect(isNewerVersion('0.1.10', '0.1.9')).toBe(true)
    expect(isNewerVersion('0.1.9', '0.1.10')).toBe(false)
    expect(isNewerVersion('0.10.0', '0.2.0')).toBe(true)
    expect(isNewerVersion('0.2.0', '0.10.0')).toBe(false)
  })

  it('treats equal versions as not newer', () => {
    expect(isNewerVersion('0.1.19', '0.1.19')).toBe(false)
    expect(isNewerVersion('v0.1.19', '0.1.19')).toBe(false)
  })

  it('accepts a v prefix and ignores prerelease suffixes', () => {
    expect(isNewerVersion('v0.2.0', '0.1.19')).toBe(true)
    expect(isNewerVersion('1.0.0-beta.1', '0.9.9')).toBe(true)
    expect(isNewerVersion('1.0.0-beta.1', '1.0.0')).toBe(false)
  })

  it('rejects malformed versions instead of guessing', () => {
    expect(isNewerVersion('abc', '0.1.0')).toBe(false)
    expect(isNewerVersion('0.1', '0.1.0')).toBe(false)
    expect(isNewerVersion('1.2.x', '1.2.0')).toBe(false)
    expect(isNewerVersion('', '0.1.0')).toBe(false)
  })

  it('uses the first three numeric parts', () => {
    expect(isNewerVersion('1.2.3.4', '1.2.3')).toBe(false)
    expect(isNewerVersion('1.2.4.0', '1.2.3')).toBe(true)
  })
})

describe('extractReleaseAssets', () => {
  it('extracts sha256 digests for android, windows, and macos installers', () => {
    const out = __testOnly.extractReleaseAssets('v0.2.1', [
      {
        browser_download_url:
          'https://github.com/YangJin-Lei/my-whale/releases/download/v0.2.1/my-whale-v0.2.1-android.apk',
        digest: 'sha256:aaaa1111',
      },
      {
        browser_download_url:
          'https://github.com/YangJin-Lei/my-whale/releases/download/v0.2.1/my-whale_0.2.1_x64-setup.exe',
        digest: 'sha256:bbbb2222',
      },
      {
        browser_download_url:
          'https://github.com/YangJin-Lei/my-whale/releases/download/v0.2.1/my-whale_0.2.1_aarch64.dmg',
        digest: 'sha256:cccc3333',
      },
    ])
    expect(out.androidSha256).toBe('aaaa1111')
    expect(out.windowsSha256).toBe('bbbb2222')
    expect(out.macosSha256).toBe('cccc3333')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('rejects unverified newer tags when release tag verification fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input.includes('version.json')) {
          return new Response(JSON.stringify({ tag_name: 'v9.9.9' }), { status: 200 })
        }
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })
      })
    )
    const meta = await __testOnly.fetchLatestReleaseMeta()
    expect(meta).toBeNull()
  })

  it('falls back to available version manifest when tag verification hits GitHub rate limit (403)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input.includes('version.json')) {
          return new Response(JSON.stringify({ tag_name: 'v9.9.9' }), { status: 200 })
        }
        if (input.includes('api.github.com')) {
          return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), {
            status: 403,
          })
        }
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })
      })
    )
    const meta = await __testOnly.fetchLatestReleaseMeta()
    expect(meta).not.toBeNull()
    expect(meta?.tag).toBe('v9.9.9')
  })
})

import { create } from 'zustand'
import { openExternal } from './links.js'
import { useSettings } from './settings.js'

const DISMISSED_KEY = 'chat-demo:dismissed-update-version'
export const RELEASES_PAGE_URL = 'https://github.com/YangJin-Lei/my-whale/releases'
const RELEASES_API_URL = 'https://api.github.com/repos/YangJin-Lei/my-whale/releases/latest'
const PAGES_VERSION_URL = 'https://yangjin-lei.github.io/my-whale/version.json'
const FASTLY_JSDELIVR_PKG_URL =
  'https://fastly.jsdelivr.net/gh/YangJin-Lei/my-whale@main/web/package.json'
const GCORE_JSDELIVR_PKG_URL =
  'https://gcore.jsdelivr.net/gh/YangJin-Lei/my-whale@main/web/package.json'
const RAW_PACKAGE_URL =
  'https://raw.githubusercontent.com/YangJin-Lei/my-whale/main/web/package.json'
const DEFAULT_MIRROR_FALLBACKS = ['https://ghfast.top/', 'https://gh-proxy.com/']

const readCurrentVersion = (): string => {
  if (typeof document === 'undefined') {
    return '0.1.0'
  }
  return (
    document.querySelector('meta[name="application-version"]')?.getAttribute('content')?.trim() ||
    '0.1.0'
  )
}

export const CURRENT_VERSION = readCurrentVersion()

const parseSemver = (raw: string): [number, number, number] | null => {
  const clean = raw.trim().replace(/^v/i, '').split('-')[0] ?? ''
  const parts = clean.split('.')
  if (parts.length < 3) {
    return null
  }
  const major = Number(parts[0])
  const minor = Number(parts[1])
  const patch = Number(parts[2])
  if (!Number.isInteger(major) || !Number.isInteger(minor) || !Number.isInteger(patch)) {
    return null
  }
  return [major, minor, patch]
}

export const isNewerVersion = (candidate: string, current: string): boolean => {
  const a = parseSemver(candidate)
  const b = parseSemver(current)
  if (!a || !b) {
    return false
  }
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) {
      return a[i] > b[i]
    }
  }
  return false
}

const readDismissed = (): string | null => {
  try {
    return localStorage.getItem(DISMISSED_KEY)
  } catch {
    return null
  }
}

export type ReleaseAssets = {
  androidUrls: string[]
  androidSha256?: string
  windowsUrls: string[]
  windowsSha256?: string
  macosUrls: string[]
  macosSha256?: string
}

export type NativeAppInfo = {
  packageName: string
  versionCode: number
  versionName: string
  signingCertSha256: string
  expectedReleaseCertSha256: string
  isFormalReleaseCert: boolean
  gitCommitSha: string
  buildTimeUtc: string
}

export type InAppUpdateOutcome = 'installer_opened' | 'needs_permission'

export type InAppUpdater = {
  downloadAndInstall: (
    meta: { tag: string; assets: ReleaseAssets },
    onProgress: (progress: number | null) => void
  ) => Promise<InAppUpdateOutcome>
  installPending?: () => Promise<InAppUpdateOutcome>
}

let registeredUpdater: InAppUpdater | null = null

export type UpdateStatus = 'idle' | 'checking' | 'available' | 'latest' | 'error'
export type DownloadStatus = 'idle' | 'downloading' | 'installing' | 'needs_permission' | 'error'

type UpdateState = {
  status: UpdateStatus
  latestVersion: string | null
  releaseUrl: string
  releaseAssets: ReleaseAssets | null
  dismissedVersion: string | null
  hasInAppUpdater: boolean
  nativeAppInfo: NativeAppInfo | null
  downloadStatus: DownloadStatus
  downloadProgress: number | null
  downloadError: string | null
}

export const useUpdateStore = create<UpdateState>(() => ({
  status: 'idle',
  latestVersion: null,
  releaseUrl: RELEASES_PAGE_URL,
  releaseAssets: null,
  dismissedVersion: readDismissed(),
  hasInAppUpdater: false,
  nativeAppInfo: null,
  downloadStatus: 'idle',
  downloadProgress: null,
  downloadError: null,
}))

export const setNativeAppInfo = (nativeAppInfo: NativeAppInfo) => {
  useUpdateStore.setState({ nativeAppInfo })
}

export const registerInAppUpdater = (updater: InAppUpdater) => {
  registeredUpdater = updater
  useUpdateStore.setState({ hasInAppUpdater: true })
}

const buildDefaultAssets = (tag: string): ReleaseAssets => {
  const normalizedTag = tag.startsWith('v') ? tag : `v${tag}`
  const ver = normalizedTag.replace(/^v/i, '')
  const base = `${RELEASES_PAGE_URL}/download/${normalizedTag}`
  return {
    androidUrls: [`${base}/my-whale-${normalizedTag}-android.apk`],
    windowsUrls: [`${base}/my-whale_${ver}_x64-setup.exe`, `${base}/my-whale_${ver}_x64_en-US.msi`],
    macosUrls: [`${base}/my-whale_${ver}_aarch64.dmg`],
  }
}

const extractReleaseAssets = (tag: string, rawAssets: unknown): ReleaseAssets => {
  const defaults = buildDefaultAssets(tag)
  if (!Array.isArray(rawAssets)) {
    return defaults
  }
  const entries = rawAssets.filter(
    (item): item is { browser_download_url: string; digest?: unknown } =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as { browser_download_url?: unknown }).browser_download_url === 'string' &&
      (item as { browser_download_url: string }).browser_download_url.startsWith(
        `${RELEASES_PAGE_URL}/`
      )
  )

  const releaseApkEntry = entries.find(
    (e) => e.browser_download_url.endsWith('.apk') && !e.browser_download_url.endsWith('-debug.apk')
  )
  const apks = releaseApkEntry ? [releaseApkEntry.browser_download_url] : []
  const digest =
    typeof releaseApkEntry?.digest === 'string' && releaseApkEntry.digest.startsWith('sha256:')
      ? releaseApkEntry.digest.slice('sha256:'.length).trim()
      : undefined

  const winExes = entries.filter((e) => e.browser_download_url.endsWith('-setup.exe'))
  const winMsis = entries.filter((e) => e.browser_download_url.endsWith('.msi'))
  const winEntries = [...winExes, ...winMsis]
  const dmgs = entries.filter((e) => e.browser_download_url.endsWith('.dmg'))

  const extractSha256 = (entry?: { digest?: unknown }): string | undefined =>
    typeof entry?.digest === 'string' && entry.digest.startsWith('sha256:')
      ? entry.digest.slice('sha256:'.length).trim()
      : undefined

  const windowsSha256 = extractSha256(winEntries[0])
  const macosSha256 = extractSha256(dmgs[0])

  return {
    androidUrls: apks.length > 0 ? apks : defaults.androidUrls,
    ...(digest ? { androidSha256: digest } : {}),
    windowsUrls:
      winEntries.length > 0 ? winEntries.map((e) => e.browser_download_url) : defaults.windowsUrls,
    ...(windowsSha256 ? { windowsSha256 } : {}),
    macosUrls: dmgs.length > 0 ? dmgs.map((e) => e.browser_download_url) : defaults.macosUrls,
    ...(macosSha256 ? { macosSha256 } : {}),
  }
}

let inflight: Promise<void> | null = null

type LatestReleaseMeta = {
  tag: string
  url: string
  assets: ReleaseAssets
  verifiedRelease?: boolean
}

type VerifyTagResult =
  | { status: 'published'; meta: LatestReleaseMeta }
  | { status: 'not_published' | 'unreachable' }

type FetchJsonResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number | null }

const fetchJsonDetailed = async (
  url: string,
  headers?: Record<string, string>
): Promise<FetchJsonResult> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch(url, { headers, signal: controller.signal })
    if (!response.ok) {
      return { ok: false, status: response.status }
    }
    return { ok: true, data: (await response.json()) as Record<string, unknown> }
  } catch {
    return { ok: false, status: null }
  } finally {
    clearTimeout(timer)
  }
}

const fetchJsonWithTimeout = async (url: string, headers?: Record<string, string>) => {
  const result = await fetchJsonDetailed(url, headers)
  return result.ok ? result.data : null
}

const verifyReleaseTagPublished = async (tag: string): Promise<VerifyTagResult> => {
  const tagApi = `https://api.github.com/repos/YangJin-Lei/my-whale/releases/tags/${encodeURIComponent(tag)}`
  const res = await fetchJsonDetailed(tagApi, { Accept: 'application/vnd.github+json' })
  if (!res.ok) {
    return { status: res.status === 404 ? 'not_published' : 'unreachable' }
  }
  const apiData = res.data
  if (!Array.isArray(apiData.assets)) {
    return { status: 'not_published' }
  }
  const hasApk = apiData.assets.some(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as { browser_download_url?: unknown }).browser_download_url === 'string' &&
      (item as { browser_download_url: string }).browser_download_url.endsWith('-android.apk')
  )
  if (!hasApk) {
    return { status: 'not_published' }
  }
  const url =
    typeof apiData.html_url === 'string' && apiData.html_url.startsWith('https://')
      ? apiData.html_url
      : `${RELEASES_PAGE_URL}/tag/${tag}`
  return {
    status: 'published',
    meta: {
      tag,
      url,
      assets: extractReleaseAssets(tag, apiData.assets),
      verifiedRelease: true,
    },
  }
}

const normalizeMirrorPrefix = (raw: string): string | null => {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('https://')) {
    return null
  }
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`
}

const applyMirrorCandidates = (rawUrls: string[]): string[] => {
  const { updateAccelerate, updateMirror } = useSettings.getState()
  if (!updateAccelerate) {
    return rawUrls
  }
  const mirrors = [
    normalizeMirrorPrefix(updateMirror),
    ...DEFAULT_MIRROR_FALLBACKS.map(normalizeMirrorPrefix),
  ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx)

  const expanded: string[] = []
  for (const raw of rawUrls) {
    for (const mirror of mirrors) {
      expanded.push(`${mirror}${raw}`)
    }
  }
  for (const raw of rawUrls) {
    expanded.push(raw)
  }
  return expanded
}

const fetchLatestReleaseMeta = async (): Promise<LatestReleaseMeta | null> => {
  const results = await Promise.all([
    fetchJsonWithTimeout(RELEASES_API_URL, { Accept: 'application/vnd.github+json' }).then(
      (apiData): LatestReleaseMeta | null => {
        if (apiData && typeof apiData.tag_name === 'string' && apiData.tag_name.trim()) {
          const tag = apiData.tag_name.trim()
          const url =
            typeof apiData.html_url === 'string' && apiData.html_url.startsWith('https://')
              ? apiData.html_url
              : RELEASES_PAGE_URL
          const hasApk =
            Array.isArray(apiData.assets) &&
            apiData.assets.some(
              (item) =>
                typeof item === 'object' &&
                item !== null &&
                typeof (item as { browser_download_url?: unknown }).browser_download_url ===
                  'string' &&
                (item as { browser_download_url: string }).browser_download_url.endsWith(
                  '-android.apk'
                )
            )
          if (!hasApk) {
            return null
          }
          return {
            tag,
            url,
            assets: extractReleaseAssets(tag, apiData.assets),
            verifiedRelease: true,
          }
        }
        return null
      }
    ),
    fetchJsonWithTimeout(`${PAGES_VERSION_URL}?t=${Date.now()}`).then(
      (pagesData): LatestReleaseMeta | null => {
        if (pagesData && typeof pagesData.tag_name === 'string' && pagesData.tag_name.trim()) {
          const tag = pagesData.tag_name.trim()
          const url =
            typeof pagesData.url === 'string' && pagesData.url.startsWith('https://')
              ? pagesData.url
              : `${RELEASES_PAGE_URL}/latest`
          return { tag, url, assets: buildDefaultAssets(tag) }
        }
        return null
      }
    ),
    fetchJsonWithTimeout(FASTLY_JSDELIVR_PKG_URL).then((pkg): LatestReleaseMeta | null => {
      if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
        const tag = `v${pkg.version.trim().replace(/^v/i, '')}`
        return { tag, url: `${RELEASES_PAGE_URL}/latest`, assets: buildDefaultAssets(tag) }
      }
      return null
    }),
    fetchJsonWithTimeout(GCORE_JSDELIVR_PKG_URL).then((pkg): LatestReleaseMeta | null => {
      if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
        const tag = `v${pkg.version.trim().replace(/^v/i, '')}`
        return { tag, url: `${RELEASES_PAGE_URL}/latest`, assets: buildDefaultAssets(tag) }
      }
      return null
    }),
  ])

  const verifiedApi = results.find((item) => item?.verifiedRelease) ?? null
  let best: LatestReleaseMeta | null = null
  for (const item of results) {
    if (!item) {
      continue
    }
    if (!best || isNewerVersion(item.tag, best.tag)) {
      best = item
    }
  }
  if (best && !best.verifiedRelease) {
    // 防止 GitHub Pages / main package.json 比 Android CI Release 早产出导致 404；未发布(404/无APK)绝不暴露，限流或超时时回退至已确认版本或可用清单
    const confirmed = await verifyReleaseTagPublished(best.tag)
    if (confirmed.status === 'published') {
      return confirmed.meta
    }
    if (confirmed.status === 'not_published') {
      return verifiedApi
    }
    return verifiedApi ?? best
  }
  if (best) {
    return best
  }

  const rawPkg = await fetchJsonWithTimeout(`${RAW_PACKAGE_URL}?t=${Date.now()}`)
  if (rawPkg && typeof rawPkg.version === 'string' && rawPkg.version.trim()) {
    const tag = `v${rawPkg.version.trim().replace(/^v/i, '')}`
    const confirmed = await verifyReleaseTagPublished(tag)
    return confirmed.status === 'published' ? confirmed.meta : null
  }

  return null
}

export const checkForUpdates = async (manual = false): Promise<void> => {
  if (inflight) {
    return inflight
  }
  if (manual) {
    useUpdateStore.setState({ status: 'checking' })
  }

  inflight = (async () => {
    try {
      const meta = await fetchLatestReleaseMeta()
      if (!meta) {
        if (manual) {
          useUpdateStore.setState({ status: 'error' })
        }
        return
      }
      if (isNewerVersion(meta.tag, CURRENT_VERSION)) {
        useUpdateStore.setState({
          status: 'available',
          latestVersion: meta.tag,
          releaseUrl: meta.url,
          releaseAssets: meta.assets,
        })
      } else {
        useUpdateStore.setState({
          status: 'latest',
          latestVersion: meta.tag,
          releaseUrl: meta.url,
          releaseAssets: meta.assets,
        })
      }
    } catch {
      if (manual) {
        useUpdateStore.setState({ status: 'error' })
      }
    } finally {
      inflight = null
    }
  })()

  return inflight
}

export const startInAppUpdate = async (): Promise<void> => {
  const state = useUpdateStore.getState()
  if (!registeredUpdater) {
    openExternal(state.releaseUrl)
    return
  }
  if (state.downloadStatus === 'downloading' || state.downloadStatus === 'installing') {
    return
  }
  if (state.downloadStatus === 'needs_permission' && registeredUpdater.installPending) {
    await retryPendingInstall()
    return
  }

  const tag = state.latestVersion
  if (!tag) {
    openExternal(state.releaseUrl)
    return
  }

  useUpdateStore.setState({
    downloadStatus: 'downloading',
    downloadProgress: 0,
    downloadError: null,
  })

  try {
    const baseAssets = state.releaseAssets ?? buildDefaultAssets(tag)
    const assets: ReleaseAssets = {
      androidUrls: applyMirrorCandidates(baseAssets.androidUrls),
      ...(baseAssets.androidSha256 ? { androidSha256: baseAssets.androidSha256 } : {}),
      windowsUrls: applyMirrorCandidates(baseAssets.windowsUrls),
      macosUrls: applyMirrorCandidates(baseAssets.macosUrls),
    }
    const outcome = await registeredUpdater.downloadAndInstall({ tag, assets }, (progress) => {
      if (useUpdateStore.getState().downloadStatus === 'downloading') {
        useUpdateStore.setState({ downloadProgress: progress })
      }
    })
    if (outcome === 'needs_permission') {
      useUpdateStore.setState({
        downloadStatus: 'needs_permission',
        downloadProgress: 100,
      })
    } else {
      useUpdateStore.setState({
        downloadStatus: 'installing',
        downloadProgress: 100,
      })
    }
  } catch (error) {
    useUpdateStore.setState({
      downloadStatus: 'error',
      downloadProgress: null,
      downloadError: error instanceof Error ? error.message : String(error),
    })
  }
}

export const retryPendingInstall = async (): Promise<void> => {
  if (!registeredUpdater?.installPending) {
    return
  }
  try {
    const outcome = await registeredUpdater.installPending()
    if (outcome === 'installer_opened') {
      useUpdateStore.setState({ downloadStatus: 'installing', downloadError: null })
    }
  } catch (error) {
    useUpdateStore.setState({
      downloadStatus: 'error',
      downloadError: error instanceof Error ? error.message : String(error),
    })
  }
}

export const dismissUpdateBanner = () => {
  const latest = useUpdateStore.getState().latestVersion
  if (!latest) {
    return
  }
  try {
    localStorage.setItem(DISMISSED_KEY, latest)
  } catch {
    // 忽略存储限制
  }
  useUpdateStore.setState({ dismissedVersion: latest })
}

export const __testOnly = {
  extractReleaseAssets,
  fetchLatestReleaseMeta,
}

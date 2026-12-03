import { create } from 'zustand'
import {
  deleteSessionOfficeArtifact,
  upsertSessionOfficeArtifacts,
  useChatStore,
} from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { extractDocTitleFromMarkdown } from '../../services/office/docxGenerator.js'
import { markdownToSlideDeck } from '../../services/office/pptxGenerator.js'
import {
  extractSessionOfficeArtifacts,
  hashOfficeSource,
} from '../../services/office/sessionArtifacts.js'
import type {
  ExcelCellObject,
  ExcelThemeId,
  ExcelWorkbookData,
  SessionOfficeArtifact,
  SlideDeck,
  SlideItem,
  SlideLayout,
  SlideThemeId,
  WordDocType,
  WordThemeId,
} from '../../services/office/types.js'
import { unpackExcelCell } from '../../services/office/xlsxGenerator.js'

export type OfficeTab = 'ppt' | 'word' | 'excel'

export type WordFieldsPatch = Partial<{
  title: string
  subtitle: string
  author: string
  theme: WordThemeId
  docType: WordDocType
  markdown: string
  includeHeaderFooter: boolean
}>

const MAX_UNDO_PER_SLIDE = 10
const PERSIST_DEBOUNCE_MS = 250

const createDocId = (): string =>
  `doc:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

const createBlankDeck = (title = '新建演示文稿'): SlideDeck => ({
  title,
  subtitle: '',
  author: 'my-whale',
  theme: 'ocean_pro',
  slides: [
    {
      id: `slide-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      layout: 'cover',
      title,
      subtitle: '',
      sectionLabel: 'PRESENTATION',
    },
  ],
})

const createBlankWordArtifact = (): Extract<SessionOfficeArtifact, { kind: 'word' }> => {
  const now = Date.now()
  return {
    id: createDocId(),
    kind: 'word',
    title: '新建 Word 文档',
    subtitle: '',
    author: 'my-whale',
    theme: 'business',
    docType: 'report',
    includeHeaderFooter: true,
    markdown: '# 新建 Word 文档\n\n',
    createdAt: now,
    updatedAt: now,
  }
}

const createBlankPptArtifact = (): Extract<SessionOfficeArtifact, { kind: 'ppt' }> => {
  const now = Date.now()
  const deck = createBlankDeck()
  return {
    id: createDocId(),
    kind: 'ppt',
    title: deck.title,
    createdAt: now,
    updatedAt: now,
    deck,
  }
}

const createBlankWorkbook = (title = '新建电子表格'): ExcelWorkbookData => ({
  title,
  author: 'my-whale',
  theme: 'executive_blue',
  sheets: [
    {
      id: `sheet-${Date.now().toString(36)}`,
      name: '数据表',
      headers: ['项目', '数量', '单价', '金额'],
      rows: [
        ['示例项目 A', { v: 10, input: true }, { v: 120, input: true }, '=B2*C2'],
        ['合计', '=SUM(B2:B2)', '', '=SUM(D2:D2)'],
      ],
      columnFormats: ['general', 'integer', 'currency', 'currency'],
      freezeHeader: true,
      totalRowIndices: [1],
    },
  ],
})

const createBlankExcelArtifact = (): Extract<SessionOfficeArtifact, { kind: 'excel' }> => {
  const now = Date.now()
  const workbook = createBlankWorkbook()
  return {
    id: createDocId(),
    kind: 'excel',
    title: workbook.title,
    createdAt: now,
    updatedAt: now,
    workbook,
  }
}

type OfficeStudioState = {
  open: boolean
  sessionId: string | null
  artifacts: SessionOfficeArtifact[]
  activeArtifactId: string | null
  indexOpen: boolean
  activeTab: OfficeTab
  referenceSourceText: string
  deck: SlideDeck
  selectedSlideIndex: number
  slideUndoHistory: Record<string, SlideItem[]>
  wordTitle: string
  wordSubtitle: string
  wordAuthor: string
  wordTheme: WordThemeId
  wordDocType: WordDocType
  wordMarkdown: string
  wordIncludeHeaderFooter: boolean
  workbook: ExcelWorkbookData
  selectedSheetIndex: number
}

const DEFAULT_PPT_DECK = createBlankDeck()

export const useOfficeStudio = create<OfficeStudioState>(() => ({
  open: false,
  sessionId: null,
  artifacts: [],
  activeArtifactId: null,
  indexOpen: false,
  activeTab: 'ppt',
  referenceSourceText: '',
  deck: DEFAULT_PPT_DECK,
  selectedSlideIndex: 0,
  slideUndoHistory: {},
  wordTitle: '新建 Word 文档',
  wordSubtitle: '',
  wordAuthor: 'my-whale',
  wordTheme: 'business',
  wordDocType: 'report',
  wordMarkdown: '',
  wordIncludeHeaderFooter: true,
  workbook: createBlankWorkbook(),
  selectedSheetIndex: 0,
}))

let persistTimer: ReturnType<typeof setTimeout> | null = null
let pendingPersist: { sessionId: string; artifact: SessionOfficeArtifact } | null = null

export const flushPendingArtifactPersist = () => {
  if (persistTimer !== null) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  if (pendingPersist) {
    const { sessionId, artifact } = pendingPersist
    pendingPersist = null
    upsertSessionOfficeArtifacts(sessionId, [artifact], true)
  }
}

const applyArtifactFields = (
  artifact: SessionOfficeArtifact | null
): Partial<OfficeStudioState> => {
  if (!artifact) {
    return {
      activeArtifactId: null,
      activeTab: 'ppt',
      referenceSourceText: '',
      deck: createBlankDeck(),
      selectedSlideIndex: 0,
      slideUndoHistory: {},
      wordTitle: '新建 Word 文档',
      wordSubtitle: '',
      wordAuthor: 'my-whale',
      wordTheme: 'business',
      wordDocType: 'report',
      wordMarkdown: '',
      wordIncludeHeaderFooter: true,
      workbook: createBlankWorkbook(),
      selectedSheetIndex: 0,
    }
  }
  if (artifact.kind === 'ppt') {
    return {
      activeArtifactId: artifact.id,
      activeTab: 'ppt',
      referenceSourceText: artifact.referenceSourceText ?? '',
      deck: artifact.deck,
      selectedSlideIndex: 0,
      slideUndoHistory: {},
    }
  }
  if (artifact.kind === 'excel') {
    return {
      activeArtifactId: artifact.id,
      activeTab: 'excel',
      referenceSourceText: artifact.referenceSourceText ?? '',
      workbook: artifact.workbook,
      selectedSheetIndex: 0,
    }
  }
  return {
    activeArtifactId: artifact.id,
    activeTab: 'word',
    referenceSourceText: artifact.referenceSourceText ?? '',
    wordTitle: artifact.title,
    wordSubtitle: artifact.subtitle ?? '',
    wordAuthor: artifact.author ?? 'my-whale',
    wordTheme: artifact.theme,
    wordDocType: artifact.docType,
    wordMarkdown: artifact.markdown,
    wordIncludeHeaderFooter: artifact.includeHeaderFooter,
  }
}

const buildActiveSnapshot = (state: OfficeStudioState): SessionOfficeArtifact | null => {
  if (!state.activeArtifactId) {
    return null
  }
  const existing = state.artifacts.find((item) => item.id === state.activeArtifactId)
  if (!existing) {
    return null
  }
  const now = Date.now()
  if (existing.kind === 'ppt') {
    return {
      ...existing,
      title: state.deck.title.trim() || existing.title || 'AI 演示文稿',
      updatedAt: now,
      referenceSourceText: state.referenceSourceText || existing.referenceSourceText,
      deck: state.deck,
    }
  }
  if (existing.kind === 'excel') {
    return {
      ...existing,
      title: state.workbook.title.trim() || existing.title || '智能电子表格',
      updatedAt: now,
      referenceSourceText: state.referenceSourceText || existing.referenceSourceText,
      workbook: state.workbook,
    }
  }
  return {
    ...existing,
    title:
      state.wordTitle.trim() ||
      extractDocTitleFromMarkdown(state.wordMarkdown, existing.title || 'Word 文档'),
    subtitle: state.wordSubtitle,
    author: state.wordAuthor,
    theme: state.wordTheme,
    docType: state.wordDocType,
    includeHeaderFooter: state.wordIncludeHeaderFooter,
    markdown: state.wordMarkdown,
    updatedAt: now,
    referenceSourceText: state.referenceSourceText || existing.referenceSourceText,
  }
}

const commitActiveArtifact = (immediate: boolean) => {
  const state = useOfficeStudio.getState()
  const updated = buildActiveSnapshot(state)
  if (!updated) {
    return
  }
  const nextArtifacts = [updated, ...state.artifacts.filter((item) => item.id !== updated.id)]
  useOfficeStudio.setState({ artifacts: nextArtifacts })
  if (!state.sessionId) {
    return
  }
  if (immediate) {
    if (persistTimer !== null) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
    pendingPersist = null
    upsertSessionOfficeArtifacts(state.sessionId, [updated], true)
    return
  }
  pendingPersist = { sessionId: state.sessionId, artifact: updated }
  upsertSessionOfficeArtifacts(state.sessionId, [updated], false)
  if (persistTimer !== null) {
    clearTimeout(persistTimer)
  }
  persistTimer = setTimeout(() => {
    flushPendingArtifactPersist()
  }, PERSIST_DEBOUNCE_MS)
}

const hasSameArtifactList = (a: SessionOfficeArtifact[], b: SessionOfficeArtifact[]): boolean => {
  if (a.length !== b.length) {
    return false
  }
  return a.every((item, idx) => item.id === b[idx]?.id && item.updatedAt === b[idx]?.updatedAt)
}

/** 切换/新建会话时立即隔离并关闭上一会话的右侧预览状态 */
export const resetOfficePreviewForSession = (nextSessionId: string | null) => {
  flushPendingArtifactPersist()
  useOfficeStudio.setState({
    open: false,
    indexOpen: false,
    sessionId: nextSessionId,
    artifacts: [],
    ...applyArtifactFields(null),
  })
}

/** 从已加载的会话中同步专属文档目录（绝不串入其他会话数据） */
export const syncOfficePreviewFromSession = (session: Session | undefined) => {
  const state = useOfficeStudio.getState()
  if (!session) {
    if (state.sessionId !== null || state.artifacts.length > 0 || state.open) {
      resetOfficePreviewForSession(null)
    }
    return
  }
  const nextArtifacts = extractSessionOfficeArtifacts(session)
  if (state.sessionId !== session.id) {
    flushPendingArtifactPersist()
    useOfficeStudio.setState({
      open: false,
      indexOpen: false,
      sessionId: session.id,
      artifacts: nextArtifacts,
      ...applyArtifactFields(nextArtifacts[0] ?? null),
    })
    return
  }

  const activeStillExists =
    state.activeArtifactId !== null &&
    nextArtifacts.some((item) => item.id === state.activeArtifactId)
  if (
    hasSameArtifactList(state.artifacts, nextArtifacts) &&
    (activeStillExists || !nextArtifacts[0])
  ) {
    return
  }

  useOfficeStudio.setState({
    artifacts: nextArtifacts,
    ...(activeStillExists ? {} : applyArtifactFields(nextArtifacts[0] ?? null)),
  })
}

export const openOfficePreview = (artifactId?: string) => {
  const state = useOfficeStudio.getState()
  if (artifactId) {
    const found = state.artifacts.find((item) => item.id === artifactId)
    if (found) {
      flushPendingArtifactPersist()
      useOfficeStudio.setState({
        open: true,
        ...applyArtifactFields(found),
      })
      return
    }
  }
  if (!state.activeArtifactId && state.artifacts.length > 0) {
    useOfficeStudio.setState({
      open: true,
      ...applyArtifactFields(state.artifacts[0]),
    })
    return
  }
  useOfficeStudio.setState({ open: true })
}

/** LLM 在当前激活会话刚生成完成 PPT / Word 时自动打开右侧预览 */
export const openAutoGeneratedOfficeArtifact = (sessionId: string, artifactId: string) => {
  const session = useChatStore.getState().sessionCache[sessionId]
  if (!session) {
    return
  }
  const nextArtifacts = extractSessionOfficeArtifacts(session)
  const target = nextArtifacts.find((item) => item.id === artifactId) ?? nextArtifacts[0] ?? null
  if (!target) {
    return
  }
  flushPendingArtifactPersist()
  useOfficeStudio.setState({
    open: true,
    indexOpen: false,
    sessionId,
    artifacts: nextArtifacts,
    ...applyArtifactFields(target),
  })
}

export const closeOfficeStudio = () => {
  flushPendingArtifactPersist()
  useOfficeStudio.setState({ open: false })
}

export const toggleOfficeIndex = (force?: boolean) => {
  useOfficeStudio.setState((s) => ({
    indexOpen: typeof force === 'boolean' ? force : !s.indexOpen,
  }))
}

export const selectOfficeArtifact = (artifactId: string) => {
  const state = useOfficeStudio.getState()
  if (state.activeArtifactId === artifactId) {
    useOfficeStudio.setState({ open: true })
    return
  }
  const target = state.artifacts.find((item) => item.id === artifactId)
  if (!target) {
    return
  }
  flushPendingArtifactPersist()
  useOfficeStudio.setState({
    open: true,
    ...applyArtifactFields(target),
  })
}

export const createNewOfficeArtifact = (kind: 'ppt' | 'word' | 'excel') => {
  flushPendingArtifactPersist()
  const state = useOfficeStudio.getState()
  const sessionId = state.sessionId ?? useChatStore.getState().activeId
  const created =
    kind === 'ppt'
      ? createBlankPptArtifact()
      : kind === 'excel'
        ? createBlankExcelArtifact()
        : createBlankWordArtifact()
  const nextArtifacts = [created, ...state.artifacts]
  useOfficeStudio.setState({
    open: true,
    indexOpen: false,
    sessionId,
    artifacts: nextArtifacts,
    ...applyArtifactFields(created),
  })
  if (sessionId) {
    upsertSessionOfficeArtifacts(sessionId, [created], true)
  }
}

export const addGeneratedWorkbookArtifact = (workbook: ExcelWorkbookData, sourceText = '') => {
  flushPendingArtifactPersist()
  const state = useOfficeStudio.getState()
  const sessionId = state.sessionId ?? useChatStore.getState().activeId
  const now = Date.now()
  const created: Extract<SessionOfficeArtifact, { kind: 'excel' }> = {
    id: createDocId(),
    kind: 'excel',
    title: workbook.title.trim() || '智能电子表格',
    createdAt: now,
    updatedAt: now,
    ...(sourceText ? { referenceSourceText: sourceText } : {}),
    workbook,
  }
  useOfficeStudio.setState({
    open: true,
    indexOpen: false,
    sessionId,
    artifacts: [created, ...state.artifacts],
    ...applyArtifactFields(created),
  })
  if (sessionId) {
    upsertSessionOfficeArtifacts(sessionId, [created], true)
  }
}

export const openWorkbookInStudio = (workbook: ExcelWorkbookData, sourceText = '') => {
  flushPendingArtifactPersist()
  const state = useOfficeStudio.getState()
  const sessionId = useChatStore.getState().activeId ?? state.sessionId
  const sourceHash = sourceText ? hashOfficeSource('excel', sourceText) : undefined
  const scopedArtifacts = state.sessionId === sessionId ? state.artifacts : []
  const existing = sourceHash
    ? scopedArtifacts.find((item) => item.sourceHash === sourceHash)
    : undefined

  if (existing) {
    useOfficeStudio.setState({
      open: true,
      sessionId,
      ...applyArtifactFields(existing),
    })
    return
  }

  const now = Date.now()
  const created: Extract<SessionOfficeArtifact, { kind: 'excel' }> = {
    id: createDocId(),
    kind: 'excel',
    title: workbook.title.trim() || '智能电子表格',
    createdAt: now,
    updatedAt: now,
    ...(sourceHash ? { sourceHash } : {}),
    ...(sourceText ? { referenceSourceText: sourceText } : {}),
    workbook,
  }
  useOfficeStudio.setState({
    open: true,
    indexOpen: false,
    sessionId,
    artifacts: [created, ...scopedArtifacts],
    ...applyArtifactFields(created),
  })
  if (sessionId) {
    upsertSessionOfficeArtifacts(sessionId, [created], true)
  }
}

export const setWorkbookTheme = (theme: ExcelThemeId) => {
  useOfficeStudio.setState((s) => ({ workbook: { ...s.workbook, theme } }))
  commitActiveArtifact(true)
}

export const setWorkbookData = (workbook: ExcelWorkbookData) => {
  useOfficeStudio.setState({ workbook, selectedSheetIndex: 0 })
  commitActiveArtifact(true)
}

export const selectExcelSheet = (index: number) => {
  useOfficeStudio.setState((s) => ({
    selectedSheetIndex: Math.max(0, Math.min(index, s.workbook.sheets.length - 1)),
  }))
}

export const updateExcelCell = (
  sheetIndex: number,
  rowIndex: number,
  colIndex: number,
  rawValue: string
) => {
  useOfficeStudio.setState((s) => {
    const sheets = s.workbook.sheets.map((sheet, sIdx) => {
      if (sIdx !== sheetIndex) {
        return sheet
      }
      const nextRows = sheet.rows.map((row, rIdx) => {
        if (rIdx !== rowIndex) {
          return row
        }
        return row.map((cell, cIdx) => {
          if (cIdx !== colIndex) {
            return cell
          }
          const prev = unpackExcelCell(cell)
          const trimmed = rawValue.trim()
          const nextObj: ExcelCellObject = {
            v: null,
            ...(prev.fmt ? { fmt: prev.fmt } : {}),
            ...(prev.bold ? { bold: prev.bold } : {}),
            ...(prev.align ? { align: prev.align } : {}),
          }
          if (trimmed.startsWith('=')) {
            nextObj.f = trimmed
            return nextObj
          }
          const isNumericLiteral =
            trimmed !== '' && !/^0\d+/.test(trimmed) && Number.isFinite(Number(trimmed))
          nextObj.v = isNumericLiteral ? Number(trimmed) : rawValue
          if (prev.input) {
            nextObj.input = true
          }
          return prev.fmt || prev.bold || prev.align || prev.input ? nextObj : nextObj.v
        })
      })
      return { ...sheet, rows: nextRows }
    })
    return { workbook: { ...s.workbook, sheets } }
  })
  commitActiveArtifact(false)
}

export const updateExcelHeader = (sheetIndex: number, colIndex: number, value: string) => {
  useOfficeStudio.setState((s) => ({
    workbook: {
      ...s.workbook,
      sheets: s.workbook.sheets.map((sheet, sIdx) =>
        sIdx === sheetIndex
          ? { ...sheet, headers: sheet.headers.map((h, c) => (c === colIndex ? value : h)) }
          : sheet
      ),
    },
  }))
  commitActiveArtifact(false)
}

export const addExcelRow = (sheetIndex: number) => {
  useOfficeStudio.setState((s) => ({
    workbook: {
      ...s.workbook,
      sheets: s.workbook.sheets.map((sheet, sIdx) =>
        sIdx === sheetIndex
          ? { ...sheet, rows: [...sheet.rows, sheet.headers.map(() => '')] }
          : sheet
      ),
    },
  }))
  commitActiveArtifact(true)
}

export const addExcelSheet = () => {
  useOfficeStudio.setState((s) => {
    const idx = s.workbook.sheets.length + 1
    const nextSheet = {
      id: `sheet-${Date.now().toString(36)}`,
      name: `Sheet${idx}`,
      headers: ['项目', '数值', '备注'],
      rows: [['', { v: 0, input: true }, '']],
      freezeHeader: true,
    }
    return {
      workbook: { ...s.workbook, sheets: [...s.workbook.sheets, nextSheet] },
      selectedSheetIndex: s.workbook.sheets.length,
    }
  })
  commitActiveArtifact(true)
}

export const addGeneratedDeckArtifact = (deck: SlideDeck, sourceText = '') => {
  flushPendingArtifactPersist()
  const state = useOfficeStudio.getState()
  const sessionId = state.sessionId ?? useChatStore.getState().activeId
  const now = Date.now()
  const created: Extract<SessionOfficeArtifact, { kind: 'ppt' }> = {
    id: createDocId(),
    kind: 'ppt',
    title: deck.title.trim() || 'AI 演示文稿',
    createdAt: now,
    updatedAt: now,
    ...(sourceText ? { referenceSourceText: sourceText } : {}),
    deck,
  }
  useOfficeStudio.setState({
    open: true,
    indexOpen: false,
    sessionId,
    artifacts: [created, ...state.artifacts],
    ...applyArtifactFields(created),
  })
  if (sessionId) {
    upsertSessionOfficeArtifacts(sessionId, [created], true)
  }
}

export const addGeneratedWordArtifact = (title: string, markdown: string, sourceText = '') => {
  flushPendingArtifactPersist()
  const state = useOfficeStudio.getState()
  const sessionId = state.sessionId ?? useChatStore.getState().activeId
  const now = Date.now()
  const cleanTitle = title.trim() || extractDocTitleFromMarkdown(markdown, 'Word 文档')
  const created: Extract<SessionOfficeArtifact, { kind: 'word' }> = {
    id: createDocId(),
    kind: 'word',
    title: cleanTitle,
    subtitle: state.wordSubtitle,
    author: state.wordAuthor || 'my-whale',
    theme: state.wordTheme,
    docType: state.wordDocType,
    includeHeaderFooter: state.wordIncludeHeaderFooter,
    markdown,
    createdAt: now,
    updatedAt: now,
    ...(sourceText ? { referenceSourceText: sourceText } : {}),
  }
  useOfficeStudio.setState({
    open: true,
    indexOpen: false,
    sessionId,
    artifacts: [created, ...state.artifacts],
    ...applyArtifactFields(created),
  })
  if (sessionId) {
    upsertSessionOfficeArtifacts(sessionId, [created], true)
  }
}

export const deleteOfficeArtifact = (artifactId: string) => {
  if (pendingPersist?.artifact.id === artifactId) {
    if (persistTimer !== null) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
    pendingPersist = null
  } else {
    flushPendingArtifactPersist()
  }
  const state = useOfficeStudio.getState()
  const nextArtifacts = state.artifacts.filter((item) => item.id !== artifactId)
  const removingActive = state.activeArtifactId === artifactId
  useOfficeStudio.setState({
    artifacts: nextArtifacts,
    ...(removingActive ? applyArtifactFields(nextArtifacts[0] ?? null) : {}),
  })
  if (state.sessionId) {
    deleteSessionOfficeArtifact(state.sessionId, artifactId)
  }
}

export const openDeckInStudio = (deck: SlideDeck, sourceText = '') => {
  flushPendingArtifactPersist()
  const state = useOfficeStudio.getState()
  const sessionId = useChatStore.getState().activeId ?? state.sessionId
  const sourceHash = sourceText ? hashOfficeSource('ppt', sourceText) : undefined
  const scopedArtifacts = state.sessionId === sessionId ? state.artifacts : []
  const existing = sourceHash
    ? scopedArtifacts.find((item) => item.sourceHash === sourceHash)
    : undefined

  if (existing) {
    useOfficeStudio.setState({
      open: true,
      sessionId,
      ...applyArtifactFields(existing),
    })
    return
  }

  const now = Date.now()
  const created: Extract<SessionOfficeArtifact, { kind: 'ppt' }> = {
    id: createDocId(),
    kind: 'ppt',
    title: deck.title.trim() || 'AI 演示文稿',
    createdAt: now,
    updatedAt: now,
    ...(sourceHash ? { sourceHash } : {}),
    ...(sourceText ? { referenceSourceText: sourceText } : {}),
    deck,
  }
  useOfficeStudio.setState({
    open: true,
    indexOpen: false,
    sessionId,
    artifacts: [created, ...scopedArtifacts],
    ...applyArtifactFields(created),
  })
  if (sessionId) {
    upsertSessionOfficeArtifacts(sessionId, [created], true)
  }
}

export const openPptFromMarkdown = (markdown: string, titleHint?: string) => {
  const currentTheme = useOfficeStudio.getState().deck.theme
  const deck = markdownToSlideDeck(markdown, {
    title: titleHint,
    theme: currentTheme,
  })
  addGeneratedDeckArtifact(deck, markdown)
}

export const openWordFromMarkdown = (markdown: string, titleHint?: string) => {
  flushPendingArtifactPersist()
  const state = useOfficeStudio.getState()
  const sessionId = useChatStore.getState().activeId ?? state.sessionId
  const sourceHash = hashOfficeSource('word', markdown)
  const scopedArtifacts = state.sessionId === sessionId ? state.artifacts : []
  const existing = scopedArtifacts.find((item) => item.sourceHash === sourceHash)

  if (existing) {
    useOfficeStudio.setState({
      open: true,
      sessionId,
      ...applyArtifactFields(existing),
    })
    return
  }

  const wordTitle = titleHint?.trim() || extractDocTitleFromMarkdown(markdown, 'Word 文档')
  const now = Date.now()
  const created: Extract<SessionOfficeArtifact, { kind: 'word' }> = {
    id: createDocId(),
    kind: 'word',
    title: wordTitle,
    subtitle: '',
    author: 'my-whale',
    theme: 'business',
    docType: 'report',
    includeHeaderFooter: true,
    markdown,
    createdAt: now,
    updatedAt: now,
    sourceHash,
    referenceSourceText: markdown,
  }
  useOfficeStudio.setState({
    open: true,
    indexOpen: false,
    sessionId,
    artifacts: [created, ...scopedArtifacts],
    ...applyArtifactFields(created),
  })
  if (sessionId) {
    upsertSessionOfficeArtifacts(sessionId, [created], true)
  }
}

export const updateWordFields = (patch: WordFieldsPatch, immediate = false) => {
  if (Object.keys(patch).length === 0) {
    return
  }
  useOfficeStudio.setState({
    ...(patch.title !== undefined ? { wordTitle: patch.title } : {}),
    ...(patch.subtitle !== undefined ? { wordSubtitle: patch.subtitle } : {}),
    ...(patch.author !== undefined ? { wordAuthor: patch.author } : {}),
    ...(patch.theme !== undefined ? { wordTheme: patch.theme } : {}),
    ...(patch.docType !== undefined ? { wordDocType: patch.docType } : {}),
    ...(patch.markdown !== undefined ? { wordMarkdown: patch.markdown } : {}),
    ...(patch.includeHeaderFooter !== undefined
      ? { wordIncludeHeaderFooter: patch.includeHeaderFooter }
      : {}),
  })
  commitActiveArtifact(immediate)
}

export const setDeckTheme = (theme: SlideThemeId) => {
  useOfficeStudio.setState((s) => ({ deck: { ...s.deck, theme } }))
  commitActiveArtifact(true)
}

export const selectSlide = (index: number) => {
  useOfficeStudio.setState((s) => ({
    selectedSlideIndex: Math.max(0, Math.min(index, s.deck.slides.length - 1)),
  }))
}

export const updateCurrentSlide = (patch: Partial<SlideItem>) => {
  useOfficeStudio.setState((s) => {
    const slides = s.deck.slides.map((item, idx) =>
      idx === s.selectedSlideIndex ? { ...item, ...patch } : item
    )
    const nextTitle =
      s.selectedSlideIndex === 0 && typeof patch.title === 'string' && patch.title.trim()
        ? patch.title.trim()
        : s.deck.title
    return { deck: { ...s.deck, title: nextTitle, slides } }
  })
  commitActiveArtifact(false)
}

/** 整页替换当前幻灯片（通常由 AI 改版触发），自动记录撤销栈 */
export const replaceCurrentSlideWithUndo = (nextSlide: SlideItem) => {
  useOfficeStudio.setState((s) => {
    const current = s.deck.slides[s.selectedSlideIndex]
    if (!current) {
      return s
    }
    const prevStack = s.slideUndoHistory[current.id] ?? []
    const nextStack = [...prevStack, current].slice(-MAX_UNDO_PER_SLIDE)
    const slides = s.deck.slides.map((item, idx) =>
      idx === s.selectedSlideIndex ? nextSlide : item
    )
    const nextTitle =
      s.selectedSlideIndex === 0 && nextSlide.title.trim() ? nextSlide.title.trim() : s.deck.title
    return {
      deck: { ...s.deck, title: nextTitle, slides },
      slideUndoHistory: { ...s.slideUndoHistory, [current.id]: nextStack },
    }
  })
  commitActiveArtifact(true)
}

export const undoCurrentSlide = () => {
  useOfficeStudio.setState((s) => {
    const current = s.deck.slides[s.selectedSlideIndex]
    if (!current) {
      return s
    }
    const stack = s.slideUndoHistory[current.id] ?? []
    if (stack.length === 0) {
      return s
    }
    const prevSlide = stack[stack.length - 1]
    const nextStack = stack.slice(0, -1)
    const slides = s.deck.slides.map((item, idx) =>
      idx === s.selectedSlideIndex ? prevSlide : item
    )
    return {
      deck: { ...s.deck, slides },
      slideUndoHistory: { ...s.slideUndoHistory, [current.id]: nextStack },
    }
  })
  commitActiveArtifact(true)
}

export const addSlideAfterCurrent = (layout: SlideLayout = 'bullets') => {
  useOfficeStudio.setState((s) => {
    const insertAt = Math.min(s.deck.slides.length, s.selectedSlideIndex + 1)
    const newSlide: SlideItem = {
      id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      layout,
      title: '新增页面',
      bullets: ['核心要点一：说明具体背景或行动项', '核心要点二：补充支撑数据或预期成果'],
    }
    const slides = [...s.deck.slides.slice(0, insertAt), newSlide, ...s.deck.slides.slice(insertAt)]
    return { deck: { ...s.deck, slides }, selectedSlideIndex: insertAt }
  })
  commitActiveArtifact(true)
}

export const duplicateCurrentSlide = () => {
  useOfficeStudio.setState((s) => {
    const cur = s.deck.slides[s.selectedSlideIndex]
    if (!cur) {
      return s
    }
    const copy: SlideItem = {
      ...cur,
      id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${cur.title} (副本)`,
    }
    const insertAt = s.selectedSlideIndex + 1
    const slides = [...s.deck.slides.slice(0, insertAt), copy, ...s.deck.slides.slice(insertAt)]
    return { deck: { ...s.deck, slides }, selectedSlideIndex: insertAt }
  })
  commitActiveArtifact(true)
}

export const deleteCurrentSlide = () => {
  useOfficeStudio.setState((s) => {
    if (s.deck.slides.length <= 1) {
      return s
    }
    const slides = s.deck.slides.filter((_, idx) => idx !== s.selectedSlideIndex)
    const nextIdx = Math.min(s.selectedSlideIndex, slides.length - 1)
    return { deck: { ...s.deck, slides }, selectedSlideIndex: nextIdx }
  })
  commitActiveArtifact(true)
}

export const moveCurrentSlide = (direction: -1 | 1) => {
  useOfficeStudio.setState((s) => {
    const from = s.selectedSlideIndex
    const to = from + direction
    if (to < 0 || to >= s.deck.slides.length) {
      return s
    }
    const slides = [...s.deck.slides]
    const [moved] = slides.splice(from, 1)
    slides.splice(to, 0, moved)
    return { deck: { ...s.deck, slides }, selectedSlideIndex: to }
  })
  commitActiveArtifact(true)
}

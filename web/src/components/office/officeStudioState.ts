import { create } from 'zustand'
import { extractDocTitleFromMarkdown } from '../../services/office/docxGenerator.js'
import { markdownToSlideDeck } from '../../services/office/pptxGenerator.js'
import type {
  SlideDeck,
  SlideItem,
  SlideLayout,
  SlideThemeId,
  WordDocType,
  WordThemeId,
} from '../../services/office/types.js'

export type OfficeTab = 'ppt' | 'word'

const MAX_UNDO_PER_SLIDE = 10

const createDefaultDeck = (): SlideDeck => ({
  title: '年度产品与技术路线规划',
  subtitle: '以智能化、高可靠与跨端一致体验为核心',
  author: 'my-whale',
  theme: 'ocean_pro',
  slides: [
    {
      id: 'init-1',
      layout: 'cover',
      title: '年度产品与技术路线规划',
      subtitle: '以智能化、高可靠与跨端一致体验为核心',
      sectionLabel: 'PRESENTATION',
      notes: '各位好，今天我们重点汇报下一阶段的整体产品规划、核心技术能力与落地节奏。',
    },
    {
      id: 'init-2',
      layout: 'agenda',
      title: '目录导览',
      sectionLabel: 'AGENDA',
      bullets: [
        '现状洞察：业务增长与用户高频需求分析',
        '核心指标：效率提升与成本优化目标',
        '方案架构：多端协同与本地优先安全体系',
        '实施路线：分阶段里程碑与风险控制',
      ],
    },
    {
      id: 'init-3',
      layout: 'metrics',
      title: '核心预期指标',
      sectionLabel: 'METRICS',
      metrics: [
        { value: '3.5x', label: '文档交付提效', detail: 'AI 直出 + 实时编辑' },
        { value: '99.9%', label: '离线可用率', detail: '本地存储零云依赖' },
        { value: '-42%', label: 'Token 缓存成本', detail: '前缀命中与分层压缩' },
      ],
      bullets: ['支持一键导出合规 .docx 与 .pptx，兼容 Office / WPS / LibreOffice'],
    },
    {
      id: 'init-4',
      layout: 'closing',
      title: '感谢聆听',
      subtitle: '欢迎输入任意主题，点击「AI 生成」创作完整演示文稿',
    },
  ],
})

const DEFAULT_WORD_MD = `# 项目方案汇报

> 本文档可直接导出为排版规范的 Word（\`.docx\`）文件，支持多级标题、列表、代码块、引用与表格。

## 一、核心目标

- **效率优先**：将对话成果或主题构想直接转换为结构化正式文档。
- **离线可靠**：纯前端本地生成标准 OOXML 文档，无需上传隐私内容。
- **跨端一致**：Windows / macOS / Android 均支持一键保存与分享。

## 二、阶段规划

| 阶段 | 核心交付 | 验收标准 | 周期 |
| --- | --- | --- | --- |
| 第一阶段 | 需求拆解与原型确认 | 完成核心链路评审 | W1 - W2 |
| 第二阶段 | 引擎开发与多端适配 | 全端测试 100% 通过 | W3 - W4 |
| 第三阶段 | 灰度和正式上线 | 稳定运行无严重异常 | W5 |
`

type OfficeStudioState = {
  open: boolean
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
}

export const useOfficeStudio = create<OfficeStudioState>(() => ({
  open: false,
  activeTab: 'ppt',
  referenceSourceText: '',
  deck: createDefaultDeck(),
  selectedSlideIndex: 0,
  slideUndoHistory: {},
  wordTitle: '项目方案汇报',
  wordSubtitle: '',
  wordAuthor: 'my-whale',
  wordTheme: 'business',
  wordDocType: 'report',
  wordMarkdown: DEFAULT_WORD_MD,
  wordIncludeHeaderFooter: true,
}))

export const openOfficeStudio = (tab: OfficeTab = 'ppt') => {
  useOfficeStudio.setState({ open: true, activeTab: tab })
}

export const closeOfficeStudio = () => {
  useOfficeStudio.setState({ open: false })
}

export const setOfficeTab = (activeTab: OfficeTab) => {
  useOfficeStudio.setState({ activeTab })
}

export const openDeckInStudio = (deck: SlideDeck, sourceText = '') => {
  useOfficeStudio.setState({
    open: true,
    activeTab: 'ppt',
    referenceSourceText: sourceText,
    deck,
    selectedSlideIndex: 0,
    slideUndoHistory: {},
  })
}

export const openPptFromMarkdown = (markdown: string, titleHint?: string) => {
  const currentTheme = useOfficeStudio.getState().deck.theme
  const deck = markdownToSlideDeck(markdown, {
    title: titleHint,
    theme: currentTheme,
  })
  useOfficeStudio.setState({
    open: true,
    activeTab: 'ppt',
    referenceSourceText: markdown,
    deck,
    selectedSlideIndex: 0,
    slideUndoHistory: {},
  })
}

export const openWordFromMarkdown = (markdown: string, titleHint?: string) => {
  const wordTitle = titleHint?.trim() || extractDocTitleFromMarkdown(markdown)
  useOfficeStudio.setState({
    open: true,
    activeTab: 'word',
    referenceSourceText: markdown,
    wordTitle,
    wordMarkdown: markdown,
  })
}

export const setDeckTheme = (theme: SlideThemeId) => {
  useOfficeStudio.setState((s) => ({ deck: { ...s.deck, theme } }))
}

export const setDeckData = (deck: SlideDeck) => {
  useOfficeStudio.setState({ deck, selectedSlideIndex: 0, slideUndoHistory: {} })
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
}

export type WordThemeId = 'business' | 'academic' | 'minimal'

export type WordDocType = 'report' | 'academic' | 'minutes' | 'summary'

export type WordThemeConfig = {
  id: WordThemeId
  nameZh: string
  nameEn: string
  primaryHex: string
  accentHex: string
  textHex: string
  mutedHex: string
  borderHex: string
  tableHeaderBg: string
  tableStripeBg: string
  codeBg: string
  quoteBg: string
  bodyFont: string
  headingFont: string
  codeFont: string
}

export const WORD_THEMES: Record<WordThemeId, WordThemeConfig> = {
  business: {
    id: 'business',
    nameZh: '商务蓝',
    nameEn: 'Executive Blue',
    primaryHex: '1E3A8A',
    accentHex: '2563EB',
    textHex: '1F2937',
    mutedHex: '64748B',
    borderHex: 'CBD5E1',
    tableHeaderBg: '1E3A8A',
    tableStripeBg: 'F1F5F9',
    codeBg: 'F8FAFC',
    quoteBg: 'EFF6FF',
    bodyFont: 'Microsoft YaHei',
    headingFont: 'Microsoft YaHei',
    codeFont: 'Consolas',
  },
  academic: {
    id: 'academic',
    nameZh: '学术墨黑',
    nameEn: 'Academic Ink',
    primaryHex: '111827',
    accentHex: '374151',
    textHex: '111827',
    mutedHex: '4B5563',
    borderHex: 'D1D5DB',
    tableHeaderBg: '1F2937',
    tableStripeBg: 'F9FAFB',
    codeBg: 'F3F4F6',
    quoteBg: 'F9FAFB',
    bodyFont: 'SimSun',
    headingFont: 'Microsoft YaHei',
    codeFont: 'Consolas',
  },
  minimal: {
    id: 'minimal',
    nameZh: '极简森绿',
    nameEn: 'Minimal Emerald',
    primaryHex: '0F5132',
    accentHex: '059669',
    textHex: '1E293B',
    mutedHex: '64748B',
    borderHex: 'D1FAE5',
    tableHeaderBg: '065F46',
    tableStripeBg: 'ECFDF5',
    codeBg: 'F8FAFC',
    quoteBg: 'ECFDF5',
    bodyFont: 'Microsoft YaHei',
    headingFont: 'Microsoft YaHei',
    codeFont: 'Consolas',
  },
}

export type WordDocOptions = {
  title?: string
  subtitle?: string
  author?: string
  theme?: WordThemeId
  includeTitleBlock?: boolean
  includeHeaderFooter?: boolean
}

export type SlideThemeId =
  | 'ocean_pro'
  | 'minimal_light'
  | 'tech_dark'
  | 'warm_creative'
  | 'academic_green'
  | 'royal_purple'

export type SlideThemePalette = {
  id: SlideThemeId
  nameZh: string
  nameEn: string
  bg: string
  surface: string
  surfaceAlt: string
  primary: string
  accent: string
  text: string
  muted: string
  border: string
  onPrimary: string
  isDark: boolean
  coverBg: string
  coverText: string
  coverMuted: string
}

export const SLIDE_THEMES: Record<SlideThemeId, SlideThemePalette> = {
  ocean_pro: {
    id: 'ocean_pro',
    nameZh: '深海商务',
    nameEn: 'Ocean Executive',
    bg: 'F8FAFC',
    surface: 'FFFFFF',
    surfaceAlt: 'EFF6FF',
    primary: '1D4ED8',
    accent: '0EA5E9',
    text: '0F172A',
    muted: '475569',
    border: 'CBD5E1',
    onPrimary: 'FFFFFF',
    isDark: false,
    coverBg: '0F172A',
    coverText: 'F8FAFC',
    coverMuted: '94A3B8',
  },
  minimal_light: {
    id: 'minimal_light',
    nameZh: '极简留白',
    nameEn: 'Minimalist White',
    bg: 'FFFFFF',
    surface: 'F8FAFC',
    surfaceAlt: 'F1F5F9',
    primary: '18181B',
    accent: '3B82F6',
    text: '18181B',
    muted: '52525B',
    border: 'E4E4E7',
    onPrimary: 'FFFFFF',
    isDark: false,
    coverBg: '18181B',
    coverText: 'FAFAFA',
    coverMuted: 'A1A1AA',
  },
  tech_dark: {
    id: 'tech_dark',
    nameZh: '科技暗夜',
    nameEn: 'Cyber Midnight',
    bg: '0B1120',
    surface: '111C33',
    surfaceAlt: '172554',
    primary: '38BDF8',
    accent: '818CF8',
    text: 'F1F5F9',
    muted: '94A3B8',
    border: '1E293B',
    onPrimary: '0B1120',
    isDark: true,
    coverBg: '060B16',
    coverText: 'F8FAFC',
    coverMuted: '94A3B8',
  },
  warm_creative: {
    id: 'warm_creative',
    nameZh: '暖阳创意',
    nameEn: 'Warm Coral',
    bg: 'FFFBF5',
    surface: 'FFFFFF',
    surfaceAlt: 'FFF1E6',
    primary: 'EA580C',
    accent: 'F59E0B',
    text: '292524',
    muted: '57534E',
    border: 'FED7AA',
    onPrimary: 'FFFFFF',
    isDark: false,
    coverBg: '7C2D12',
    coverText: 'FFF7ED',
    coverMuted: 'FDBA74',
  },
  academic_green: {
    id: 'academic_green',
    nameZh: '学术墨绿',
    nameEn: 'Forest Academic',
    bg: 'F6FAF8',
    surface: 'FFFFFF',
    surfaceAlt: 'ECFDF5',
    primary: '047857',
    accent: '10B981',
    text: '064E3B',
    muted: '475569',
    border: 'A7F3D0',
    onPrimary: 'FFFFFF',
    isDark: false,
    coverBg: '064E3B',
    coverText: 'ECFDF5',
    coverMuted: 'A7F3D0',
  },
  royal_purple: {
    id: 'royal_purple',
    nameZh: '优雅紫金',
    nameEn: 'Royal Violet',
    bg: 'FAF8FF',
    surface: 'FFFFFF',
    surfaceAlt: 'F3E8FF',
    primary: '6D28D9',
    accent: 'D97706',
    text: '1E1B4B',
    muted: '4C1D95',
    border: 'DDD6FE',
    onPrimary: 'FFFFFF',
    isDark: false,
    coverBg: '2E1065',
    coverText: 'FAF5FF',
    coverMuted: 'DDD6FE',
  },
}

export type SlideLayout =
  | 'cover'
  | 'agenda'
  | 'bullets'
  | 'two_column'
  | 'cards'
  | 'metrics'
  | 'table'
  | 'timeline'
  | 'quote'
  | 'chart'
  | 'image_text'
  | 'custom'
  | 'closing'

export type SlideCardStyle = 'solid' | 'outlined' | 'soft' | 'minimal'

export type SlideStyleOverride = {
  bgColor?: string
  surfaceColor?: string
  primaryColor?: string
  accentColor?: string
  textColor?: string
  mutedColor?: string
  borderColor?: string
  align?: 'left' | 'center' | 'right'
  titleScale?: 'sm' | 'md' | 'lg'
  cardStyle?: SlideCardStyle
  columnsCount?: 1 | 2 | 3
  showHeaderBar?: boolean
  showFooter?: boolean
}

export type SlideCustomBlockKind = 'card' | 'stat' | 'callout' | 'text' | 'list'

export type SlideCustomBlock = {
  kind: SlideCustomBlockKind
  /** 相对内容区的百分比坐标 0..100 */
  x: number
  y: number
  w: number
  h: number
  title?: string
  value?: string
  body?: string
  items?: string[]
  bgColor?: string
  textColor?: string
  accentColor?: string
  align?: 'left' | 'center' | 'right'
}

export type SlideColumn = {
  heading: string
  items: string[]
}

export type SlideCard = {
  title: string
  body: string
}

export type SlideMetric = {
  value: string
  label: string
  detail?: string
}

export type SlideTable = {
  headers: string[]
  rows: string[][]
}

export type SlideTimelineStep = {
  step: string
  title: string
  detail: string
}

export type SlideQuote = {
  text: string
  author?: string
}

export type SlideChartType = 'bar' | 'hbar' | 'line' | 'pie'

export type SlideChartSeries = {
  name: string
  values: number[]
  color?: string
}

export type SlideChartSpec = {
  chartType: SlideChartType
  categories: string[]
  series: SlideChartSeries[]
  unit?: string
  showValues?: boolean
}

export type SlideImageItem = {
  fileId?: string
  dataUrl?: string
  caption?: string
  fit?: 'cover' | 'contain'
}

export type SlideItem = {
  id: string
  layout: SlideLayout
  title: string
  subtitle?: string
  sectionLabel?: string
  bullets?: string[]
  columns?: [SlideColumn, SlideColumn]
  cards?: SlideCard[]
  metrics?: SlideMetric[]
  table?: SlideTable
  timeline?: SlideTimelineStep[]
  quote?: SlideQuote
  chart?: SlideChartSpec
  images?: SlideImageItem[]
  imagePosition?: 'right' | 'left' | 'top'
  blocks?: SlideCustomBlock[]
  style?: SlideStyleOverride
  notes?: string
}

export type SlideDeck = {
  title: string
  subtitle?: string
  author?: string
  theme: SlideThemeId
  slides: SlideItem[]
}

export type ExcelThemeId = 'executive_blue' | 'emerald_finance' | 'slate_modern'

export type ExcelThemeConfig = {
  id: ExcelThemeId
  nameZh: string
  nameEn: string
  headerBg: string
  headerText: string
  zebraBg: string
  totalBg: string
  borderHex: string
  accentHex: string
  inputHex: string
  textHex: string
}

export const EXCEL_THEMES: Record<ExcelThemeId, ExcelThemeConfig> = {
  executive_blue: {
    id: 'executive_blue',
    nameZh: '商务深蓝',
    nameEn: 'Executive Blue',
    headerBg: '1E3A8A',
    headerText: 'FFFFFF',
    zebraBg: 'F8FAFC',
    totalBg: 'EFF6FF',
    borderHex: 'CBD5E1',
    accentHex: '2563EB',
    inputHex: '1D4ED8',
    textHex: '0F172A',
  },
  emerald_finance: {
    id: 'emerald_finance',
    nameZh: '财务森绿',
    nameEn: 'Finance Emerald',
    headerBg: '065F46',
    headerText: 'FFFFFF',
    zebraBg: 'F0FDF4',
    totalBg: 'ECFDF5',
    borderHex: 'A7F3D0',
    accentHex: '059669',
    inputHex: '1D4ED8',
    textHex: '1E293B',
  },
  slate_modern: {
    id: 'slate_modern',
    nameZh: '极简石墨',
    nameEn: 'Modern Slate',
    headerBg: '18181B',
    headerText: 'FFFFFF',
    zebraBg: 'F4F4F5',
    totalBg: 'E4E4E7',
    borderHex: 'D4D4D8',
    accentHex: '3F3F46',
    inputHex: '1D4ED8',
    textHex: '18181B',
  },
}

export type ExcelNumberFormat = 'general' | 'number' | 'integer' | 'currency' | 'percent'

export type ExcelCellObject = {
  v: string | number | boolean | null
  f?: string
  fmt?: ExcelNumberFormat
  bold?: boolean
  input?: boolean
  align?: 'left' | 'center' | 'right'
}

export type ExcelCellInput = string | number | boolean | null | ExcelCellObject

export type ExcelSheetData = {
  id: string
  name: string
  headers: string[]
  rows: ExcelCellInput[][]
  columnFormats?: ExcelNumberFormat[]
  freezeHeader?: boolean
  totalRowIndices?: number[]
}

export type ExcelWorkbookData = {
  title: string
  author?: string
  theme: ExcelThemeId
  sheets: ExcelSheetData[]
}

export type SessionOfficeArtifact =
  | {
      id: string
      kind: 'ppt'
      title: string
      createdAt: number
      updatedAt: number
      sourceHash?: string
      sourceMessageId?: string
      sourceBlockIndex?: number
      referenceSourceText?: string
      deck: SlideDeck
    }
  | {
      id: string
      kind: 'word'
      title: string
      subtitle?: string
      author?: string
      theme: WordThemeId
      docType: WordDocType
      includeHeaderFooter: boolean
      markdown: string
      createdAt: number
      updatedAt: number
      sourceHash?: string
      sourceMessageId?: string
      sourceBlockIndex?: number
      referenceSourceText?: string
    }
  | {
      id: string
      kind: 'excel'
      title: string
      createdAt: number
      updatedAt: number
      sourceHash?: string
      sourceMessageId?: string
      sourceBlockIndex?: number
      referenceSourceText?: string
      workbook: ExcelWorkbookData
    }

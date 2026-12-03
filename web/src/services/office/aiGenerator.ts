import { streamMessage } from '../api/client.js'
import { getActiveApiKey, hasConfiguredActiveApi, type Locale } from '../settings.js'
import { extractDocTitleFromMarkdown } from './docxGenerator.js'
import { markdownToSlideDeck, normalizeSlideDeck, normalizeSlideItem } from './pptxGenerator.js'
import { PPTX_DESIGN_SKILL, XLSX_DESIGN_SKILL } from './skills/index.js'
import type {
  ExcelThemeId,
  ExcelWorkbookData,
  SlideDeck,
  SlideItem,
  SlideThemeId,
  WordDocType,
} from './types.js'
import { normalizeWorkbookData, parseWorkbookFromCodeBlock } from './xlsxGenerator.js'

const tryExtractDeckJson = (raw: string): unknown | null => {
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()
  const firstBrace = cleaned.indexOf('{')
  const lastBrace = cleaned.lastIndexOf('}')
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    return null
  }
  const slice = cleaned.slice(firstBrace, lastBrace + 1)
  try {
    return JSON.parse(slice) as unknown
  } catch {
    return null
  }
}

const collectStreamText = async ({
  systemPrompt,
  userPrompt,
  signal,
  onPartial,
}: {
  systemPrompt: string
  userPrompt: string
  signal: AbortSignal
  onPartial?: (text: string) => void
}): Promise<string> => {
  if (!hasConfiguredActiveApi()) {
    throw new Error('NO_API_KEY')
  }
  const apiKey = getActiveApiKey()
  let fullText = ''
  const events = streamMessage(
    apiKey,
    {
      model: 'deepseek-flash',
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
      thinking: { type: 'disabled' },
      safety_check: { level: 'high' },
    },
    signal
  )
  for await (const event of events) {
    if (event.type !== 'content_block_delta') {
      continue
    }
    if (event.delta.type === 'text_delta') {
      fullText += event.delta.text
      onPartial?.(fullText)
    }
  }
  return fullText.trim()
}

export const generateSlideDeckWithAi = async ({
  topic,
  slideCount,
  theme,
  locale,
  referenceText,
  signal,
  onProgress,
}: {
  topic: string
  slideCount: number
  theme: SlideThemeId
  locale: Locale
  referenceText?: string
  signal: AbortSignal
  onProgress?: (chars: number) => void
}): Promise<SlideDeck> => {
  const isZh = locale === 'zh-CN'
  const safeTopic = topic.trim() || (isZh ? '智能演示文稿' : 'Presentation')
  const count = Math.min(20, Math.max(5, Math.round(slideCount)))

  const systemPrompt = isZh
    ? [
        '你是一名资深商业咨询顾问与 PPT 信息架构师。请直接输出严格合法的 JSON 对象（不要任何解释文字或 Markdown 围栏之外的内容）。',
        'JSON Schema：',
        '{',
        '  "title": "主标题",',
        '  "subtitle": "副标题/受众说明",',
        '  "slides": [',
        '    {',
        '      "layout": "cover | agenda | bullets | two_column | cards | metrics | table | timeline | quote | chart | image_text | custom | closing",',
        '      "title": "单页标题（简练有力，不加句号）",',
        '      "subtitle": "可选导语一句话",',
        '      "sectionLabel": "英文或中文短标签",',
        '      "bullets": ["关键点：具体说明..."],',
        '      "columns": [{"heading":"左栏标题","items":["..."]},{"heading":"右栏标题","items":["..."]}],',
        '      "cards": [{"title":"卡片标题","body":"卡片内容"}],',
        '      "metrics": [{"value":"98.5%","label":"指标名","detail":"补充说明"}],',
        '      "table": {"headers":["列1","列2","列3"],"rows":[["a","b","c"]]},',
        '      "timeline": [{"step":"Q1","title":"阶段标题","detail":"里程碑说明"}],',
        '      "quote": {"text":"核心洞察金句","author":"来源"},',
        '      "chart": {"chartType":"bar|hbar|line|pie","categories":["Q1","Q2"],"series":[{"name":"销售额","values":[120,180]}],"unit":"万元"},',
        '      "images": [{"fileId":"可选会话图片附件id","caption":"图片说明"}],',
        '      "imagePosition": "right|left|top",',
        '      "blocks": [{"kind":"card|stat|callout|text|list","x":0,"y":0,"w":48,"h":48,"title":"区块标题","body":"内容","items":["..."]}],',
        '      "style": {"bgColor":"FFFFFF","primaryColor":"1D4ED8","align":"left|center|right","cardStyle":"solid|outlined|soft|minimal"},',
        '      "notes": "2-3句演讲者口播逐字稿/备注"',
        '    }',
        '  ]',
        '}',
        PPTX_DESIGN_SKILL,
      ].join('\n')
    : [
        'You are a senior management consultant and presentation architect. Output strictly valid JSON matching the schema below without extra prose.',
        'Schema: {"title":"...","subtitle":"...","slides":[{"layout":"cover|agenda|bullets|two_column|cards|metrics|table|timeline|quote|chart|image_text|closing","title":"...","subtitle":"...","sectionLabel":"...","bullets":["..."],"columns":[{"heading":"...","items":["..."]},{"heading":"...","items":["..."]}],"cards":[{"title":"...","body":"..."}],"metrics":[{"value":"...","label":"...","detail":"..."}],"table":{"headers":["..."],"rows":[["..."]]},"timeline":[{"step":"...","title":"...","detail":"..."}],"quote":{"text":"...","author":"..."},"chart":{"chartType":"bar|hbar|line|pie","categories":["Q1"],"series":[{"name":"Sales","values":[100]}]},"images":[{"fileId":"optional","caption":"..."}],"imagePosition":"right|left|top","notes":"Speaker script"}]}',
        PPTX_DESIGN_SKILL,
      ].join('\n')

  const refBlock = referenceText?.trim()
    ? `\n\n${isZh ? '参考资料：' : 'Reference:'}\n${referenceText.trim().slice(0, 6000)}`
    : ''

  const userPrompt = isZh
    ? `主题：${safeTopic}\n目标页数：约 ${count} 页\n请生成高质量、逻辑严密且版式丰富的演示文稿 JSON。${refBlock}`
    : `Topic: ${safeTopic}\nTarget slides: ~${count}\nGenerate a complete, well-structured presentation JSON.${refBlock}`

  const raw = await collectStreamText({
    systemPrompt,
    userPrompt,
    signal,
    onPartial: (txt) => onProgress?.(txt.length),
  })

  const parsed = tryExtractDeckJson(raw)
  if (parsed) {
    return normalizeSlideDeck(parsed, safeTopic, theme)
  }
  return markdownToSlideDeck(raw || `# ${safeTopic}`, { title: safeTopic, theme })
}

const DOC_TYPE_INSTRUCTIONS_ZH: Record<WordDocType, string> = {
  report:
    '撰写结构严谨的商业/技术正式方案报告，包含执行摘要、背景与痛点、核心架构/方案设计（含对比表格）、实施路线图与风险对策。',
  academic:
    '撰写学术规范的研究/技术论文文档，包含摘要、关键词、引言、方法与模型、实验/分析对比表、讨论与结论参考文献建议。',
  minutes:
    '撰写专业清晰的会议纪要，包含会议基本信息表、议题讨论要点、关键决议、待办行动项表格（含负责人与时间节点）。',
  summary:
    '撰写逻辑清晰、数据量化突出的工作总结与规划文档，包含核心成果概览、重点项目复盘表格、问题反思与下阶段计划。',
}

const DOC_TYPE_INSTRUCTIONS_EN: Record<WordDocType, string> = {
  report:
    'Write a structured formal proposal/technical report with Executive Summary, Context, Solution Design (including comparison tables), Implementation Roadmap, and Risk Mitigation.',
  academic:
    'Write an academic/technical paper draft with Abstract, Keywords, Introduction, Methodology, Comparative Analysis Table, Discussion, and Conclusion.',
  minutes:
    'Write crisp professional meeting minutes with Metadata Table, Key Discussions, Decisions Made, and Action Items Table (Owner, Deliverable, Due Date).',
  summary:
    'Write a data-driven work summary & roadmap with Key Achievements, Project Review Table, Lessons Learned, and Next Quarter Plan.',
}

export const generateWordDocWithAi = async ({
  topic,
  docType,
  locale,
  referenceText,
  signal,
  onPartial,
}: {
  topic: string
  docType: WordDocType
  locale: Locale
  referenceText?: string
  signal: AbortSignal
  onPartial?: (markdown: string) => void
}): Promise<{ title: string; markdown: string }> => {
  const isZh = locale === 'zh-CN'
  const safeTopic = topic.trim() || (isZh ? '专业文档' : 'Document')

  const systemPrompt = isZh
    ? [
        '你是一名资深文档编辑专家。请直接输出结构完整的标准 Markdown 正文，用于直接编译导出为精美的 Microsoft Word (.docx) 正式文档。',
        DOC_TYPE_INSTRUCTIONS_ZH[docType],
        '排版要求：使用 `# ` 一级标题作为文档主标题，`## ` / `### ` 划分章节；合理运用加粗关键词、项目编号列表、Markdown GFM 表格与重点引用块（`>`）；内容详实具体，不要输出与正文无关的寒暄。',
      ].join('\n')
    : [
        'You are a senior technical & business writer. Output clean, well-structured GFM Markdown ready to compile into a polished Microsoft Word (.docx) document.',
        DOC_TYPE_INSTRUCTIONS_EN[docType],
        'Formatting: Start with `# Title`, use `##` / `###` sections, bold key terms, bullet/numbered lists, GFM comparison tables, and callout blockquotes (`>`). No conversational filler.',
      ].join('\n')

  const refBlock = referenceText?.trim()
    ? `\n\n${isZh ? '参考素材：' : 'Source material:'}\n${referenceText.trim().slice(0, 6000)}`
    : ''

  const userPrompt = isZh
    ? `请撰写关于「${safeTopic}」的完整文档。${refBlock}`
    : `Write a complete document about "${safeTopic}".${refBlock}`

  const markdown = await collectStreamText({
    systemPrompt,
    userPrompt,
    signal,
    onPartial,
  })
  const cleanMd = markdown
    .replace(/^```markdown\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()
  const title = extractDocTitleFromMarkdown(cleanMd, safeTopic)
  return { title, markdown: cleanMd }
}

/** 按用户自然语言要求对当前单页幻灯片进行自由改版（含文案、版式、自由区块与单页视觉样式） */
export const refineSlideWithAi = async ({
  deck,
  slideIndex,
  instruction,
  locale,
  signal,
  onProgress,
}: {
  deck: SlideDeck
  slideIndex: number
  instruction: string
  locale: Locale
  signal: AbortSignal
  onProgress?: (chars: number) => void
}): Promise<SlideItem> => {
  const current = deck.slides[slideIndex]
  if (!current) {
    throw new Error('Slide index out of range')
  }
  const isZh = locale === 'zh-CN'
  const outline = deck.slides.map((s, i) => `${i + 1}. [${s.layout}] ${s.title}`).join('\n')

  const systemPrompt = isZh
    ? [
        '你是一名顶级 PPT 设计师与信息架构师。请根据用户指令对【当前幻灯片】进行自由改造与重新设计，直接输出一个严格合法的 JSON 对象（不要输出 Markdown 围栏之外的任何解释文字）。',
        '你拥有对当前页的完全修改权限：',
        '- 可切换任意 layout："cover" | "agenda" | "bullets" | "two_column" | "cards" | "metrics" | "table" | "timeline" | "quote" | "chart" | "image_text" | "custom" | "closing"；',
        '- 需要数据图表时使用 chart，需配合图表数据 {chartType:"bar|hbar|line|pie",categories,series,unit}；图文混排可用 image_text（保留原 images 附件引用）；',
        '- 当需要打破固定网格、做非对称分栏或数据+要点组合排版时，可将 layout 设为 "custom"，通过 blocks 数组自由放置区块：每个 block 含 kind ("card"|"stat"|"callout"|"text"|"list"), x(0-90), y(0-90), w(10-100), h(15-100)（相对内容区百分比且互不重叠），以及 title/value/body/items 与可选 bgColor/textColor/accentColor；',
        '- 可通过 style 对象自由覆盖当前页视觉样式：bgColor/surfaceColor/primaryColor/accentColor/textColor/mutedColor/borderColor（6位HEX不含#）, align ("left"|"center"|"right"), titleScale ("sm"|"md"|"lg"), cardStyle ("solid"|"outlined"|"soft"|"minimal"), columnsCount (1|2|3), showHeaderBar (boolean), showFooter (boolean)；',
        '- 可大幅重写 title/subtitle/sectionLabel/内容数据与 notes 演讲备注，使其精准回应用户要求并与整份大纲协调。',
        PPTX_DESIGN_SKILL,
      ].join('\n')
    : [
        'You are an expert presentation designer. Redesign the current slide per the user instruction and output a single strictly valid JSON SlideItem object (no extra prose).',
        'You may change layout ("cover"|"agenda"|"bullets"|"two_column"|"cards"|"metrics"|"table"|"timeline"|"quote"|"chart"|"image_text"|"custom"|"closing"), use chart ({chartType,categories,series,unit}) or image_text (preserving images), place non-overlapping custom blocks when layout="custom", override style, and rewrite copy & speaker notes.',
        PPTX_DESIGN_SKILL,
      ].join('\n')

  const userPrompt = isZh
    ? `整份演示文稿标题：${deck.title}\n全套大纲：\n${outline}\n\n当前编辑第 ${slideIndex + 1} 页：\n${JSON.stringify(current, null, 2)}\n\n用户修改要求：${instruction.trim()}`
    : `Deck Title: ${deck.title}\nOutline:\n${outline}\n\nCurrent Slide (${slideIndex + 1}):\n${JSON.stringify(current, null, 2)}\n\nInstruction: ${instruction.trim()}`

  const raw = await collectStreamText({
    systemPrompt,
    userPrompt,
    signal,
    onPartial: (txt) => onProgress?.(txt.length),
  })
  const parsed = tryExtractDeckJson(raw)
  const normalized = parsed ? normalizeSlideItem(parsed, slideIndex, current.id) : null
  if (!normalized) {
    throw new Error(isZh ? 'AI 返回格式无法解析，请重试' : 'Failed to parse AI slide output')
  }
  return normalized
}

/** 按用户自然语言指令改写或润色当前 Word Markdown 正文 */
export const refineWordDocWithAi = async ({
  title,
  markdown,
  instruction,
  locale,
  signal,
  onPartial,
}: {
  title: string
  markdown: string
  instruction: string
  locale: Locale
  signal: AbortSignal
  onPartial?: (markdown: string) => void
}): Promise<{ title: string; markdown: string }> => {
  const isZh = locale === 'zh-CN'
  const systemPrompt = isZh
    ? '你是一名资深文档编辑。请严格按用户指令修改当前 Markdown 文档（保留无需改动的高质量部分，仅围绕指令优化结构、文字、表格或增删章节），直接输出修改后的完整标准 Markdown 正文，不要寒暄。'
    : 'You are a senior document editor. Revise the Markdown document according to the user instruction, preserving unchanged quality sections. Output only the updated clean Markdown.'

  const userPrompt = isZh
    ? `当前文档标题：${title}\n修改要求：${instruction.trim()}\n\n原文档正文：\n${markdown.slice(0, 12000)}`
    : `Title: ${title}\nInstruction: ${instruction.trim()}\n\nCurrent Markdown:\n${markdown.slice(0, 12000)}`

  const raw = await collectStreamText({
    systemPrompt,
    userPrompt,
    signal,
    onPartial,
  })
  const cleanMd = raw
    .replace(/^```markdown\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()
  return {
    title: extractDocTitleFromMarkdown(cleanMd, title),
    markdown: cleanMd || markdown,
  }
}

/** 从自然语言主题/参考素材生成多 Sheet Excel 工作簿 JSON（强制遵循 XLSX Design Skill） */
export const generateWorkbookWithAi = async ({
  topic,
  theme,
  locale,
  referenceText,
  signal,
  onProgress,
}: {
  topic: string
  theme: ExcelThemeId
  locale: Locale
  referenceText?: string
  signal: AbortSignal
  onProgress?: (chars: number) => void
}): Promise<ExcelWorkbookData> => {
  const isZh = locale === 'zh-CN'
  const safeTopic = topic.trim() || (isZh ? '智能电子表格' : 'Spreadsheet')
  const systemPrompt = isZh
    ? [
        '你是一名资深数据分析师与财务建模专家。请直接输出严格合法的 ExcelWorkbookData JSON 对象（不要输出 Markdown 围栏之外的任何解释文字）。',
        'JSON Schema：',
        '{"title":"工作簿标题","theme":"executive_blue|emerald_finance|slate_modern","sheets":[{"name":"Sheet名称","headers":["列1","列2"],"rows":[["项目",{"v":100,"input":true},"=B2*1.1"],["合计","=SUM(B2:B2)","=SUM(C2:C2)"]],"columnFormats":["general","currency","currency"],"freezeHeader":true,"totalRowIndices":[1]}]}',
        XLSX_DESIGN_SKILL,
      ].join('\n')
    : [
        'You are a senior financial modeler and data analyst. Output strictly valid ExcelWorkbookData JSON without extra prose.',
        'Schema: {"title":"...","theme":"executive_blue|emerald_finance|slate_modern","sheets":[{"name":"Sheet1","headers":["..."],"rows":[["Item",{"v":100,"input":true},"=B2*1.1"]],"columnFormats":["general","currency","currency"],"freezeHeader":true,"totalRowIndices":[1]}]}',
        XLSX_DESIGN_SKILL,
      ].join('\n')

  const refBlock = referenceText?.trim()
    ? `\n\n${isZh ? '参考数据：' : 'Reference:'}\n${referenceText.trim().slice(0, 6000)}`
    : ''
  const userPrompt = isZh
    ? `表格主题：${safeTopic}\n请输出专业多维度电子表格模型（计算行与比例一律使用原生 Excel 公式）。${refBlock}`
    : `Spreadsheet Topic: ${safeTopic}\nGenerate a well-structured workbook with native Excel formulas.${refBlock}`

  const raw = await collectStreamText({
    systemPrompt,
    userPrompt,
    signal,
    onPartial: (txt) => onProgress?.(txt.length),
  })
  const parsed = tryExtractDeckJson(raw)
  if (parsed) {
    return normalizeWorkbookData(parsed, safeTopic, theme)
  }
  return parseWorkbookFromCodeBlock(raw, safeTopic)
}

/** 按自然语言指令增删改当前 Excel 工作簿（加总行/新增指标列/拆分汇总表等） */
export const refineWorkbookWithAi = async ({
  workbook,
  instruction,
  locale,
  signal,
  onProgress,
}: {
  workbook: ExcelWorkbookData
  instruction: string
  locale: Locale
  signal: AbortSignal
  onProgress?: (chars: number) => void
}): Promise<ExcelWorkbookData> => {
  const isZh = locale === 'zh-CN'
  const systemPrompt = isZh
    ? [
        '你是一名资深数据分析与建模专家。请严格按用户指令修改当前 Excel 工作簿，直接输出修改后的完整合法 JSON（无解释文字）。',
        XLSX_DESIGN_SKILL,
      ].join('\n')
    : [
        'You are a senior spreadsheet engineer. Update the workbook JSON per user instruction and output complete valid JSON only.',
        XLSX_DESIGN_SKILL,
      ].join('\n')

  const userPrompt = isZh
    ? `当前工作簿标题：${workbook.title}\n修改要求：${instruction.trim()}\n\n当前数据：\n${JSON.stringify(workbook, null, 2).slice(0, 12000)}`
    : `Workbook Title: ${workbook.title}\nInstruction: ${instruction.trim()}\n\nCurrent JSON:\n${JSON.stringify(workbook, null, 2).slice(0, 12000)}`

  const raw = await collectStreamText({
    systemPrompt,
    userPrompt,
    signal,
    onPartial: (txt) => onProgress?.(txt.length),
  })
  const parsed = tryExtractDeckJson(raw)
  if (!parsed) {
    throw new Error(isZh ? 'AI 返回表格格式无法解析，请重试' : 'Failed to parse AI workbook output')
  }
  return normalizeWorkbookData(parsed, workbook.title, workbook.theme)
}

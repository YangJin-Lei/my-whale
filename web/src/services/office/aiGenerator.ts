import { streamMessage } from '../api/client.js'
import { getActiveApiKey, hasConfiguredActiveApi, type Locale } from '../settings.js'
import { extractDocTitleFromMarkdown } from './docxGenerator.js'
import { markdownToSlideDeck, normalizeSlideDeck } from './pptxGenerator.js'
import type { SlideDeck, SlideThemeId, WordDocType } from './types.js'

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
        '      "layout": "cover | agenda | bullets | two_column | cards | metrics | table | timeline | quote | closing",',
        '      "title": "单页标题（简练有力）",',
        '      "subtitle": "可选导语一句话",',
        '      "sectionLabel": "英文或中文短标签",',
        '      "bullets": ["关键点：具体说明..."],',
        '      "columns": [{"heading":"左栏标题","items":["..."]},{"heading":"右栏标题","items":["..."]}],',
        '      "cards": [{"title":"卡片标题","body":"卡片内容"}],',
        '      "metrics": [{"value":"98.5%","label":"指标名","detail":"补充说明"}],',
        '      "table": {"headers":["列1","列2","列3"],"rows":[["a","b","c"]]},',
        '      "timeline": [{"step":"Q1","title":"阶段标题","detail":"里程碑说明"}],',
        '      "quote": {"text":"核心洞察金句","author":"来源"},',
        '      "notes": "2-3句演讲者口播逐字稿/备注"',
        '    }',
        '  ]',
        '}',
        '设计规范：',
        '1) 第1页必须为 cover，第2页适合为 agenda，最后一页必须为 closing；',
        '2) 交替混用 cards、metrics、two_column、table、timeline、quote 与 bullets，避免连续3页使用相同版式；',
        '3) 每页内容精炼可读，单个列表不超过5条，每条尽量采用「短标题：具体事实与数据」格式；',
        '4) 为每一页编写实用的 speaker notes 演讲备注。',
      ].join('\n')
    : [
        'You are a senior management consultant and presentation architect. Output strictly valid JSON matching the schema below without extra prose.',
        'Schema: {"title":"...","subtitle":"...","slides":[{"layout":"cover|agenda|bullets|two_column|cards|metrics|table|timeline|quote|closing","title":"...","subtitle":"...","sectionLabel":"...","bullets":["..."],"columns":[{"heading":"...","items":["..."]},{"heading":"...","items":["..."]}],"cards":[{"title":"...","body":"..."}],"metrics":[{"value":"...","label":"...","detail":"..."}],"table":{"headers":["..."],"rows":[["..."]]},"timeline":[{"step":"...","title":"...","detail":"..."}],"quote":{"text":"...","author":"..."},"notes":"Speaker script"}]}',
        'Guidelines: Slide 1 must be cover, final slide closing; alternate rich visual layouts (cards, metrics, two_column, table, timeline, quote); keep text scannable with concrete facts and speaker notes on every slide.',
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

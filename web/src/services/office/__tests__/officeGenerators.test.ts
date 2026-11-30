import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseDocxBytes, parsePptxBytes } from '../../../capabilities/formats.js'
import { buildDocxBytes, extractDocTitleFromMarkdown } from '../docxGenerator.js'
import { buildPptxBytes, markdownToSlideDeck, normalizeSlideDeck } from '../pptxGenerator.js'
import {
  SLIDE_THEMES,
  WORD_THEMES,
  type SlideDeck,
  type SlideThemeId,
  type WordThemeId,
} from '../types.js'

const SAMPLE_DOCX_MARKDOWN = `# 季度技术架构评审报告 <Phase 1>

> 架构核心原则：高可用、**低延迟** & _本地安全_。

## 一、方案概览

以下是核心工作项列表：

- 无序条目 A：支持 [DeepSeek API](https://api.deepseek.com) 与 \`custom\` 协议
  - 嵌套子项 A1 & 特殊字符 <tag> "quote"
- 无序条目 B：支持 ~~废弃接口~~ 清理

1. 第一步：需求拆解
2. 第二步：代码实现

- [x] 已完成任务
- [ ] 待办任务

### 核心代码片段

\`\`\`ts
export const ping = (): string => "ok & ready <1ms>"
\`\`\`

## 二、性能对比表

| 引擎 | P99 延迟 | 吞吐量 |
| --- | :---: | ---: |
| 本地端 | 12ms | 1,200 req/s |
| 云端网关 | 48ms | 3,800 req/s |
`

describe('Word (.docx) OOXML Generator', () => {
  it('extracts title cleanly from markdown', () => {
    expect(extractDocTitleFromMarkdown(SAMPLE_DOCX_MARKDOWN)).toBe('季度技术架构评审报告 <Phase 1>')
    expect(extractDocTitleFromMarkdown('普通段落文本内容', '默认')).toBe('普通段落文本内容')
  })

  it('produces valid OOXML docx across all 3 themes and round-trips through parseDocxBytes', () => {
    const themeIds: WordThemeId[] = Object.keys(WORD_THEMES) as WordThemeId[]
    for (const theme of themeIds) {
      const bytes = buildDocxBytes(SAMPLE_DOCX_MARKDOWN, {
        title: '季度技术架构评审报告 <Phase 1>',
        subtitle: '架构委员会评审版',
        author: 'my-whale & team',
        theme,
        includeTitleBlock: true,
        includeHeaderFooter: true,
      })

      const archive = unzipSync(bytes)
      expect(archive['[Content_Types].xml']).toBeDefined()
      expect(archive['_rels/.rels']).toBeDefined()
      expect(archive['word/document.xml']).toBeDefined()
      expect(archive['word/styles.xml']).toBeDefined()
      expect(archive['word/numbering.xml']).toBeDefined()
      expect(archive['word/settings.xml']).toBeDefined()
      expect(archive['word/header1.xml']).toBeDefined()
      expect(archive['word/footer1.xml']).toBeDefined()
      expect(archive['word/_rels/document.xml.rels']).toBeDefined()
      expect(archive['docProps/core.xml']).toBeDefined()
      expect(archive['docProps/app.xml']).toBeDefined()

      const relsXml = strFromU8(archive['word/_rels/document.xml.rels'])
      expect(relsXml).toContain('https://api.deepseek.com')

      const docXml = strFromU8(archive['word/document.xml'])
      expect(docXml).not.toContain('\u0000')
      expect(docXml).toContain('&lt;Phase 1&gt;')
      expect(docXml).toContain('<w:hyperlink')

      const roundTrip = parseDocxBytes(bytes)
      expect(roundTrip).toContain('季度技术架构评审报告 <Phase 1>')
      expect(roundTrip).toContain('方案概览')
      expect(roundTrip).toContain('1,200 req/s')
      expect(roundTrip).toContain('ping')
    }
  })
})

describe('PowerPoint (.pptx) OOXML Generator', () => {
  it('renders all 10 layouts across all 6 themes and round-trips through parsePptxBytes', () => {
    const fullDeck: SlideDeck = {
      title: '全能演示模板 <Deck>',
      subtitle: '多版式测试集',
      author: 'my-whale',
      theme: 'ocean_pro',
      slides: [
        {
          id: 's1',
          layout: 'cover',
          title: 'AI 生产力演进',
          subtitle: '封面副标题 & 亮点',
          sectionLabel: '2026',
          notes: '开场白备注文本',
        },
        {
          id: 's2',
          layout: 'agenda',
          title: '议程总览',
          bullets: ['第一章：洞察', '第二章：架构', '第三章：落地'],
        },
        {
          id: 's3',
          layout: 'bullets',
          title: '关键洞察',
          bullets: ['响应速度：提升 3 倍', '安全性：本地全量加密'],
        },
        {
          id: 's4',
          layout: 'two_column',
          title: '方案对比',
          columns: [
            { heading: '传统模式', items: ['手工排版耗时', '版本混乱'] },
            { heading: '智能工坊', items: ['一键生成 PPTX', '实时预览编辑'] },
          ],
        },
        {
          id: 's5',
          layout: 'cards',
          title: '核心能力矩阵',
          cards: [
            { title: 'Word 引擎', body: '支持表格与代码块' },
            { title: 'PPT 引擎', body: '10 种商业版式' },
          ],
        },
        {
          id: 's6',
          layout: 'metrics',
          title: '关键业务指标',
          metrics: [
            { value: '99.9%', label: '导出成功率', detail: '全端兼容' },
            { value: '<50ms', label: '本地编译', detail: '零网络耗时' },
          ],
        },
        {
          id: 's7',
          layout: 'table',
          title: '端侧能力支持度',
          table: {
            headers: ['平台', 'Word', 'PPT'],
            rows: [
              ['Web', '支持', '支持'],
              ['Android', '系统分享', '系统分享'],
            ],
          },
        },
        {
          id: 's8',
          layout: 'timeline',
          title: '研发里程碑',
          timeline: [
            { step: 'Q1', title: '内核研发', detail: 'OOXML 编译层' },
            { step: 'Q2', title: '交互工坊', detail: 'AI 生成 + 实时画布' },
          ],
        },
        {
          id: 's9',
          layout: 'quote',
          title: '设计哲学',
          quote: { text: '简单比复杂更难，却最可靠。', author: '设计团队' },
        },
        {
          id: 's10',
          layout: 'closing',
          title: '谢谢观看',
          subtitle: 'Q & A',
          notes: '致谢结束语',
        },
      ],
    }

    const themeIds: SlideThemeId[] = Object.keys(SLIDE_THEMES) as SlideThemeId[]
    for (const themeId of themeIds) {
      const bytes = buildPptxBytes({ ...fullDeck, theme: themeId })
      const archive = unzipSync(bytes)

      expect(archive['[Content_Types].xml']).toBeDefined()
      expect(strFromU8(archive['[Content_Types].xml'])).toContain(
        'application/vnd.openxmlformats-package.core-properties+xml'
      )
      expect(archive['ppt/presentation.xml']).toBeDefined()
      expect(archive['ppt/slideMasters/slideMaster1.xml']).toBeDefined()
      expect(archive['ppt/slideLayouts/slideLayout1.xml']).toBeDefined()
      expect(archive['ppt/theme/theme1.xml']).toBeDefined()
      expect(archive['ppt/notesMasters/notesMaster1.xml']).toBeDefined()
      expect(archive['ppt/slides/slide10.xml']).toBeDefined()
      expect(archive['ppt/notesSlides/notesSlide1.xml']).toBeDefined()
      expect(archive['ppt/notesSlides/notesSlide10.xml']).toBeDefined()

      const parsed = parsePptxBytes(bytes)
      expect(parsed).toContain('AI 生产力演进')
      expect(parsed).toContain('传统模式')
      expect(parsed).toContain('Word 引擎')
      expect(parsed).toContain('99.9%')
      expect(parsed).toContain('系统分享')
      expect(parsed).toContain('内核研发')
      expect(parsed).toContain('简单比复杂更难，却最可靠。')
      expect(parsed).toContain('开场白备注文本')
    }
  })

  it('converts arbitrary Markdown into multi-slide deck and normalizes partial AI JSON', () => {
    const md = `# 产品发布会

打造下一代个人智能工作台

## 市场机会

- 效率痛点：知识工作者每日花费 40% 时间整理文档
- 技术拐点：端云协同大幅降低推理成本
- 生态契机：开放标准打通全终端
- 用户诉求：隐私安全与可控编辑并重

## 核心数据表

| 维度 | 旧版 | 新版 |
| --- | --- | --- |
| 文档生成 | 不支持 | 完整生产版 |
`
    const deck = markdownToSlideDeck(md)
    expect(deck.title).toBe('产品发布会')
    expect(deck.slides[0]?.layout).toBe('cover')
    expect(deck.slides.some((s) => s.layout === 'cards')).toBe(true)
    expect(deck.slides.some((s) => s.layout === 'table')).toBe(true)
    expect(deck.slides.at(-1)?.layout).toBe('closing')

    const normalized = normalizeSlideDeck(
      {
        title: 'AI 测试',
        slides: [{ layout: 'invalid_layout', title: '测试页', bullets: ['点1'] }],
      },
      'Fallback'
    )
    expect(normalized.slides[0]?.layout).toBe('bullets')
    expect(normalized.slides[0]?.bullets).toEqual(['点1'])
  })
})

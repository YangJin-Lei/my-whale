import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import type {
  Blockquote,
  Code,
  Heading,
  List,
  ListItem,
  Paragraph,
  PhrasingContent,
  Root,
  RootContent,
  Table,
  TableCell,
  TableRow,
} from 'mdast'
import { WORD_THEMES, type WordDocOptions, type WordThemeConfig } from './types.js'
import { escapeXml, isoNow, packZipEntries } from './xml.js'

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

type RunStyle = {
  bold?: boolean
  italic?: boolean
  strike?: boolean
  code?: boolean
  color?: string
  sizeHalfPt?: number
  font?: string
  underline?: boolean
}

type BuildCtx = {
  theme: WordThemeConfig
  hyperlinks: Array<{ rId: string; url: string }>
  nextRelNum: number
}

const registerHyperlink = (ctx: BuildCtx, rawUrl: string): string | null => {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return null
  }
  const safe = /^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed) ? trimmed : null
  if (!safe) {
    return null
  }
  const rId = `rId${ctx.nextRelNum}`
  ctx.nextRelNum += 1
  ctx.hyperlinks.push({ rId, url: safe })
  return rId
}

const normalizeDisplayText = (raw: string): string =>
  raw.replace(/\$\$([\s\S]+?)\$\$/g, '$1').replace(/\$([^\n$]+?)\$/g, '$1')

const extractPlainText = (nodes: PhrasingContent[]): string => {
  const parts: string[] = []
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        parts.push(normalizeDisplayText(node.value))
        break
      case 'inlineCode':
        parts.push(node.value)
        break
      case 'strong':
      case 'emphasis':
      case 'delete':
      case 'link':
      case 'linkReference':
        parts.push(extractPlainText(node.children))
        break
      case 'image':
        if (node.alt) {
          parts.push(`[${node.alt}]`)
        }
        break
      case 'break':
        parts.push(' ')
        break
      default:
        break
    }
  }
  return parts.join('')
}

const buildRunXml = (text: string, style: RunStyle, theme: WordThemeConfig): string => {
  if (!text) {
    return ''
  }
  const rPrParts: string[] = []
  const asciiFont = style.code ? theme.codeFont : (style.font ?? theme.bodyFont)
  const eaFont = style.code ? theme.bodyFont : (style.font ?? theme.bodyFont)
  rPrParts.push(
    `<w:rFonts w:ascii="${escapeXml(asciiFont)}" w:hAnsi="${escapeXml(asciiFont)}" w:eastAsia="${escapeXml(eaFont)}" w:cs="${escapeXml(eaFont)}"/>`
  )
  if (style.bold) {
    rPrParts.push('<w:b/>')
  }
  if (style.italic) {
    rPrParts.push('<w:i/>')
  }
  if (style.strike) {
    rPrParts.push('<w:strike/>')
  }
  if (style.underline) {
    rPrParts.push('<w:u w:val="single"/>')
  }
  if (style.color) {
    rPrParts.push(`<w:color w:val="${escapeXml(style.color)}"/>`)
  }
  if (style.sizeHalfPt) {
    rPrParts.push(`<w:sz w:val="${style.sizeHalfPt}"/><w:szCs w:val="${style.sizeHalfPt}"/>`)
  }
  if (style.code) {
    rPrParts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${theme.codeBg}"/>`)
  }
  const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : ''
  const lines = text.split('\n')
  const inner = lines
    .map((segment, index) => {
      const tXml = `<w:t xml:space="preserve">${escapeXml(segment)}</w:t>`
      return index === 0 ? tXml : `<w:br/>${tXml}`
    })
    .join('')
  return `<w:r>${rPr}${inner}</w:r>`
}

const renderPhrasingNodes = (
  nodes: PhrasingContent[],
  baseStyle: RunStyle,
  ctx: BuildCtx
): string => {
  const chunks: string[] = []
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        chunks.push(buildRunXml(normalizeDisplayText(node.value), baseStyle, ctx.theme))
        break
      case 'inlineCode':
        chunks.push(
          buildRunXml(
            ` ${node.value} `,
            {
              ...baseStyle,
              code: true,
              font: ctx.theme.codeFont,
              color: ctx.theme.primaryHex,
              sizeHalfPt: Math.max(18, (baseStyle.sizeHalfPt ?? 22) - 2),
            },
            ctx.theme
          )
        )
        break
      case 'strong':
        chunks.push(renderPhrasingNodes(node.children, { ...baseStyle, bold: true }, ctx))
        break
      case 'emphasis':
        chunks.push(renderPhrasingNodes(node.children, { ...baseStyle, italic: true }, ctx))
        break
      case 'delete':
        chunks.push(renderPhrasingNodes(node.children, { ...baseStyle, strike: true }, ctx))
        break
      case 'break':
        chunks.push('<w:r><w:br/></w:r>')
        break
      case 'link': {
        const rId = registerHyperlink(ctx, node.url)
        const linkRuns = renderPhrasingNodes(
          node.children,
          { ...baseStyle, color: ctx.theme.accentHex, underline: true },
          ctx
        )
        if (rId && linkRuns) {
          chunks.push(
            `<w:hyperlink r:id="${escapeXml(rId)}" w:history="1">${linkRuns}</w:hyperlink>`
          )
        } else {
          chunks.push(linkRuns)
        }
        break
      }
      case 'linkReference':
        chunks.push(
          renderPhrasingNodes(
            node.children,
            { ...baseStyle, color: ctx.theme.accentHex, underline: true },
            ctx
          )
        )
        break
      case 'image':
        chunks.push(
          buildRunXml(
            `[图: ${node.alt || node.url}]`,
            { ...baseStyle, italic: true, color: ctx.theme.mutedHex },
            ctx.theme
          )
        )
        break
      case 'html': {
        const stripped = node.value.replace(/<[^>]+>/g, '').trim()
        if (stripped) {
          chunks.push(buildRunXml(stripped, baseStyle, ctx.theme))
        }
        break
      }
      default:
        break
    }
  }
  return chunks.join('')
}

const renderHeading = (node: Heading, ctx: BuildCtx): string => {
  const depth = Math.min(6, Math.max(1, node.depth))
  const styleId = `Heading${depth}`
  const sizeMap: Record<number, number> = {
    1: 36,
    2: 30,
    3: 26,
    4: 24,
    5: 22,
    6: 22,
  }
  const color = depth <= 2 ? ctx.theme.primaryHex : ctx.theme.textHex
  const runs = renderPhrasingNodes(
    node.children,
    {
      bold: true,
      color,
      font: ctx.theme.headingFont,
      sizeHalfPt: sizeMap[depth] ?? 24,
    },
    ctx
  )
  const borderXml =
    depth <= 2
      ? `<w:pBdr><w:bottom w:val="single" w:sz="${depth === 1 ? 8 : 4}" w:space="4" w:color="${depth === 1 ? ctx.theme.primaryHex : ctx.theme.borderHex}"/></w:pBdr>`
      : ''
  const spaceBefore = depth === 1 ? 320 : depth === 2 ? 260 : 200
  const spaceAfter = depth === 1 ? 140 : 100
  return `<w:p><w:pPr><w:pStyle w:val="${styleId}"/><w:keepNext/>${borderXml}<w:spacing w:before="${spaceBefore}" w:after="${spaceAfter}"/></w:pPr>${runs}</w:p>`
}

const renderParagraph = (node: Paragraph, ctx: BuildCtx, inQuote = false): string => {
  const runs = renderPhrasingNodes(
    node.children,
    {
      color: inQuote ? ctx.theme.mutedHex : ctx.theme.textHex,
      italic: inQuote,
      sizeHalfPt: 22,
    },
    ctx
  )
  if (!runs) {
    return ''
  }
  if (inQuote) {
    return `<w:p><w:pPr><w:pStyle w:val="Quote"/><w:ind w:left="360"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="12" w:color="${ctx.theme.accentHex}"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="${ctx.theme.quoteBg}"/><w:spacing w:before="80" w:after="80" w:line="340" w:lineRule="auto"/></w:pPr>${runs}</w:p>`
  }
  return `<w:p><w:pPr><w:spacing w:before="0" w:after="140" w:line="360" w:lineRule="auto"/></w:pPr>${runs}</w:p>`
}

const renderBlockquote = (node: Blockquote, ctx: BuildCtx): string => {
  const out: string[] = []
  for (const child of node.children) {
    if (child.type === 'paragraph') {
      const pXml = renderParagraph(child, ctx, true)
      if (pXml) {
        out.push(pXml)
      }
    } else if (child.type === 'list') {
      out.push(renderList(child, 0, ctx))
    } else if (child.type === 'blockquote') {
      out.push(renderBlockquote(child, ctx))
    }
  }
  return out.join('')
}

const renderListItem = (item: ListItem, ordered: boolean, level: number, ctx: BuildCtx): string => {
  const numId = ordered ? '2' : '1'
  const ilvl = Math.min(4, level)
  const out: string[] = []
  let bulletAttached = false
  const taskPrefix = typeof item.checked === 'boolean' ? (item.checked ? '☑ ' : '☐ ') : ''

  for (const child of item.children) {
    if (child.type === 'paragraph') {
      const prefixRun =
        !bulletAttached && taskPrefix
          ? buildRunXml(
              taskPrefix,
              {
                bold: true,
                color: item.checked ? ctx.theme.accentHex : ctx.theme.mutedHex,
                sizeHalfPt: 22,
              },
              ctx.theme
            )
          : ''
      const runs = renderPhrasingNodes(
        child.children,
        { color: ctx.theme.textHex, sizeHalfPt: 22 },
        ctx
      )
      const numPr =
        !bulletAttached && typeof item.checked !== 'boolean'
          ? `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>`
          : `<w:ind w:left="${360 * (ilvl + 1)}"/>`
      bulletAttached = true
      out.push(
        `<w:p><w:pPr>${numPr}<w:spacing w:before="20" w:after="80" w:line="340" w:lineRule="auto"/></w:pPr>${prefixRun}${runs}</w:p>`
      )
    } else if (child.type === 'list') {
      out.push(renderList(child, level + 1, ctx))
    } else if (child.type === 'code') {
      out.push(renderCodeBlock(child, ctx))
    } else if (child.type === 'blockquote') {
      out.push(renderBlockquote(child, ctx))
    }
  }
  return out.join('')
}

const renderList = (node: List, level: number, ctx: BuildCtx): string => {
  const ordered = Boolean(node.ordered)
  return node.children.map((item) => renderListItem(item, ordered, level, ctx)).join('')
}

const renderCodeBlock = (node: Code, ctx: BuildCtx): string => {
  const langLabel = (node.lang ?? '').trim().toUpperCase()
  const lines = node.value.replace(/\r\n/g, '\n').split('\n')
  const langHeader = langLabel
    ? `<w:p><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr>${buildRunXml(
        langLabel,
        {
          bold: true,
          color: ctx.theme.accentHex,
          font: ctx.theme.codeFont,
          sizeHalfPt: 17,
        },
        ctx.theme
      )}</w:p>`
    : ''
  const codeRuns = lines
    .map((line, index) => {
      const textXml = `<w:t xml:space="preserve">${escapeXml(line || ' ')}</w:t>`
      return index === 0 ? textXml : `<w:br/>${textXml}`
    })
    .join('')
  const codeParagraph = `<w:p><w:pPr><w:pStyle w:val="Code"/><w:spacing w:before="0" w:after="0" w:line="280" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${escapeXml(ctx.theme.codeFont)}" w:hAnsi="${escapeXml(ctx.theme.codeFont)}" w:eastAsia="${escapeXml(ctx.theme.bodyFont)}" w:cs="${escapeXml(ctx.theme.codeFont)}"/><w:color w:val="${ctx.theme.textHex}"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr>${codeRuns}</w:r></w:p>`
  return `<w:tbl><w:tblPr><w:tblW w:w="9026" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="${ctx.theme.borderHex}"/><w:left w:val="single" w:sz="16" w:space="0" w:color="${ctx.theme.primaryHex}"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="${ctx.theme.borderHex}"/><w:right w:val="single" w:sz="4" w:space="0" w:color="${ctx.theme.borderHex}"/></w:tblBorders><w:tblCellMar><w:top w:w="120" w:type="dxa"/><w:left w:w="180" w:type="dxa"/><w:bottom w:w="120" w:type="dxa"/><w:right w:w="180" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="9026"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="9026" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${ctx.theme.codeBg}"/></w:tcPr>${langHeader}${codeParagraph}</w:tc></w:tr></w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="100"/></w:pPr></w:p>`
}

const mapTableAlign = (align: string | null | undefined): 'left' | 'center' | 'right' => {
  if (align === 'center') {
    return 'center'
  }
  if (align === 'right') {
    return 'right'
  }
  return 'left'
}

const renderTable = (node: Table, ctx: BuildCtx): string => {
  const rows: TableRow[] = node.children
  if (rows.length === 0) {
    return ''
  }
  const colCount = Math.max(1, ...rows.map((row) => row.children.length))
  const totalWidth = 9026
  const colWidth = Math.floor(totalWidth / colCount)
  const gridCols = Array.from({ length: colCount }, () => `<w:gridCol w:w="${colWidth}"/>`).join('')

  const rowXmlList = rows.map((row, rowIdx) => {
    const isHeader = rowIdx === 0
    const isStripe = rowIdx > 0 && rowIdx % 2 === 0
    const fillHex = isHeader
      ? ctx.theme.tableHeaderBg
      : isStripe
        ? ctx.theme.tableStripeBg
        : 'FFFFFF'

    const cellsXml = Array.from({ length: colCount }, (_, colIdx) => {
      const cell: TableCell | undefined = row.children[colIdx]
      const align = mapTableAlign(node.align?.[colIdx])
      const runs = cell
        ? renderPhrasingNodes(
            cell.children,
            {
              bold: isHeader,
              color: isHeader ? 'FFFFFF' : ctx.theme.textHex,
              sizeHalfPt: 20,
            },
            ctx
          )
        : ''
      return `<w:tc><w:tcPr><w:tcW w:w="${colWidth}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fillHex}"/><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:before="40" w:after="40" w:line="280" w:lineRule="auto"/></w:pPr>${runs}</w:p></w:tc>`
    }).join('')

    const trPr = isHeader
      ? '<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>'
      : '<w:trPr><w:cantSplit/></w:trPr>'
    return `<w:tr>${trPr}${cellsXml}</w:tr>`
  })

  return `<w:tbl><w:tblPr><w:tblW w:w="${totalWidth}" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="6" w:space="0" w:color="${ctx.theme.primaryHex}"/><w:left w:val="none"/><w:bottom w:val="single" w:sz="6" w:space="0" w:color="${ctx.theme.primaryHex}"/><w:right w:val="none"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="${ctx.theme.borderHex}"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="${ctx.theme.borderHex}"/></w:tblBorders><w:tblCellMar><w:top w:w="90" w:type="dxa"/><w:left w:w="130" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="130" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${gridCols}</w:tblGrid>${rowXmlList.join('')}</w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="120"/></w:pPr></w:p>`
}

const renderDivider = (ctx: BuildCtx): string =>
  `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="${ctx.theme.borderHex}"/></w:pBdr><w:spacing w:before="120" w:after="160"/></w:pPr></w:p>`

const renderRootBlocks = (children: RootContent[], ctx: BuildCtx): string => {
  const parts: string[] = []
  for (const node of children) {
    switch (node.type) {
      case 'heading':
        parts.push(renderHeading(node, ctx))
        break
      case 'paragraph': {
        const xml = renderParagraph(node, ctx, false)
        if (xml) {
          parts.push(xml)
        }
        break
      }
      case 'list':
        parts.push(renderList(node, 0, ctx))
        break
      case 'blockquote':
        parts.push(renderBlockquote(node, ctx))
        break
      case 'code':
        parts.push(renderCodeBlock(node, ctx))
        break
      case 'table':
        parts.push(renderTable(node, ctx))
        break
      case 'thematicBreak':
        parts.push(renderDivider(ctx))
        break
      case 'html': {
        const plain = node.value.replace(/<[^>]+>/g, ' ').trim()
        if (plain) {
          parts.push(
            `<w:p><w:pPr><w:spacing w:before="0" w:after="120"/></w:pPr>${buildRunXml(
              plain,
              { color: ctx.theme.textHex, sizeHalfPt: 22 },
              ctx.theme
            )}</w:p>`
          )
        }
        break
      }
      default:
        break
    }
  }
  return parts.join('')
}

/** 从 Markdown 中智能提取第一条 Heading1 或首句作为默认文档标题 */
export const extractDocTitleFromMarkdown = (markdown: string, fallback = 'AI 生成文档'): string => {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  })
  for (const child of tree.children) {
    if (child.type === 'heading') {
      const txt = extractPlainText(child.children).trim()
      if (txt) {
        return txt.slice(0, 80)
      }
    }
  }
  for (const child of tree.children) {
    if (child.type === 'paragraph') {
      const txt = extractPlainText(child.children).trim()
      if (txt) {
        return txt.slice(0, 40)
      }
    }
  }
  return fallback
}

const buildContentTypesXml = (
  hasHeaderFooter: boolean
): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
  ${hasHeaderFooter ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}
  ${hasHeaderFooter ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`

const buildRootRelsXml = (): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`

const buildDocRelsXml = (
  hasHeaderFooter: boolean,
  hyperlinks: Array<{ rId: string; url: string }>
): string => {
  const items: string[] = [
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>`,
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>`,
  ]
  if (hasHeaderFooter) {
    items.push(
      `<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>`,
      `<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>`
    )
  }
  for (const link of hyperlinks) {
    items.push(
      `<Relationship Id="${escapeXml(link.rId)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(link.url)}" TargetMode="External"/>`
    )
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${items.join('\n  ')}
</Relationships>`
}

const buildStylesXml = (
  theme: WordThemeConfig
): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="${escapeXml(theme.bodyFont)}" w:eastAsia="${escapeXml(theme.bodyFont)}" w:hAnsi="${escapeXml(theme.bodyFont)}" w:cs="${escapeXml(theme.bodyFont)}"/>
        <w:color w:val="${theme.textHex}"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
        <w:lang w:val="en-US" w:eastAsia="zh-CN"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="140" w:line="360" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:rPr>
      <w:rFonts w:ascii="${escapeXml(theme.headingFont)}" w:eastAsia="${escapeXml(theme.headingFont)}" w:hAnsi="${escapeXml(theme.headingFont)}"/>
      <w:b/>
      <w:color w:val="${theme.primaryHex}"/>
      <w:sz w:val="44"/>
      <w:szCs w:val="44"/>
    </w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle">
    <w:name w:val="Subtitle"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:rPr>
      <w:color w:val="${theme.mutedHex}"/>
      <w:sz w:val="24"/>
      <w:szCs w:val="24"/>
    </w:rPr>
  </w:style>
  ${[1, 2, 3, 4, 5, 6]
    .map(
      (level) => `<w:style w:type="paragraph" w:styleId="Heading${level}">
    <w:name w:val="heading ${level}"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:outlineLvl w:val="${level - 1}"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="${level <= 2 ? theme.primaryHex : theme.textHex}"/></w:rPr>
  </w:style>`
    )
    .join('\n  ')}
  <w:style w:type="paragraph" w:styleId="Quote">
    <w:name w:val="Quote"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Code">
    <w:name w:val="Code"/>
    <w:basedOn w:val="Normal"/>
  </w:style>
</w:styles>`

const buildNumberingXml = (theme: WordThemeConfig): string => {
  const bullets = ['•', '◦', '▪', '•', '◦']
  const bulletLevels = bullets
    .map(
      (sym, lvl) => `<w:lvl w:ilvl="${lvl}">
      <w:start w:val="1"/>
      <w:numFmt w:val="bullet"/>
      <w:lvlText w:val="${sym}"/>
      <w:lvlJc w:val="left"/>
      <w:pPr><w:ind w:left="${420 * (lvl + 1)}" w:hanging="240"/></w:pPr>
      <w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="${escapeXml(theme.bodyFont)}" w:hint="default"/><w:color w:val="${theme.accentHex}"/></w:rPr>
    </w:lvl>`
    )
    .join('\n    ')

  const numFmts = ['decimal', 'lowerLetter', 'lowerRoman', 'decimal', 'lowerLetter']
  const decimalLevels = numFmts
    .map(
      (fmt, lvl) => `<w:lvl w:ilvl="${lvl}">
      <w:start w:val="1"/>
      <w:numFmt w:val="${fmt}"/>
      <w:lvlText w:val="%${lvl + 1}."/>
      <w:lvlJc w:val="left"/>
      <w:pPr><w:ind w:left="${420 * (lvl + 1)}" w:hanging="260"/></w:pPr>
      <w:rPr><w:b/><w:color w:val="${theme.primaryHex}"/></w:rPr>
    </w:lvl>`
    )
    .join('\n    ')

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
    <w:multiLevelType w:val="hybridMultilevel"/>
    ${bulletLevels}
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:multiLevelType w:val="hybridMultilevel"/>
    ${decimalLevels}
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`
}

const buildSettingsXml = (): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:updateFields w:val="true"/>
  <w:compat>
    <w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word/2013/wordml" w:val="15"/>
  </w:compat>
</w:settings>`

const buildHeaderXml = (
  title: string,
  theme: WordThemeConfig
): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr>
      <w:jc w:val="right"/>
      <w:pBdr><w:bottom w:val="single" w:sz="4" w:space="4" w:color="${theme.borderHex}"/></w:pBdr>
      <w:spacing w:before="0" w:after="60"/>
    </w:pPr>
    ${buildRunXml(title, { color: theme.mutedHex, sizeHalfPt: 18 }, theme)}
  </w:p>
</w:hdr>`

const buildFooterXml = (
  theme: WordThemeConfig
): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr>
      <w:jc w:val="center"/>
      <w:spacing w:before="60" w:after="0"/>
    </w:pPr>
    ${buildRunXml('— ', { color: theme.mutedHex, sizeHalfPt: 18 }, theme)}
    <w:r><w:rPr><w:color w:val="${theme.mutedHex}"/><w:sz w:val="18"/></w:rPr><w:fldSimple w:instr="PAGE"/></w:r>
    ${buildRunXml(' / ', { color: theme.mutedHex, sizeHalfPt: 18 }, theme)}
    <w:r><w:rPr><w:color w:val="${theme.mutedHex}"/><w:sz w:val="18"/></w:rPr><w:fldSimple w:instr="NUMPAGES"/></w:r>
    ${buildRunXml(' —', { color: theme.mutedHex, sizeHalfPt: 18 }, theme)}
  </w:p>
</w:ftr>`

const buildCorePropsXml = (title: string, author: string): string => {
  const now = isoNow()
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(title)}</dc:title>
  <dc:creator>${escapeXml(author)}</dc:creator>
  <cp:lastModifiedBy>${escapeXml(author)}</cp:lastModifiedBy>
  <dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>
</cp:coreProperties>`
}

const buildAppPropsXml = (): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>my-whale Office Studio</Application>
</Properties>`

const buildTitleBlockXml = (
  title: string,
  subtitle: string | undefined,
  author: string | undefined,
  theme: WordThemeConfig
): string => {
  const dateText = new Date().toISOString().slice(0, 10)
  const metaParts = [author?.trim(), dateText].filter(Boolean).join(' · ')
  const titlePara = `<w:p><w:pPr><w:pStyle w:val="Title"/><w:spacing w:before="80" w:after="${subtitle ? 80 : 120}"/></w:pPr>${buildRunXml(
    title,
    { bold: true, color: theme.primaryHex, font: theme.headingFont, sizeHalfPt: 44 },
    theme
  )}</w:p>`
  const subtitlePara = subtitle?.trim()
    ? `<w:p><w:pPr><w:pStyle w:val="Subtitle"/><w:spacing w:before="0" w:after="100"/></w:pPr>${buildRunXml(
        subtitle.trim(),
        { color: theme.mutedHex, sizeHalfPt: 24 },
        theme
      )}</w:p>`
    : ''
  const metaPara = `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="12" w:space="10" w:color="${theme.primaryHex}"/></w:pBdr><w:spacing w:before="0" w:after="280"/></w:pPr>${buildRunXml(
    metaParts,
    { color: theme.mutedHex, sizeHalfPt: 19 },
    theme
  )}</w:p>`
  return `${titlePara}${subtitlePara}${metaPara}`
}

/** 将 Markdown 编译为完整可打开的 ISO/IEC 29500 `.docx` 字节流 */
export const buildDocxBytes = (markdown: string, options: WordDocOptions = {}): Uint8Array => {
  const theme = WORD_THEMES[options.theme ?? 'business']
  const title = (options.title ?? '').trim() || extractDocTitleFromMarkdown(markdown)
  const author = (options.author ?? '').trim() || 'my-whale'
  const includeTitleBlock = options.includeTitleBlock ?? true
  const includeHeaderFooter = options.includeHeaderFooter ?? true

  const tree: Root = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  })

  const ctx: BuildCtx = {
    theme,
    hyperlinks: [],
    nextRelNum: 10,
  }

  let bodyChildren = tree.children
  if (
    includeTitleBlock &&
    bodyChildren.length > 0 &&
    bodyChildren[0].type === 'heading' &&
    bodyChildren[0].depth === 1
  ) {
    const h1Text = extractPlainText(bodyChildren[0].children).trim()
    if (h1Text === title) {
      bodyChildren = bodyChildren.slice(1)
    }
  }

  const titleXml = includeTitleBlock
    ? buildTitleBlockXml(title, options.subtitle, author, theme)
    : ''
  const contentXml = renderRootBlocks(bodyChildren, ctx)
  const fallbackBody =
    !titleXml && !contentXml
      ? `<w:p>${buildRunXml(markdown.trim() || ' ', { sizeHalfPt: 22 }, theme)}</w:p>`
      : ''

  const sectHeaderFooter = includeHeaderFooter
    ? `<w:headerReference w:type="default" r:id="rId4"/><w:footerReference w:type="default" r:id="rId5"/>`
    : ''

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${titleXml}
    ${contentXml}
    ${fallbackBody}
    <w:sectPr>
      ${sectHeaderFooter}
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
      <w:titlePg/>
    </w:sectPr>
  </w:body>
</w:document>`

  const entries: Record<string, string> = {
    '[Content_Types].xml': buildContentTypesXml(includeHeaderFooter),
    '_rels/.rels': buildRootRelsXml(),
    'docProps/core.xml': buildCorePropsXml(title, author),
    'docProps/app.xml': buildAppPropsXml(),
    'word/_rels/document.xml.rels': buildDocRelsXml(includeHeaderFooter, ctx.hyperlinks),
    'word/styles.xml': buildStylesXml(theme),
    'word/numbering.xml': buildNumberingXml(theme),
    'word/settings.xml': buildSettingsXml(),
    'word/document.xml': documentXml,
  }
  if (includeHeaderFooter) {
    entries['word/header1.xml'] = buildHeaderXml(title, theme)
    entries['word/footer1.xml'] = buildFooterXml(theme)
  }
  return packZipEntries(entries)
}

export const buildDocxBlob = (markdown: string, options: WordDocOptions = {}): Blob => {
  const bytes = buildDocxBytes(markdown, options)
  return new Blob([Uint8Array.from(bytes)], { type: DOCX_MIME })
}

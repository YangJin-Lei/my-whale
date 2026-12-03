import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import type { PhrasingContent, RootContent } from 'mdast'
import { buildPptxChartShapes } from './pptxChartShapes.js'
import {
  buildPptxPicShape,
  getSlideImageCacheKey,
  resolveDeckImageAssets,
  type ResolvedSlideImage,
} from './pptxImages.js'
import { auditAndFixSlideDeck } from './slideAudit.js'
import {
  SLIDE_THEMES,
  type SlideCard,
  type SlideCardStyle,
  type SlideChartSeries,
  type SlideChartSpec,
  type SlideChartType,
  type SlideCustomBlock,
  type SlideCustomBlockKind,
  type SlideDeck,
  type SlideImageItem,
  type SlideItem,
  type SlideLayout,
  type SlideMetric,
  type SlideStyleOverride,
  type SlideTable,
  type SlideThemeId,
  type SlideThemePalette,
  type SlideTimelineStep,
} from './types.js'
import { escapeXml, isoNow, packZipEntries } from './xml.js'

const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const SLIDE_W = 12_192_000
const SLIDE_H = 6_858_000
const FONT_NAME = 'Microsoft YaHei'

export const normalizeHexColor = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string') {
    return undefined
  }
  const clean = raw.trim().replace(/^#/, '').toUpperCase()
  return /^[0-9A-F]{6}$/.test(clean) ? clean : undefined
}

export const resolveSlidePalette = (
  deckTheme: SlideThemeId,
  style?: SlideStyleOverride
): SlideThemePalette => {
  const base = SLIDE_THEMES[deckTheme] ?? SLIDE_THEMES.ocean_pro
  if (!style) {
    return base
  }
  const bg = normalizeHexColor(style.bgColor)
  const surface = normalizeHexColor(style.surfaceColor)
  const primary = normalizeHexColor(style.primaryColor)
  const accent = normalizeHexColor(style.accentColor)
  const text = normalizeHexColor(style.textColor)
  const muted = normalizeHexColor(style.mutedColor)
  const border = normalizeHexColor(style.borderColor)
  return {
    ...base,
    bg: bg ?? base.bg,
    coverBg: bg ?? base.coverBg,
    surface: surface ?? base.surface,
    primary: primary ?? base.primary,
    accent: accent ?? base.accent,
    text: text ?? base.text,
    coverText: text ?? base.coverText,
    muted: muted ?? base.muted,
    coverMuted: muted ?? base.coverMuted,
    border: border ?? base.border,
  }
}

const mapAlign = (align?: SlideStyleOverride['align']): 'l' | 'ctr' | 'r' => {
  if (align === 'center') {
    return 'ctr'
  }
  if (align === 'right') {
    return 'r'
  }
  return 'l'
}

const titleScaleFactor = (scale?: SlideStyleOverride['titleScale']): number => {
  if (scale === 'sm') {
    return 0.85
  }
  if (scale === 'lg') {
    return 1.22
  }
  return 1
}

const cardAppearance = (
  cardStyle: SlideCardStyle | undefined,
  palette: SlideThemePalette
): { fillHex?: string; lineHex?: string } => {
  switch (cardStyle) {
    case 'outlined':
      return { lineHex: palette.primary }
    case 'soft':
      return { fillHex: palette.surfaceAlt }
    case 'minimal':
      return {}
    case 'solid':
    default:
      return { fillHex: palette.surface, lineHex: palette.border }
  }
}

type ParagraphSpec = {
  text: string
  bold?: boolean
  italic?: boolean
  fontSizePt?: number
  colorHex?: string
  align?: 'l' | 'ctr' | 'r'
  spaceAfterPt?: number
  lineSpacingPct?: number
  bulletPrefix?: string
  highlightPrefixBold?: boolean
}

type ShapeCounter = { nextId: number }

const takeId = (counter: ShapeCounter): number => {
  const id = counter.nextId
  counter.nextId += 1
  return id
}

const pt = (points: number): number => Math.round(points * 100)

const buildRunProps = (sizePt: number, colorHex: string, bold: boolean, italic: boolean): string =>
  `<a:rPr lang="zh-CN" altLang="en-US" sz="${pt(sizePt)}" b="${bold ? 1 : 0}" i="${italic ? 1 : 0}" dirty="0"><a:solidFill><a:srgbClr val="${colorHex}"/></a:solidFill><a:latin typeface="${FONT_NAME}"/><a:ea typeface="${FONT_NAME}"/><a:cs typeface="${FONT_NAME}"/></a:rPr>`

const splitPrefixHighlight = (raw: string): { prefix: string; rest: string } | null => {
  const idx = raw.search(/[：:]/)
  if (idx <= 0 || idx > 22) {
    return null
  }
  const sep = raw[idx]
  const prefix = raw.slice(0, idx + 1)
  const rest = raw.slice(idx + 1).trimStart()
  if (!rest || (sep === ':' && /^https?$/i.test(raw.slice(0, idx)))) {
    return null
  }
  return { prefix, rest }
}

const buildParagraphXml = (spec: ParagraphSpec, defaultColor: string): string => {
  const size = spec.fontSizePt ?? 16
  const color = spec.colorHex ?? defaultColor
  const align = spec.align ?? 'l'
  const spaceAfter = pt(spec.spaceAfterPt ?? 6)
  const lnSpc = spec.lineSpacingPct
    ? `<a:lnSpc><a:spcPct val="${Math.round(spec.lineSpacingPct * 1000)}"/></a:lnSpc>`
    : ''
  const pPr = `<a:pPr algn="${align}">${lnSpc}<a:spcAft><a:spcPts val="${spaceAfter}"/></a:spcAft><a:buNone/></a:pPr>`

  const runs: string[] = []
  if (spec.bulletPrefix) {
    runs.push(
      `<a:r>${buildRunProps(size, color, true, false)}<a:t>${escapeXml(spec.bulletPrefix)}</a:t></a:r>`
    )
  }

  const lines = spec.text.split('\n')
  lines.forEach((line, lineIdx) => {
    if (lineIdx > 0) {
      runs.push(
        `<a:br>${buildRunProps(size, color, Boolean(spec.bold), Boolean(spec.italic))}</a:br>`
      )
    }
    const split = lineIdx === 0 && spec.highlightPrefixBold ? splitPrefixHighlight(line) : null
    if (split) {
      runs.push(
        `<a:r>${buildRunProps(size, color, true, Boolean(spec.italic))}<a:t xml:space="preserve">${escapeXml(`${split.prefix} `)}</a:t></a:r>`
      )
      runs.push(
        `<a:r>${buildRunProps(size, color, Boolean(spec.bold), Boolean(spec.italic))}<a:t xml:space="preserve">${escapeXml(split.rest)}</a:t></a:r>`
      )
    } else {
      runs.push(
        `<a:r>${buildRunProps(size, color, Boolean(spec.bold), Boolean(spec.italic))}<a:t xml:space="preserve">${escapeXml(line || ' ')}</a:t></a:r>`
      )
    }
  })

  return `<a:p>${pPr}${runs.join('')}<a:endParaRPr lang="zh-CN" sz="${pt(size)}"/></a:p>`
}

const buildShape = ({
  id,
  name,
  x,
  y,
  w,
  h,
  geom = 'rect',
  fillHex,
  lineHex,
  linePt = 1,
  paragraphs = [],
  defaultColor = '111827',
  anchor = 't',
  padX = 120_000,
  padY = 80_000,
}: {
  id: number
  name: string
  x: number
  y: number
  w: number
  h: number
  geom?: 'rect' | 'roundRect' | 'ellipse'
  fillHex?: string
  lineHex?: string
  linePt?: number
  paragraphs?: ParagraphSpec[]
  defaultColor?: string
  anchor?: 't' | 'ctr' | 'b'
  padX?: number
  padY?: number
}): string => {
  const fillXml = fillHex
    ? `<a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>`
    : '<a:noFill/>'
  const lineXml = lineHex
    ? `<a:ln w="${Math.round(linePt * 12700)}"><a:solidFill><a:srgbClr val="${lineHex}"/></a:solidFill></a:ln>`
    : '<a:ln><a:noFill/></a:ln>'
  const avLst =
    geom === 'roundRect' ? '<a:avLst><a:gd name="adj" fmla="val 6000"/></a:avLst>' : '<a:avLst/>'
  const parasXml =
    paragraphs.length > 0
      ? paragraphs.map((p) => buildParagraphXml(p, defaultColor)).join('')
      : '<a:p><a:endParaRPr lang="zh-CN"/></a:p>'

  return `<p:sp>
  <p:nvSpPr>
    <p:cNvPr id="${id}" name="${escapeXml(name)}"/>
    <p:cNvSpPr/>
    <p:nvPr/>
  </p:nvSpPr>
  <p:spPr>
    <a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></a:xfrm>
    <a:prstGeom prst="${geom}">${avLst}</a:prstGeom>
    ${fillXml}
    ${lineXml}
  </p:spPr>
  <p:txBody>
    <a:bodyPr wrap="square" lIns="${padX}" tIns="${padY}" rIns="${padX}" bIns="${padY}" anchor="${anchor}"/>
    <a:lstStyle/>
    ${parasXml}
  </p:txBody>
</p:sp>`
}

const buildNativeTable = ({
  id,
  x,
  y,
  w,
  h,
  table,
  palette,
}: {
  id: number
  x: number
  y: number
  w: number
  h: number
  table: SlideTable
  palette: SlideThemePalette
}): string => {
  const headers = table.headers.length > 0 ? table.headers : ['列 1', '列 2']
  const colCount = headers.length
  const rows = [headers, ...table.rows.slice(0, 7)]
  const rowCount = rows.length
  const colW = Math.floor(w / colCount)
  const rowH = Math.max(420_000, Math.floor(h / rowCount))

  const gridCols = Array.from({ length: colCount }, () => `<a:gridCol w="${colW}"/>`).join('')
  const rowsXml = rows
    .map((row, rowIdx) => {
      const isHeader = rowIdx === 0
      const bg = isHeader
        ? palette.primary
        : rowIdx % 2 === 1
          ? palette.surface
          : palette.surfaceAlt
      const txtColor = isHeader ? palette.onPrimary : palette.text
      const fontSizePt = colCount > 4 ? 12 : 14

      const cellsXml = Array.from({ length: colCount }, (_, colIdx) => {
        const cellVal = (row[colIdx] ?? '').trim() || '-'
        return `<a:tc marL="100000" marR="100000" marT="60000" marB="60000" anchor="ctr">
          <a:txBody>
            <a:bodyPr/>
            <a:lstStyle/>
            ${buildParagraphXml(
              {
                text: cellVal,
                bold: isHeader || colIdx === 0,
                fontSizePt,
                colorHex: txtColor,
                align: isHeader ? 'ctr' : 'l',
                spaceAfterPt: 0,
              },
              txtColor
            )}
          </a:txBody>
          <a:tcPr anchor="ctr">
            <a:lnL w="12700"><a:solidFill><a:srgbClr val="${palette.border}"/></a:solidFill></a:lnL>
            <a:lnR w="12700"><a:solidFill><a:srgbClr val="${palette.border}"/></a:solidFill></a:lnR>
            <a:lnT w="12700"><a:solidFill><a:srgbClr val="${palette.border}"/></a:solidFill></a:lnT>
            <a:lnB w="12700"><a:solidFill><a:srgbClr val="${palette.border}"/></a:solidFill></a:lnB>
            <a:solidFill><a:srgbClr val="${bg}"/></a:solidFill>
          </a:tcPr>
        </a:tc>`
      }).join('')

      return `<a:tr h="${rowH}">${cellsXml}</a:tr>`
    })
    .join('')

  return `<p:graphicFrame>
  <p:nvGraphicFramePr>
    <p:cNvPr id="${id}" name="Table"/>
    <p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>
    <p:nvPr/>
  </p:nvGraphicFramePr>
  <p:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></p:xfrm>
  <a:graphic>
    <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
      <a:tbl>
        <a:tblPr firstRow="1" bandRow="1"/>
        <a:tblGrid>${gridCols}</a:tblGrid>
        ${rowsXml}
      </a:tbl>
    </a:graphicData>
  </a:graphic>
</p:graphicFrame>`
}

const renderChromeHeader = (
  slide: SlideItem,
  deckTitle: string,
  slideIdx: number,
  totalSlides: number,
  palette: SlideThemePalette,
  counter: ShapeCounter
): string[] => {
  const shapes: string[] = []
  const align = mapAlign(slide.style?.align)
  const scale = titleScaleFactor(slide.style?.titleScale)
  const showHeaderBar = slide.style?.showHeaderBar !== false
  const showFooter = slide.style?.showFooter !== false

  const badgeText = slide.sectionLabel?.trim() || deckTitle
  if (badgeText && showHeaderBar) {
    shapes.push(
      buildShape({
        id: takeId(counter),
        name: 'SectionLabel',
        x: 680_000,
        y: 260_000,
        w: 10_800_000,
        h: 320_000,
        paragraphs: [
          {
            text: badgeText.toUpperCase(),
            bold: true,
            fontSizePt: 11,
            colorHex: palette.primary,
            align,
            spaceAfterPt: 0,
          },
        ],
        padX: 0,
        padY: 0,
      })
    )
  }

  // 主标题（增强字号层级，保持干净留白）
  const baseTitlePt = slide.title.length > 26 ? 26 : 30
  const titleFontPt = Math.round(baseTitlePt * scale)
  shapes.push(
    buildShape({
      id: takeId(counter),
      name: 'SlideTitle',
      x: 680_000,
      y: 540_000,
      w: 10_800_000,
      h: 680_000,
      paragraphs: [
        {
          text: slide.title,
          bold: true,
          fontSizePt: titleFontPt,
          colorHex: palette.text,
          align,
          spaceAfterPt: 0,
        },
      ],
      padX: 0,
      padY: 0,
    })
  )

  // 副标题 / 核心导语
  if (slide.subtitle?.trim()) {
    shapes.push(
      buildShape({
        id: takeId(counter),
        name: 'SlideSubtitle',
        x: 680_000,
        y: 1_190_000,
        w: 10_800_000,
        h: 380_000,
        paragraphs: [
          {
            text: slide.subtitle.trim(),
            fontSizePt: 14,
            colorHex: palette.muted,
            align,
            spaceAfterPt: 0,
          },
        ],
        padX: 0,
        padY: 0,
      })
    )
  }

  // 页脚
  if (showFooter) {
    shapes.push(
      buildShape({
        id: takeId(counter),
        name: 'FooterTitle',
        x: 680_000,
        y: 6_360_000,
        w: 8_000_000,
        h: 320_000,
        paragraphs: [
          {
            text: deckTitle,
            fontSizePt: 10,
            colorHex: palette.muted,
            spaceAfterPt: 0,
          },
        ],
        padX: 0,
        padY: 0,
      })
    )
    shapes.push(
      buildShape({
        id: takeId(counter),
        name: 'FooterPageNum',
        x: 10_200_000,
        y: 6_360_000,
        w: 1_312_000,
        h: 320_000,
        paragraphs: [
          {
            text: `${slideIdx + 1} / ${totalSlides}`,
            bold: true,
            fontSizePt: 10,
            colorHex: palette.muted,
            align: 'r',
            spaceAfterPt: 0,
          },
        ],
        padX: 0,
        padY: 0,
      })
    )
  }

  return shapes
}

const renderCoverSlide = (
  slide: SlideItem,
  deck: SlideDeck,
  palette: SlideThemePalette,
  counter: ShapeCounter
): string[] => {
  const shapes: string[] = []

  if (slide.sectionLabel?.trim()) {
    shapes.push(
      buildShape({
        id: takeId(counter),
        name: 'CoverTag',
        x: 960_000,
        y: 1_320_000,
        w: 9_800_000,
        h: 360_000,
        paragraphs: [
          {
            text: slide.sectionLabel.trim().toUpperCase(),
            bold: true,
            fontSizePt: 13,
            colorHex: palette.accent,
            spaceAfterPt: 0,
          },
        ],
        padX: 0,
        padY: 0,
      })
    )
  }

  const coverAlign = mapAlign(slide.style?.align)
  const titlePt = Math.round(
    (slide.title.length > 22 ? 34 : 42) * titleScaleFactor(slide.style?.titleScale)
  )
  shapes.push(
    buildShape({
      id: takeId(counter),
      name: 'CoverTitle',
      x: 960_000,
      y: 1_850_000,
      w: 10_200_000,
      h: 1_900_000,
      paragraphs: [
        {
          text: slide.title,
          bold: true,
          fontSizePt: titlePt,
          colorHex: palette.coverText,
          align: coverAlign,
          lineSpacingPct: 120,
          spaceAfterPt: 0,
        },
      ],
      anchor: 'ctr',
      padX: 0,
      padY: 0,
    })
  )

  const subtitle = slide.subtitle?.trim() || deck.subtitle?.trim()
  if (subtitle) {
    shapes.push(
      buildShape({
        id: takeId(counter),
        name: 'CoverSubtitle',
        x: 960_000,
        y: 3_880_000,
        w: 10_000_000,
        h: 960_000,
        paragraphs: [
          {
            text: subtitle,
            fontSizePt: 18,
            colorHex: palette.coverMuted,
            lineSpacingPct: 130,
            spaceAfterPt: 0,
          },
        ],
        padX: 0,
        padY: 0,
      })
    )
  }

  const footerMeta = [deck.author?.trim() || 'my-whale', new Date().toISOString().slice(0, 10)]
    .filter(Boolean)
    .join('  ·  ')
  shapes.push(
    buildShape({
      id: takeId(counter),
      name: 'CoverMeta',
      x: 960_000,
      y: 5_750_000,
      w: 9_800_000,
      h: 400_000,
      paragraphs: [
        {
          text: footerMeta,
          fontSizePt: 13,
          colorHex: palette.coverMuted,
          spaceAfterPt: 0,
        },
      ],
      padX: 0,
      padY: 0,
    })
  )

  return shapes
}

const renderClosingSlide = (
  slide: SlideItem,
  deck: SlideDeck,
  palette: SlideThemePalette,
  counter: ShapeCounter
): string[] => {
  const shapes: string[] = []
  shapes.push(
    buildShape({
      id: takeId(counter),
      name: 'ClosingTitle',
      x: 1_200_000,
      y: 2_250_000,
      w: 9_792_000,
      h: 1_200_000,
      paragraphs: [
        {
          text: slide.title,
          bold: true,
          fontSizePt: 40,
          colorHex: palette.coverText,
          align: 'ctr',
          spaceAfterPt: 0,
        },
      ],
      anchor: 'ctr',
      padX: 0,
      padY: 0,
    })
  )
  const sub = slide.subtitle?.trim() || slide.bullets?.[0] || deck.title
  if (sub) {
    shapes.push(
      buildShape({
        id: takeId(counter),
        name: 'ClosingSub',
        x: 1_600_000,
        y: 3_560_000,
        w: 8_992_000,
        h: 900_000,
        paragraphs: [
          {
            text: sub,
            fontSizePt: 18,
            colorHex: palette.coverMuted,
            align: 'ctr',
            spaceAfterPt: 0,
          },
        ],
        padX: 0,
        padY: 0,
      })
    )
  }
  return shapes
}

const renderSlideShapes = (
  slide: SlideItem,
  deck: SlideDeck,
  slideIdx: number,
  palette: SlideThemePalette,
  slideImageRels: Array<{ img: SlideImageItem; rId?: string }> = []
): { xml: string; bgHex: string } => {
  const counter: ShapeCounter = { nextId: 2 }

  if (slide.layout === 'cover') {
    const shapes = renderCoverSlide(slide, deck, palette, counter)
    return { xml: shapes.join('\n'), bgHex: palette.coverBg }
  }
  if (slide.layout === 'closing') {
    const shapes = renderClosingSlide(slide, deck, palette, counter)
    return { xml: shapes.join('\n'), bgHex: palette.coverBg }
  }

  const shapes = renderChromeHeader(
    slide,
    deck.title,
    slideIdx,
    deck.slides.length,
    palette,
    counter
  )
  const contentTop = slide.subtitle?.trim() ? 1_780_000 : 1_480_000
  const contentH = 6_160_000 - contentTop

  const boxStyle = cardAppearance(slide.style?.cardStyle, palette)
  switch (slide.layout) {
    case 'agenda': {
      const items = (slide.bullets ?? []).slice(0, 6)
      const cols =
        slide.style?.columnsCount === 1 || slide.style?.columnsCount === 2
          ? slide.style.columnsCount
          : items.length > 3
            ? 2
            : 1
      const colW = cols === 2 ? 5_260_000 : 10_832_000
      const gapX = 312_000
      const rows = Math.ceil(items.length / cols)
      const rowH = Math.min(
        1_200_000,
        Math.floor((contentH - (rows - 1) * 180_000) / Math.max(1, rows))
      )
      items.forEach((item, idx) => {
        const c = cols === 2 ? idx % 2 : 0
        const r = cols === 2 ? Math.floor(idx / 2) : idx
        const x = 680_000 + c * (colW + gapX)
        const y = contentTop + r * (rowH + 180_000)
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `AgendaCard${idx + 1}`,
            x,
            y,
            w: colW,
            h: rowH,
            geom: 'roundRect',
            fillHex: boxStyle.fillHex,
            lineHex: boxStyle.lineHex,
          })
        )
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `AgendaNum${idx + 1}`,
            x: x + 160_000,
            y: y + Math.floor((rowH - 460_000) / 2),
            w: 520_000,
            h: 460_000,
            geom: 'roundRect',
            fillHex: palette.primary,
            paragraphs: [
              {
                text: String(idx + 1).padStart(2, '0'),
                bold: true,
                fontSizePt: 16,
                colorHex: palette.onPrimary,
                align: 'ctr',
                spaceAfterPt: 0,
              },
            ],
            anchor: 'ctr',
            padX: 40_000,
            padY: 20_000,
          })
        )
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `AgendaText${idx + 1}`,
            x: x + 800_000,
            y: y + 80_000,
            w: colW - 940_000,
            h: rowH - 160_000,
            paragraphs: [
              {
                text: item,
                fontSizePt: items.length > 4 ? 15 : 17,
                colorHex: palette.text,
                highlightPrefixBold: true,
                spaceAfterPt: 0,
              },
            ],
            anchor: 'ctr',
            padX: 40_000,
            padY: 40_000,
          })
        )
      })
      break
    }

    case 'two_column': {
      const colLeft = slide.columns?.[0] ?? {
        heading: '要点一',
        items: (slide.bullets ?? []).slice(0, 4),
      }
      const colRight = slide.columns?.[1] ?? {
        heading: '要点二',
        items: (slide.bullets ?? []).slice(4, 8),
      }
      const colW = 5_240_000
      const gap = 352_000
      ;[colLeft, colRight].forEach((col, cIdx) => {
        const x = 680_000 + cIdx * (colW + gap)
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `ColCard${cIdx + 1}`,
            x,
            y: contentTop,
            w: colW,
            h: contentH,
            geom: 'roundRect',
            fillHex: palette.surface,
            lineHex: palette.border,
          })
        )
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `ColHeaderBg${cIdx + 1}`,
            x,
            y: contentTop,
            w: colW,
            h: 560_000,
            geom: 'roundRect',
            fillHex: cIdx === 0 ? palette.primary : palette.accent,
            paragraphs: [
              {
                text: col.heading || (cIdx === 0 ? '核心方案' : '关键价值'),
                bold: true,
                fontSizePt: 17,
                colorHex: palette.onPrimary,
                spaceAfterPt: 0,
              },
            ],
            anchor: 'ctr',
            padX: 200_000,
            padY: 40_000,
          })
        )
        const bullets = col.items.length > 0 ? col.items : ['—']
        const itemFont = bullets.length > 5 ? 13 : 15
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `ColBody${cIdx + 1}`,
            x: x + 160_000,
            y: contentTop + 680_000,
            w: colW - 320_000,
            h: contentH - 780_000,
            paragraphs: bullets.slice(0, 6).map((b) => ({
              text: b,
              bulletPrefix: '▸ ',
              fontSizePt: itemFont,
              colorHex: palette.text,
              highlightPrefixBold: true,
              lineSpacingPct: 125,
              spaceAfterPt: 10,
            })),
            padX: 60_000,
            padY: 40_000,
          })
        )
      })
      break
    }

    case 'cards': {
      const cards: SlideCard[] = (
        slide.cards && slide.cards.length > 0
          ? slide.cards
          : (slide.bullets ?? []).slice(0, 4).map((b, i) => {
              const split = splitPrefixHighlight(b)
              return split
                ? { title: split.prefix.replace(/[：:]$/, ''), body: split.rest }
                : { title: `要点 ${i + 1}`, body: b }
            })
      ).slice(0, 6)
      const cols =
        slide.style?.columnsCount ??
        (cards.length <= 2 ? cards.length || 1 : cards.length === 4 ? 2 : 3)
      const rows = Math.ceil(cards.length / cols)
      const gapX = 240_000
      const gapY = 220_000
      const cardW = Math.floor((10_832_000 - gapX * (cols - 1)) / cols)
      const cardH = Math.floor((contentH - gapY * (rows - 1)) / Math.max(1, rows))

      cards.forEach((card, idx) => {
        const c = idx % cols
        const r = Math.floor(idx / cols)
        const x = 680_000 + c * (cardW + gapX)
        const y = contentTop + r * (cardH + gapY)
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `CardBg${idx + 1}`,
            x,
            y,
            w: cardW,
            h: cardH,
            geom: 'roundRect',
            fillHex: boxStyle.fillHex,
            lineHex: boxStyle.lineHex,
          })
        )
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `CardTopStrip${idx + 1}`,
            x,
            y,
            w: cardW,
            h: 84_000,
            fillHex: idx % 2 === 0 ? palette.primary : palette.accent,
            padX: 0,
            padY: 0,
          })
        )
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `CardText${idx + 1}`,
            x: x + 160_000,
            y: y + 180_000,
            w: cardW - 320_000,
            h: cardH - 280_000,
            paragraphs: [
              {
                text: card.title,
                bold: true,
                fontSizePt: rows > 1 ? 16 : 19,
                colorHex: palette.primary,
                spaceAfterPt: 8,
              },
              {
                text: card.body,
                fontSizePt: rows > 1 ? 13 : 15,
                colorHex: palette.text,
                lineSpacingPct: 128,
                spaceAfterPt: 0,
              },
            ],
            padX: 40_000,
            padY: 20_000,
          })
        )
      })
      break
    }

    case 'metrics': {
      const metrics: SlideMetric[] = (
        slide.metrics && slide.metrics.length > 0
          ? slide.metrics
          : [{ value: '100%', label: '目标达成', detail: slide.bullets?.[0] ?? '' }]
      ).slice(0, 4)
      const count = metrics.length
      const gap = 240_000
      const boxW = Math.floor((10_832_000 - gap * (count - 1)) / count)
      const boxH = slide.bullets && slide.bullets.length > 0 ? 2_500_000 : 3_400_000

      metrics.forEach((m, idx) => {
        const x = 680_000 + idx * (boxW + gap)
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `MetricBox${idx + 1}`,
            x,
            y: contentTop + 120_000,
            w: boxW,
            h: boxH,
            geom: 'roundRect',
            fillHex: palette.surfaceAlt,
            lineHex: palette.border,
          })
        )
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `MetricText${idx + 1}`,
            x: x + 120_000,
            y: contentTop + 260_000,
            w: boxW - 240_000,
            h: boxH - 280_000,
            paragraphs: [
              {
                text: m.value,
                bold: true,
                fontSizePt: count >= 4 ? 30 : 36,
                colorHex: palette.primary,
                align: 'ctr',
                spaceAfterPt: 8,
              },
              {
                text: m.label,
                bold: true,
                fontSizePt: 15,
                colorHex: palette.text,
                align: 'ctr',
                spaceAfterPt: 6,
              },
              ...(m.detail
                ? [
                    {
                      text: m.detail,
                      fontSizePt: 12,
                      colorHex: palette.muted,
                      align: 'ctr' as const,
                      spaceAfterPt: 0,
                    },
                  ]
                : []),
            ],
            anchor: 'ctr',
            padX: 40_000,
            padY: 40_000,
          })
        )
      })

      if (slide.bullets && slide.bullets.length > 0) {
        const noteY = contentTop + boxH + 260_000
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: 'MetricsNotes',
            x: 680_000,
            y: noteY,
            w: 10_832_000,
            h: Math.max(800_000, 6_140_000 - noteY),
            geom: 'roundRect',
            fillHex: palette.surface,
            lineHex: palette.border,
            paragraphs: slide.bullets.slice(0, 3).map((b) => ({
              text: b,
              bulletPrefix: '● ',
              fontSizePt: 14,
              colorHex: palette.text,
              highlightPrefixBold: true,
              spaceAfterPt: 6,
            })),
            padX: 180_000,
            padY: 100_000,
          })
        )
      }
      break
    }

    case 'table': {
      const tableData: SlideTable = slide.table ?? {
        headers: ['项目', '说明'],
        rows: (slide.bullets ?? []).map((b, i) => [String(i + 1), b]),
      }
      shapes.push(
        buildNativeTable({
          id: takeId(counter),
          x: 680_000,
          y: contentTop + 60_000,
          w: 10_832_000,
          h: Math.min(contentH - 120_000, (tableData.rows.length + 1) * 580_000),
          table: tableData,
          palette,
        })
      )
      break
    }

    case 'timeline': {
      const steps: SlideTimelineStep[] = (
        slide.timeline && slide.timeline.length > 0
          ? slide.timeline
          : (slide.bullets ?? []).slice(0, 5).map((b, i) => ({
              step: `阶段 ${i + 1}`,
              title: splitPrefixHighlight(b)?.prefix.replace(/[：:]$/, '') || `节点 ${i + 1}`,
              detail: splitPrefixHighlight(b)?.rest || b,
            }))
      ).slice(0, 5)
      const count = steps.length || 1
      const gap = 180_000
      const stepW = Math.floor((10_832_000 - gap * (count - 1)) / count)
      const lineY = contentTop + 640_000

      shapes.push(
        buildShape({
          id: takeId(counter),
          name: 'TimelineAxis',
          x: 680_000 + Math.floor(stepW / 2),
          y: lineY,
          w: Math.max(400_000, 10_832_000 - stepW),
          h: 36_000,
          fillHex: palette.accent,
          padX: 0,
          padY: 0,
        })
      )

      steps.forEach((st, idx) => {
        const x = 680_000 + idx * (stepW + gap)
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `TimelineBadge${idx + 1}`,
            x: x + Math.floor((stepW - 1_100_000) / 2),
            y: contentTop + 360_000,
            w: 1_100_000,
            h: 560_000,
            geom: 'roundRect',
            fillHex: palette.primary,
            paragraphs: [
              {
                text: st.step || `0${idx + 1}`,
                bold: true,
                fontSizePt: 13,
                colorHex: palette.onPrimary,
                align: 'ctr',
                spaceAfterPt: 0,
              },
            ],
            anchor: 'ctr',
            padX: 40_000,
            padY: 20_000,
          })
        )
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `TimelineCard${idx + 1}`,
            x,
            y: contentTop + 1_120_000,
            w: stepW,
            h: contentH - 1_220_000,
            geom: 'roundRect',
            fillHex: palette.surface,
            lineHex: palette.border,
            paragraphs: [
              {
                text: st.title,
                bold: true,
                fontSizePt: count >= 5 ? 14 : 16,
                colorHex: palette.primary,
                spaceAfterPt: 8,
              },
              {
                text: st.detail,
                fontSizePt: count >= 5 ? 12 : 13,
                colorHex: palette.text,
                lineSpacingPct: 125,
                spaceAfterPt: 0,
              },
            ],
            padX: 110_000,
            padY: 120_000,
          })
        )
      })
      break
    }

    case 'quote': {
      const q = slide.quote ?? {
        text: slide.bullets?.[0] || slide.subtitle || slide.title,
        author: '',
      }
      shapes.push(
        buildShape({
          id: takeId(counter),
          name: 'QuotePanel',
          x: 960_000,
          y: contentTop + 260_000,
          w: 10_272_000,
          h: 3_400_000,
          geom: 'roundRect',
          fillHex: palette.surfaceAlt,
          lineHex: palette.border,
        })
      )
      shapes.push(
        buildShape({
          id: takeId(counter),
          name: 'QuoteBar',
          x: 960_000,
          y: contentTop + 260_000,
          w: 120_000,
          h: 3_400_000,
          fillHex: palette.primary,
          padX: 0,
          padY: 0,
        })
      )
      shapes.push(
        buildShape({
          id: takeId(counter),
          name: 'QuoteText',
          x: 1_360_000,
          y: contentTop + 480_000,
          w: 9_480_000,
          h: 2_900_000,
          paragraphs: [
            {
              text: `“${q.text}”`,
              italic: true,
              bold: true,
              fontSizePt: q.text.length > 90 ? 20 : 24,
              colorHex: palette.text,
              lineSpacingPct: 135,
              spaceAfterPt: 16,
            },
            ...(q.author?.trim()
              ? [
                  {
                    text: `—— ${q.author.trim()}`,
                    bold: true,
                    fontSizePt: 15,
                    colorHex: palette.primary,
                    align: 'r' as const,
                    spaceAfterPt: 0,
                  },
                ]
              : []),
          ],
          anchor: 'ctr',
          padX: 80_000,
          padY: 80_000,
        })
      )
      break
    }

    case 'custom': {
      const blocks = slide.blocks ?? []
      const areaX = 680_000
      const areaW = 10_832_000
      blocks.forEach((blk, idx) => {
        const bx = areaX + Math.round((blk.x / 100) * areaW)
        const by = contentTop + Math.round((blk.y / 100) * contentH)
        const bw = Math.max(600_000, Math.round((blk.w / 100) * areaW))
        const bh = Math.max(400_000, Math.round((blk.h / 100) * contentH))
        const blkBg =
          blk.bgColor ?? (blk.kind === 'callout' ? palette.surfaceAlt : boxStyle.fillHex)
        const blkAccent = blk.accentColor ?? palette.primary
        const blkText = blk.textColor ?? palette.text
        const blkAlign = mapAlign(blk.align ?? slide.style?.align)
        const paras: ParagraphSpec[] = []

        if (blk.kind === 'stat') {
          if (blk.value) {
            paras.push({
              text: blk.value,
              bold: true,
              fontSizePt: 28,
              colorHex: blkAccent,
              align: blk.align ? blkAlign : 'ctr',
              spaceAfterPt: 6,
            })
          }
          if (blk.title) {
            paras.push({
              text: blk.title,
              bold: true,
              fontSizePt: 15,
              colorHex: blkText,
              align: blk.align ? blkAlign : 'ctr',
              spaceAfterPt: 4,
            })
          }
          if (blk.body) {
            paras.push({
              text: blk.body,
              fontSizePt: 12,
              colorHex: palette.muted,
              align: blk.align ? blkAlign : 'ctr',
              spaceAfterPt: 0,
            })
          }
        } else {
          if (blk.title) {
            paras.push({
              text: blk.title,
              bold: true,
              fontSizePt: 16,
              colorHex: blkAccent,
              align: blkAlign,
              spaceAfterPt: 6,
            })
          }
          if (blk.body) {
            paras.push({
              text: blk.body,
              fontSizePt: 13.5,
              colorHex: blkText,
              align: blkAlign,
              lineSpacingPct: 125,
              spaceAfterPt: blk.items?.length ? 6 : 0,
            })
          }
          if (blk.items && blk.items.length > 0) {
            for (const line of blk.items) {
              paras.push({
                text: line,
                bulletPrefix: '▸ ',
                fontSizePt: 13,
                colorHex: blkText,
                align: blkAlign,
                highlightPrefixBold: true,
                lineSpacingPct: 125,
                spaceAfterPt: 5,
              })
            }
          }
        }

        shapes.push(
          buildShape({
            id: takeId(counter),
            name: `CustomBlock${idx + 1}`,
            x: bx,
            y: by,
            w: bw,
            h: bh,
            geom: blk.kind === 'text' ? 'rect' : 'roundRect',
            fillHex: blk.kind === 'text' ? undefined : blkBg,
            lineHex:
              blk.kind === 'text'
                ? undefined
                : blk.kind === 'callout'
                  ? blkAccent
                  : boxStyle.lineHex,
            linePt: blk.kind === 'callout' ? 1.75 : 1,
            paragraphs: paras,
            anchor: blk.kind === 'stat' ? 'ctr' : 't',
            padX: 140_000,
            padY: 110_000,
          })
        )
      })
      break
    }

    case 'chart': {
      const chart = slide.chart
      const takeaways = (slide.bullets ?? []).slice(0, 5)
      if (chart && chart.categories.length > 0 && chart.series.length > 0) {
        const hasTakeaways = takeaways.length > 0
        const chartW = hasTakeaways ? 6_900_000 : 10_832_000
        shapes.push(
          ...buildPptxChartShapes({
            chart,
            x: 680_000,
            y: contentTop + 50_000,
            w: chartW,
            h: contentH - 110_000,
            palette,
            cardFillHex: boxStyle.fillHex,
            cardLineHex: boxStyle.lineHex,
            takeId: () => takeId(counter),
          })
        )
        if (hasTakeaways) {
          shapes.push(
            buildShape({
              id: takeId(counter),
              name: 'ChartTakeaways',
              x: 7_820_000,
              y: contentTop + 50_000,
              w: 3_692_000,
              h: contentH - 110_000,
              geom: 'roundRect',
              fillHex: palette.surfaceAlt,
              lineHex: boxStyle.lineHex,
              paragraphs: takeaways.map((b) => ({
                text: b,
                bulletPrefix: '▸ ',
                fontSizePt: 13.5,
                colorHex: palette.text,
                align: mapAlign(slide.style?.align),
                highlightPrefixBold: true,
                lineSpacingPct: 128,
                spaceAfterPt: 10,
              })),
              padX: 200_000,
              padY: 200_000,
            })
          )
        }
        break
      }
      break
    }

    case 'image_text': {
      const imgs: Array<{ img: SlideImageItem; rId?: string }> = (
        slideImageRels.length > 0
          ? slideImageRels
          : (slide.images ?? []).map((img): { img: SlideImageItem; rId?: string } => ({ img }))
      ).slice(0, 2)
      const pos = slide.imagePosition ?? 'right'
      const areaX = 680_000
      const areaY = contentTop + 50_000
      const areaW = 10_832_000
      const areaH = contentH - 110_000
      const gap = 260_000

      let textBox = { x: areaX, y: areaY, w: Math.round(areaW * 0.48), h: areaH }
      let imgBox = {
        x: areaX + Math.round(areaW * 0.48) + gap,
        y: areaY,
        w: areaW - Math.round(areaW * 0.48) - gap,
        h: areaH,
      }
      if (pos === 'left') {
        imgBox = { x: areaX, y: areaY, w: Math.round(areaW * 0.48), h: areaH }
        textBox = {
          x: areaX + Math.round(areaW * 0.48) + gap,
          y: areaY,
          w: areaW - Math.round(areaW * 0.48) - gap,
          h: areaH,
        }
      } else if (pos === 'top') {
        imgBox = { x: areaX, y: areaY, w: areaW, h: Math.round(areaH * 0.56) }
        textBox = {
          x: areaX,
          y: areaY + Math.round(areaH * 0.56) + 180_000,
          w: areaW,
          h: areaH - Math.round(areaH * 0.56) - 180_000,
        }
      }

      const cards = (slide.cards ?? []).slice(0, 3)
      const bullets = (slide.bullets ?? []).slice(0, 5)
      if (cards.length > 0 && pos !== 'top') {
        const cardGap = 140_000
        const ch = Math.floor((textBox.h - cardGap * (cards.length - 1)) / cards.length)
        cards.forEach((card, cIdx) => {
          shapes.push(
            buildShape({
              id: takeId(counter),
              name: `ImgTextCard${cIdx + 1}`,
              x: textBox.x,
              y: textBox.y + cIdx * (ch + cardGap),
              w: textBox.w,
              h: ch,
              geom: 'roundRect',
              fillHex: boxStyle.fillHex,
              lineHex: boxStyle.lineHex,
              paragraphs: [
                ...(card.title
                  ? [
                      {
                        text: card.title,
                        bold: true,
                        fontSizePt: 14,
                        colorHex: palette.primary,
                        spaceAfterPt: 4,
                      },
                    ]
                  : []),
                ...(card.body
                  ? [
                      {
                        text: card.body,
                        fontSizePt: 12.5,
                        colorHex: palette.text,
                        lineSpacingPct: 124,
                      },
                    ]
                  : []),
              ],
              padX: 180_000,
              padY: 130_000,
            })
          )
        })
      } else {
        shapes.push(
          buildShape({
            id: takeId(counter),
            name: 'ImgTextBody',
            x: textBox.x,
            y: textBox.y,
            w: textBox.w,
            h: textBox.h,
            geom: 'roundRect',
            fillHex: boxStyle.fillHex,
            lineHex: boxStyle.lineHex,
            paragraphs:
              bullets.length > 0
                ? bullets.map((b) => ({
                    text: b,
                    bulletPrefix: '● ',
                    fontSizePt: 14.5,
                    colorHex: palette.text,
                    align: mapAlign(slide.style?.align),
                    highlightPrefixBold: true,
                    lineSpacingPct: 128,
                    spaceAfterPt: 10,
                  }))
                : [{ text: slide.subtitle || slide.title, fontSizePt: 15, colorHex: palette.text }],
            padX: 220_000,
            padY: 190_000,
          })
        )
      }

      if (imgs.length > 0) {
        const imgCount = imgs.length
        const imgGap = 160_000
        const slotW = Math.floor((imgBox.w - imgGap * (imgCount - 1)) / imgCount)
        imgs.forEach(({ img, rId }, iIdx) => {
          const sx = imgBox.x + iIdx * (slotW + imgGap)
          const hasCap = Boolean(img.caption?.trim())
          const picH = hasCap ? imgBox.h - 320_000 : imgBox.h
          if (rId) {
            shapes.push(
              buildPptxPicShape({
                id: takeId(counter),
                name: `SlideImage${iIdx + 1}`,
                rId,
                x: sx,
                y: imgBox.y,
                w: slotW,
                h: picH,
              })
            )
          } else {
            shapes.push(
              buildShape({
                id: takeId(counter),
                name: `SlideImagePlaceholder${iIdx + 1}`,
                x: sx,
                y: imgBox.y,
                w: slotW,
                h: picH,
                geom: 'roundRect',
                fillHex: palette.surfaceAlt,
                lineHex: palette.border,
                paragraphs: [
                  {
                    text: img.caption || '图片素材',
                    fontSizePt: 13,
                    colorHex: palette.muted,
                    align: 'ctr',
                  },
                ],
                anchor: 'ctr',
              })
            )
          }
          if (hasCap && img.caption) {
            shapes.push(
              buildShape({
                id: takeId(counter),
                name: `SlideImageCap${iIdx + 1}`,
                x: sx,
                y: imgBox.y + picH + 40_000,
                w: slotW,
                h: 260_000,
                paragraphs: [
                  {
                    text: img.caption,
                    fontSizePt: 11,
                    colorHex: palette.muted,
                    align: 'ctr',
                  },
                ],
                padX: 20_000,
                padY: 0,
              })
            )
          }
        })
      }
      break
    }

    case 'bullets':
    default: {
      const bullets = (slide.bullets ?? []).slice(0, 7)
      shapes.push(
        buildShape({
          id: takeId(counter),
          name: 'BulletsCard',
          x: 680_000,
          y: contentTop + 40_000,
          w: 10_832_000,
          h: contentH - 100_000,
          geom: 'roundRect',
          fillHex: boxStyle.fillHex,
          lineHex: boxStyle.lineHex,
          paragraphs:
            bullets.length > 0
              ? bullets.map((b) => ({
                  text: b,
                  bulletPrefix: '● ',
                  fontSizePt: bullets.length > 5 ? 15 : 17,
                  colorHex: palette.text,
                  align: mapAlign(slide.style?.align),
                  highlightPrefixBold: true,
                  lineSpacingPct: 132,
                  spaceAfterPt: bullets.length > 5 ? 9 : 13,
                }))
              : [
                  {
                    text: slide.subtitle?.trim() || slide.title,
                    fontSizePt: 18,
                    colorHex: palette.text,
                    align: mapAlign(slide.style?.align),
                  },
                ],
          padX: 280_000,
          padY: 220_000,
        })
      )
      break
    }
  }

  return { xml: shapes.join('\n'), bgHex: palette.bg }
}

const buildSlideXml = (
  shapesXml: string,
  bgHex: string
): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg>
      <p:bgPr>
        <a:solidFill><a:srgbClr val="${bgHex}"/></a:solidFill>
        <a:effectLst/>
      </p:bgPr>
    </p:bg>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm>
      </p:grpSpPr>
      ${shapesXml}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`

const buildNotesSlideXml = (
  notesText: string
): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm>
      </p:grpSpPr>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="2" name="Notes Placeholder"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="body" idx="1"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr/>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          ${notesText
            .split('\n')
            .map((line) => buildParagraphXml({ text: line, fontSizePt: 12 }, '111827'))
            .join('')}
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:notes>`

const buildPptxContentTypes = (slides: SlideItem[], hasPng: boolean, hasJpeg: boolean): string => {
  const slideOverrides = slides
    .map(
      (s, idx) =>
        `<Override PartName="/ppt/slides/slide${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>` +
        (s.notes?.trim()
          ? `\n  <Override PartName="/ppt/notesSlides/notesSlide${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`
          : '')
    )
    .join('\n  ')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>${
    hasPng ? '\n  <Default Extension="png" ContentType="image/png"/>' : ''
  }${hasJpeg ? '\n  <Default Extension="jpeg" ContentType="image/jpeg"/>' : ''}
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  <Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>
  <Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>
  <Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
  ${slideOverrides}
</Types>`
}

const buildPptxRootRels = (): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/package/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`

const buildPresentationXml = (slideCount: number): string => {
  const sldIds = Array.from(
    { length: slideCount },
    (_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 6}"/>`
  ).join('\n    ')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>
  <p:sldIdLst>
    ${sldIds}
  </p:sldIdLst>
  <p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/>
  <p:notesSz cx="6858000" cy="9144000"/>
  <p:defaultTextStyle><a:defPPr><a:defRPr lang="zh-CN"/></a:defPPr></p:defaultTextStyle>
</p:presentation>`
}

const buildPresentationRels = (slideCount: number): string => {
  const slideRels = Array.from(
    { length: slideCount },
    (_, i) =>
      `<Relationship Id="rId${i + 6}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`
  ).join('\n  ')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>
  ${slideRels}
</Relationships>`
}

const buildThemeXml = (
  palette: SlideThemePalette
): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="my-whale-theme">
  <a:themeElements>
    <a:clrScheme name="my-whale">
      <a:dk1><a:srgbClr val="${palette.text}"/></a:dk1>
      <a:lt1><a:srgbClr val="${palette.bg}"/></a:lt1>
      <a:dk2><a:srgbClr val="${palette.coverBg}"/></a:dk2>
      <a:lt2><a:srgbClr val="${palette.surfaceAlt}"/></a:lt2>
      <a:accent1><a:srgbClr val="${palette.primary}"/></a:accent1>
      <a:accent2><a:srgbClr val="${palette.accent}"/></a:accent2>
      <a:accent3><a:srgbClr val="${palette.muted}"/></a:accent3>
      <a:accent4><a:srgbClr val="${palette.border}"/></a:accent4>
      <a:accent5><a:srgbClr val="${palette.primary}"/></a:accent5>
      <a:accent6><a:srgbClr val="${palette.accent}"/></a:accent6>
      <a:hlink><a:srgbClr val="${palette.primary}"/></a:hlink>
      <a:folHlink><a:srgbClr val="${palette.accent}"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="my-whale-fonts">
      <a:majorFont><a:latin typeface="${FONT_NAME}"/><a:ea typeface="${FONT_NAME}"/><a:cs typeface="${FONT_NAME}"/></a:majorFont>
      <a:minorFont><a:latin typeface="${FONT_NAME}"/><a:ea typeface="${FONT_NAME}"/><a:cs typeface="${FONT_NAME}"/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="my-whale-fmt">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="28575"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`

const buildSlideMasterXml = (): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
  <p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles>
</p:sldMaster>`

const buildSlideLayoutXml = (): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld name="Blank">
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`

const buildNotesMasterXml = (): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notesMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
</p:notesMaster>`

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

const buildAppPropsXml = (
  slideCount: number
): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>my-whale Office Studio</Application>
  <Slides>${slideCount}</Slides>
  <PresentationFormat>Widescreen</PresentationFormat>
</Properties>`

/** 将结构化 SlideDeck 编译为 16:9 宽屏 ISO/IEC 29500 `.pptx` 字节流 */
export const buildPptxBytes = (
  deck: SlideDeck,
  resolvedImages: Record<string, ResolvedSlideImage> = {}
): Uint8Array => {
  const palette = SLIDE_THEMES[deck.theme] ?? SLIDE_THEMES.ocean_pro
  const slides: SlideItem[] =
    deck.slides.length > 0
      ? deck.slides
      : [
          {
            id: 'slide-1',
            layout: 'cover',
            title: deck.title || '演示文稿',
            subtitle: deck.subtitle,
          },
        ]
  const safeDeck: SlideDeck = { ...deck, slides }

  let hasPng = false
  let hasJpeg = false
  let mediaSeq = 1
  const mediaKeyToFile = new Map<string, string>()

  const entries: Record<string, string | Uint8Array> = {
    '_rels/.rels': buildPptxRootRels(),
    'docProps/core.xml': buildCorePropsXml(
      safeDeck.title || '演示文稿',
      safeDeck.author || 'my-whale'
    ),
    'docProps/app.xml': buildAppPropsXml(slides.length),
    'ppt/presentation.xml': buildPresentationXml(slides.length),
    'ppt/_rels/presentation.xml.rels': buildPresentationRels(slides.length),
    'ppt/presProps.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presProps xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>',
    'ppt/viewProps.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:viewProps xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>',
    'ppt/tableStyles.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>',
    'ppt/theme/theme1.xml': buildThemeXml(palette),
    'ppt/slideMasters/slideMaster1.xml': buildSlideMasterXml(),
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`,
    'ppt/slideLayouts/slideLayout1.xml': buildSlideLayoutXml(),
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`,
    'ppt/notesMasters/notesMaster1.xml': buildNotesMasterXml(),
    'ppt/notesMasters/_rels/notesMaster1.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`,
  }

  slides.forEach((slide, idx) => {
    const num = idx + 1
    const slidePalette = resolveSlidePalette(safeDeck.theme, slide.style)
    const slideRels: string[] = [
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`,
    ]
    let nextImageRelNum = 3
    const slideImageRels: Array<{ img: SlideImageItem; rId?: string }> = []
    for (const img of slide.images ?? []) {
      const key = getSlideImageCacheKey(img)
      const resolved = key && Object.hasOwn(resolvedImages, key) ? resolvedImages[key] : undefined
      if (resolved && key) {
        let filename = mediaKeyToFile.get(key)
        if (!filename) {
          filename = `image${mediaSeq}.${resolved.ext}`
          mediaSeq += 1
          mediaKeyToFile.set(key, filename)
          entries[`ppt/media/${filename}`] = resolved.bytes
          if (resolved.ext === 'png') {
            hasPng = true
          } else {
            hasJpeg = true
          }
        }
        const rId = `rId${nextImageRelNum}`
        nextImageRelNum += 1
        slideRels.push(
          `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${filename}"/>`
        )
        slideImageRels.push({ img, rId })
      } else {
        slideImageRels.push({ img })
      }
    }

    const { xml, bgHex } = renderSlideShapes(slide, safeDeck, idx, slidePalette, slideImageRels)
    entries[`ppt/slides/slide${num}.xml`] = buildSlideXml(xml, bgHex)
    const notes = slide.notes?.trim()
    if (notes) {
      slideRels.push(
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${num}.xml"/>`
      )
      entries[`ppt/notesSlides/notesSlide${num}.xml`] = buildNotesSlideXml(notes)
      entries[`ppt/notesSlides/_rels/notesSlide${num}.xml.rels`] =
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${num}.xml"/>
</Relationships>`
    }
    entries[`ppt/slides/_rels/slide${num}.xml.rels`] =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${slideRels.join('\n  ')}
</Relationships>`
  })

  entries['[Content_Types].xml'] = buildPptxContentTypes(slides, hasPng, hasJpeg)

  return packZipEntries(entries)
}

export const buildPptxBlob = (
  deck: SlideDeck,
  resolvedImages?: Record<string, ResolvedSlideImage>
): Blob => {
  const bytes = buildPptxBytes(deck, resolvedImages)
  return new Blob([Uint8Array.from(bytes)], { type: PPTX_MIME })
}

/** 异步解析会话图片附件并生成完整含图 `.pptx` Blob */
export const buildPptxBlobAsync = async (deck: SlideDeck): Promise<Blob> => {
  const resolvedImages = await resolveDeckImageAssets(deck)
  return buildPptxBlob(deck, resolvedImages)
}

const phrasingToText = (nodes: PhrasingContent[]): string =>
  nodes
    .map((n) => {
      if (n.type === 'text' || n.type === 'inlineCode') {
        return n.value
      }
      if ('children' in n && Array.isArray(n.children)) {
        return phrasingToText(n.children as PhrasingContent[])
      }
      return ''
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()

const nextSlideId = (idx: number): string =>
  `slide-${idx}-${Math.random().toString(36).slice(2, 6)}`

/** 从 Markdown 内容智能切分为多版式幻灯片组 */
export const markdownToSlideDeck = (
  markdown: string,
  options: { title?: string; theme?: SlideThemeId; author?: string } = {}
): SlideDeck => {
  const theme: SlideThemeId = options.theme ?? 'ocean_pro'
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  })

  type Section = {
    heading: string
    level: number
    bullets: string[]
    tables: SlideTable[]
    quotes: string[]
  }

  let deckTitle = (options.title ?? '').trim()
  let deckSubtitle = ''
  const sections: Section[] = []
  let current: Section | null = null

  const ensureSection = (fallbackHeading: string): Section => {
    if (!current) {
      current = {
        heading: fallbackHeading,
        level: 2,
        bullets: [],
        tables: [],
        quotes: [],
      }
      sections.push(current)
    }
    return current
  }

  const pushNode = (node: RootContent) => {
    if (node.type === 'heading') {
      const txt = phrasingToText(node.children)
      if (!txt) {
        return
      }
      if (node.depth === 1 && !deckTitle && sections.length === 0) {
        deckTitle = txt
        return
      }
      current = {
        heading: txt,
        level: node.depth,
        bullets: [],
        tables: [],
        quotes: [],
      }
      sections.push(current)
      return
    }
    if (node.type === 'paragraph') {
      const txt = phrasingToText(node.children)
      if (!txt) {
        return
      }
      if (!current && deckTitle && !deckSubtitle) {
        deckSubtitle = txt.slice(0, 90)
        return
      }
      const sec = ensureSection(deckTitle || '核心内容')
      sec.bullets.push(txt)
      return
    }
    if (node.type === 'list') {
      const sec = ensureSection(deckTitle || '核心要点')
      for (const item of node.children) {
        const line = item.children
          .map((c) => (c.type === 'paragraph' ? phrasingToText(c.children) : ''))
          .filter(Boolean)
          .join(' ')
          .trim()
        if (line) {
          sec.bullets.push(line)
        }
      }
      return
    }
    if (node.type === 'blockquote') {
      const txt = node.children
        .map((c) => (c.type === 'paragraph' ? phrasingToText(c.children) : ''))
        .filter(Boolean)
        .join(' ')
        .trim()
      if (txt) {
        ensureSection('核心观点').quotes.push(txt)
      }
      return
    }
    if (node.type === 'table' && node.children.length >= 2) {
      const headers = node.children[0].children.map((c) => phrasingToText(c.children) || '-')
      const rows = node.children
        .slice(1)
        .map((r) => r.children.map((c) => phrasingToText(c.children) || '-'))
      ensureSection('数据对比').tables.push({ headers, rows })
      return
    }
    if (node.type === 'code' && node.value.trim()) {
      const snippet = node.value.trim().split('\n').slice(0, 4).join(' / ')
      ensureSection('实现细节').bullets.push(snippet.slice(0, 140))
    }
  }

  for (const child of tree.children) {
    pushNode(child)
  }

  if (!deckTitle) {
    deckTitle = sections[0]?.heading || '演示文稿'
  }
  if (!deckSubtitle && sections.length > 0) {
    deckSubtitle = sections
      .slice(0, 3)
      .map((s) => s.heading)
      .join(' · ')
  }

  const slides: SlideItem[] = [
    {
      id: nextSlideId(1),
      layout: 'cover',
      title: deckTitle,
      subtitle: deckSubtitle || '结构化智能演示报告',
      sectionLabel: 'PRESENTATION',
    },
  ]

  if (sections.length >= 4) {
    slides.push({
      id: nextSlideId(slides.length + 1),
      layout: 'agenda',
      title: '目录导览',
      sectionLabel: 'AGENDA',
      bullets: sections.slice(0, 6).map((s) => s.heading),
    })
  }

  sections.forEach((sec) => {
    for (const table of sec.tables) {
      slides.push({
        id: nextSlideId(slides.length + 1),
        layout: 'table',
        title: sec.heading,
        sectionLabel: 'DATA',
        table,
      })
    }
    for (const q of sec.quotes) {
      if (q.length <= 160 && sec.bullets.length === 0) {
        slides.push({
          id: nextSlideId(slides.length + 1),
          layout: 'quote',
          title: sec.heading,
          sectionLabel: 'INSIGHT',
          quote: { text: q },
        })
      } else {
        sec.bullets.push(q)
      }
    }

    if (sec.bullets.length === 0 && sec.tables.length === 0) {
      slides.push({
        id: nextSlideId(slides.length + 1),
        layout: 'bullets',
        title: sec.heading,
        bullets: [sec.heading],
      })
      return
    }

    // 根据条目数量智能选择 cards / two_column / bullets 并自动分页
    const items = sec.bullets
    if (items.length === 4 && items.every((it) => it.length <= 72)) {
      slides.push({
        id: nextSlideId(slides.length + 1),
        layout: 'cards',
        title: sec.heading,
        cards: items.map((it, i) => {
          const split = splitPrefixHighlight(it)
          return split
            ? { title: split.prefix.replace(/[：:]$/, ''), body: split.rest }
            : { title: `要点 0${i + 1}`, body: it }
        }),
      })
      return
    }

    if (items.length >= 6 && items.length <= 8) {
      const mid = Math.ceil(items.length / 2)
      slides.push({
        id: nextSlideId(slides.length + 1),
        layout: 'two_column',
        title: sec.heading,
        columns: [
          { heading: '核心维度', items: items.slice(0, mid) },
          { heading: '关键细节', items: items.slice(mid) },
        ],
      })
      return
    }

    const chunkSize = 6
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize)
      const partSuffix = items.length > chunkSize ? ` (${Math.floor(i / chunkSize) + 1})` : ''
      slides.push({
        id: nextSlideId(slides.length + 1),
        layout: 'bullets',
        title: `${sec.heading}${partSuffix}`,
        bullets: chunk,
      })
    }
  })

  if (slides.length > 1) {
    slides.push({
      id: nextSlideId(slides.length + 1),
      layout: 'closing',
      title: '感谢观看',
      subtitle: `${deckTitle} · Q & A`,
    })
  }

  return {
    title: deckTitle,
    subtitle: deckSubtitle,
    author: options.author ?? 'my-whale',
    theme,
    slides,
  }
}

const VALID_LAYOUTS = new Set<SlideLayout>([
  'cover',
  'agenda',
  'bullets',
  'two_column',
  'cards',
  'metrics',
  'table',
  'timeline',
  'quote',
  'chart',
  'image_text',
  'custom',
  'closing',
])

const VALID_CHART_TYPES = new Set<SlideChartType>(['bar', 'hbar', 'line', 'pie'])

const normalizeChartSpec = (raw: unknown): SlideChartSpec | undefined => {
  if (typeof raw !== 'object' || raw === null) {
    return undefined
  }
  const co = raw as Record<string, unknown>
  const rawType = asString(co.chartType, 'bar') as SlideChartType
  const chartType: SlideChartType = VALID_CHART_TYPES.has(rawType) ? rawType : 'bar'
  const categories = asStringArray(co.categories)
  const series: SlideChartSeries[] = Array.isArray(co.series)
    ? co.series
        .map((entry, idx): SlideChartSeries | null => {
          if (typeof entry !== 'object' || entry === null) {
            return null
          }
          const se = entry as Record<string, unknown>
          const values = Array.isArray(se.values)
            ? se.values.map((v) => {
                const n = Number(v)
                return Number.isFinite(n) ? n : 0
              })
            : []
          if (values.length === 0) {
            return null
          }
          const color = normalizeHexColor(se.color)
          return {
            name: asString(se.name, `系列 ${idx + 1}`),
            values,
            ...(color ? { color } : {}),
          }
        })
        .filter((item): item is SlideChartSeries => item !== null)
    : []
  if (categories.length === 0 || series.length === 0) {
    return undefined
  }
  const unit = asString(co.unit)
  return {
    chartType,
    categories,
    series,
    ...(unit ? { unit } : {}),
    ...(typeof co.showValues === 'boolean' ? { showValues: co.showValues } : {}),
  }
}

const normalizeSlideImages = (raw: unknown): SlideImageItem[] | undefined => {
  if (!Array.isArray(raw)) {
    return undefined
  }
  const images = raw
    .map((entry): SlideImageItem | null => {
      if (typeof entry !== 'object' || entry === null) {
        return null
      }
      const io = entry as Record<string, unknown>
      const fileId = asString(io.fileId) || undefined
      const dataUrl =
        typeof io.dataUrl === 'string' && io.dataUrl.startsWith('data:image/')
          ? io.dataUrl
          : undefined
      if (!fileId && !dataUrl) {
        return null
      }
      const caption = asString(io.caption) || undefined
      const fit = io.fit === 'contain' ? 'contain' : 'cover'
      return {
        ...(fileId ? { fileId } : {}),
        ...(dataUrl ? { dataUrl } : {}),
        ...(caption ? { caption } : {}),
        fit,
      }
    })
    .filter((item): item is SlideImageItem => item !== null)
  return images.length > 0 ? images : undefined
}

const VALID_CARD_STYLES = new Set<SlideCardStyle>(['solid', 'outlined', 'soft', 'minimal'])
const VALID_BLOCK_KINDS = new Set<SlideCustomBlockKind>(['card', 'stat', 'callout', 'text', 'list'])

const asString = (val: unknown, fallback = ''): string =>
  typeof val === 'string' ? val.trim() : fallback

const asStringArray = (val: unknown): string[] =>
  Array.isArray(val) ? val.map((v) => asString(v)).filter(Boolean) : []

const clampPct = (val: unknown, def: number, min = 0, max = 100): number => {
  const num = typeof val === 'number' && Number.isFinite(val) ? val : Number(val)
  if (!Number.isFinite(num)) {
    return def
  }
  return Math.max(min, Math.min(max, Math.round(num)))
}

const normalizeSlideStyle = (raw: unknown): SlideStyleOverride | undefined => {
  if (typeof raw !== 'object' || raw === null) {
    return undefined
  }
  const st = raw as Record<string, unknown>
  const out: SlideStyleOverride = {}
  const bg = normalizeHexColor(st.bgColor)
  const surface = normalizeHexColor(st.surfaceColor)
  const primary = normalizeHexColor(st.primaryColor)
  const accent = normalizeHexColor(st.accentColor)
  const text = normalizeHexColor(st.textColor)
  const muted = normalizeHexColor(st.mutedColor)
  const border = normalizeHexColor(st.borderColor)
  if (bg) {
    out.bgColor = bg
  }
  if (surface) {
    out.surfaceColor = surface
  }
  if (primary) {
    out.primaryColor = primary
  }
  if (accent) {
    out.accentColor = accent
  }
  if (text) {
    out.textColor = text
  }
  if (muted) {
    out.mutedColor = muted
  }
  if (border) {
    out.borderColor = border
  }
  if (st.align === 'left' || st.align === 'center' || st.align === 'right') {
    out.align = st.align
  }
  if (st.titleScale === 'sm' || st.titleScale === 'md' || st.titleScale === 'lg') {
    out.titleScale = st.titleScale
  }
  if (typeof st.cardStyle === 'string' && VALID_CARD_STYLES.has(st.cardStyle as SlideCardStyle)) {
    out.cardStyle = st.cardStyle as SlideCardStyle
  }
  if (st.columnsCount === 1 || st.columnsCount === 2 || st.columnsCount === 3) {
    out.columnsCount = st.columnsCount
  }
  if (typeof st.showHeaderBar === 'boolean') {
    out.showHeaderBar = st.showHeaderBar
  }
  if (typeof st.showFooter === 'boolean') {
    out.showFooter = st.showFooter
  }
  return Object.keys(out).length > 0 ? out : undefined
}

const normalizeCustomBlocks = (raw: unknown): SlideCustomBlock[] | undefined => {
  if (!Array.isArray(raw)) {
    return undefined
  }
  const blocks: SlideCustomBlock[] = []
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) {
      continue
    }
    const b = entry as Record<string, unknown>
    const rawKind = asString(b.kind, 'card') as SlideCustomBlockKind
    const kind: SlideCustomBlockKind = VALID_BLOCK_KINDS.has(rawKind) ? rawKind : 'card'
    const x = clampPct(b.x, 0, 0, 92)
    const y = clampPct(b.y, 0, 0, 90)
    const w = clampPct(b.w, 48, 8, 100 - x)
    const h = clampPct(b.h, 40, 10, 100 - y)
    const block: SlideCustomBlock = { kind, x, y, w, h }
    const title = asString(b.title)
    const value = asString(b.value)
    const body = asString(b.body)
    const items = asStringArray(b.items)
    if (title) {
      block.title = title
    }
    if (value) {
      block.value = value
    }
    if (body) {
      block.body = body
    }
    if (items.length > 0) {
      block.items = items
    }
    const bg = normalizeHexColor(b.bgColor)
    const textCol = normalizeHexColor(b.textColor)
    const accentCol = normalizeHexColor(b.accentColor)
    if (bg) {
      block.bgColor = bg
    }
    if (textCol) {
      block.textColor = textCol
    }
    if (accentCol) {
      block.accentColor = accentCol
    }
    if (b.align === 'left' || b.align === 'center' || b.align === 'right') {
      block.align = b.align
    }
    blocks.push(block)
  }
  return blocks.length > 0 ? blocks : undefined
}

/** 清洗并规范化单页 SlideItem JSON，供整份生成和单页 AI 改版共用 */
export const normalizeSlideItem = (
  entry: unknown,
  idx: number,
  fallbackId?: string
): SlideItem | null => {
  if (typeof entry !== 'object' || entry === null) {
    return null
  }
  const s = entry as Record<string, unknown>
  const rawLayout = asString(s.layout, 'bullets') as SlideLayout
  const layout: SlideLayout = VALID_LAYOUTS.has(rawLayout) ? rawLayout : 'bullets'
  const item: SlideItem = {
    id: fallbackId || nextSlideId(idx + 1),
    layout,
    title: asString(s.title, `第 ${idx + 1} 页`),
    subtitle: asString(s.subtitle) || undefined,
    sectionLabel: asString(s.sectionLabel) || undefined,
    notes: asString(s.notes) || undefined,
  }
  const bullets = asStringArray(s.bullets)
  if (bullets.length > 0) {
    item.bullets = bullets
  }

  if (Array.isArray(s.columns) && s.columns.length >= 2) {
    const parseCol = (c: unknown, defHeading: string) => {
      const co = typeof c === 'object' && c !== null ? (c as Record<string, unknown>) : {}
      return {
        heading: asString(co.heading, defHeading),
        items: asStringArray(co.items),
      }
    }
    item.columns = [parseCol(s.columns[0], '左侧要点'), parseCol(s.columns[1], '右侧要点')]
  }

  if (Array.isArray(s.cards)) {
    const cards = s.cards
      .map((c) => {
        const co = typeof c === 'object' && c !== null ? (c as Record<string, unknown>) : {}
        return { title: asString(co.title), body: asString(co.body) }
      })
      .filter((c) => c.title || c.body)
    if (cards.length > 0) {
      item.cards = cards
    }
  }

  if (Array.isArray(s.metrics)) {
    const metrics = s.metrics
      .map((m) => {
        const mo = typeof m === 'object' && m !== null ? (m as Record<string, unknown>) : {}
        return {
          value: asString(mo.value),
          label: asString(mo.label),
          detail: asString(mo.detail) || undefined,
        }
      })
      .filter((m) => m.value && m.label)
    if (metrics.length > 0) {
      item.metrics = metrics
    }
  }

  if (typeof s.table === 'object' && s.table !== null) {
    const to = s.table as Record<string, unknown>
    const headers = asStringArray(to.headers)
    const rows = Array.isArray(to.rows) ? to.rows.map((r) => asStringArray(r)) : []
    if (headers.length > 0) {
      item.table = { headers, rows }
    }
  }

  if (Array.isArray(s.timeline)) {
    const timeline = s.timeline
      .map((st, stIdx) => {
        const so = typeof st === 'object' && st !== null ? (st as Record<string, unknown>) : {}
        return {
          step: asString(so.step, `阶段 ${stIdx + 1}`),
          title: asString(so.title),
          detail: asString(so.detail),
        }
      })
      .filter((st) => st.title || st.detail)
    if (timeline.length > 0) {
      item.timeline = timeline
    }
  }

  if (typeof s.quote === 'object' && s.quote !== null) {
    const qo = s.quote as Record<string, unknown>
    const text = asString(qo.text)
    if (text) {
      item.quote = { text, author: asString(qo.author) || undefined }
    }
  }

  const chart = normalizeChartSpec(s.chart)
  if (chart) {
    item.chart = chart
  }

  const images = normalizeSlideImages(s.images)
  if (images) {
    item.images = images
  }
  if (s.imagePosition === 'left' || s.imagePosition === 'top' || s.imagePosition === 'right') {
    item.imagePosition = s.imagePosition
  }

  const blocks = normalizeCustomBlocks(s.blocks)
  if (blocks) {
    item.blocks = blocks
  }

  const style = normalizeSlideStyle(s.style)
  if (style) {
    item.style = style
  }

  return item
}

/** 清洗并规范化 LLM 输出的幻灯片 JSON，保证每一页都可安全渲染和导出 */
export const normalizeSlideDeck = (
  raw: unknown,
  fallbackTitle: string,
  defaultTheme: SlideThemeId = 'ocean_pro'
): SlideDeck => {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const title = asString(obj.title, fallbackTitle) || fallbackTitle
  const subtitle = asString(obj.subtitle)
  const rawTheme = asString(obj.theme) as SlideThemeId
  const theme: SlideThemeId = rawTheme in SLIDE_THEMES ? rawTheme : defaultTheme

  const rawSlides = Array.isArray(obj.slides) ? obj.slides : []
  const slides: SlideItem[] = rawSlides
    .map((entry, idx) => normalizeSlideItem(entry, idx))
    .filter((s): s is SlideItem => s !== null)

  if (slides.length === 0) {
    return auditAndFixSlideDeck(markdownToSlideDeck(`# ${title}\n\n${subtitle}`, { title, theme }))
      .deck
  }

  return auditAndFixSlideDeck({
    title,
    subtitle: subtitle || undefined,
    author: 'my-whale',
    theme,
    slides,
  }).deck
}

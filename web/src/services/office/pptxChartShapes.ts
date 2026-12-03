import type { SlideChartSeries, SlideChartSpec, SlideThemePalette } from './types.js'
import { escapeXml } from './xml.js'

const SERIES_FALLBACK_COLORS = ['0EA5E9', '10B981', 'F59E0B', '8B5CF6', 'EF4444']

const pickSeriesColor = (
  seriesIdx: number,
  series: SlideChartSeries,
  palette: SlideThemePalette
): string => {
  const custom = series.color?.trim().replace(/^#/, '').toUpperCase()
  if (custom && /^[0-9A-F]{6}$/.test(custom)) {
    return custom
  }
  if (seriesIdx === 0) {
    return palette.primary
  }
  if (seriesIdx === 1) {
    return palette.accent
  }
  return SERIES_FALLBACK_COLORS[(seriesIdx - 2) % SERIES_FALLBACK_COLORS.length]
}

const formatChartNum = (num: number): string => {
  if (!Number.isFinite(num)) {
    return '0'
  }
  if (Math.abs(num) >= 1000) {
    return Math.round(num).toLocaleString('en-US')
  }
  return Number.isInteger(num) ? String(num) : num.toFixed(1)
}

type RectBoxFn = (args: {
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
  fontSizePt?: number
  colorHex?: string
  bold?: boolean
  align?: 'l' | 'ctr' | 'r'
  text?: string
  anchor?: 't' | 'ctr' | 'b'
  padX?: number
  padY?: number
}) => string

const buildBoxXml: RectBoxFn = ({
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
  fontSizePt = 10,
  colorHex = '0F172A',
  bold = false,
  align = 'l',
  text,
  anchor = 'ctr',
  padX = 40_000,
  padY = 20_000,
}) => {
  const fillXml = fillHex
    ? `<a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>`
    : '<a:noFill/>'
  const lineXml = lineHex
    ? `<a:ln w="${Math.round(linePt * 12700)}"><a:solidFill><a:srgbClr val="${lineHex}"/></a:solidFill></a:ln>`
    : '<a:ln><a:noFill/></a:ln>'
  const paraXml = text
    ? `<a:p><a:pPr algn="${align}"/><a:r><a:rPr lang="zh-CN" altLang="en-US" sz="${Math.round(fontSizePt * 100)}" b="${bold ? '1' : '0'}"><a:solidFill><a:srgbClr val="${colorHex}"/></a:solidFill><a:latin typeface="Microsoft YaHei"/><a:ea typeface="Microsoft YaHei"/></a:rPr><a:t>${escapeXml(text)}</a:t></a:r></a:p>`
    : '<a:p><a:endParaRPr lang="zh-CN"/></a:p>'
  return `<p:sp>
  <p:nvSpPr>
    <p:cNvPr id="${id}" name="${escapeXml(name)}"/>
    <p:cNvSpPr/>
    <p:nvPr/>
  </p:nvSpPr>
  <p:spPr>
    <a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></a:xfrm>
    <a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>
    ${fillXml}
    ${lineXml}
  </p:spPr>
  <p:txBody>
    <a:bodyPr wrap="square" lIns="${padX}" tIns="${padY}" rIns="${padX}" bIns="${padY}" anchor="${anchor}"/>
    <a:lstStyle/>
    ${paraXml}
  </p:txBody>
</p:sp>`
}

const buildConnectorLineXml = ({
  id,
  name,
  x1,
  y1,
  x2,
  y2,
  colorHex,
  widthPt = 2.25,
}: {
  id: number
  name: string
  x1: number
  y1: number
  x2: number
  y2: number
  colorHex: string
  widthPt?: number
}): string => {
  const minX = Math.min(x1, x2)
  const minY = Math.min(y1, y2)
  const dx = Math.max(1, Math.abs(x2 - x1))
  const dy = Math.max(1, Math.abs(y2 - y1))
  const flipV = (x2 >= x1 && y2 < y1) || (x2 < x1 && y2 >= y1)
  return `<p:cxnSp>
  <p:nvCxnSpPr>
    <p:cNvPr id="${id}" name="${escapeXml(name)}"/>
    <p:cNvCxnSpPr/>
    <p:nvPr/>
  </p:nvCxnSpPr>
  <p:spPr>
    <a:xfrm${flipV ? ' flipV="1"' : ''}><a:off x="${Math.round(minX)}" y="${Math.round(minY)}"/><a:ext cx="${Math.round(dx)}" cy="${Math.round(dy)}"/></a:xfrm>
    <a:prstGeom prst="line"><a:avLst/></a:prstGeom>
    <a:ln w="${Math.round(widthPt * 12700)}"><a:solidFill><a:srgbClr val="${colorHex}"/></a:solidFill></a:ln>
  </p:spPr>
</p:cxnSp>`
}

const buildPieWedgeXml = ({
  id,
  name,
  x,
  y,
  size,
  startDeg,
  endDeg,
  fillHex,
  borderHex,
}: {
  id: number
  name: string
  x: number
  y: number
  size: number
  startDeg: number
  endDeg: number
  fillHex: string
  borderHex: string
}): string => {
  const a1 = Math.round(startDeg * 60_000)
  const a2 = Math.round(endDeg * 60_000)
  return `<p:sp>
  <p:nvSpPr>
    <p:cNvPr id="${id}" name="${escapeXml(name)}"/>
    <p:cNvSpPr/>
    <p:nvPr/>
  </p:nvSpPr>
  <p:spPr>
    <a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(size)}" cy="${Math.round(size)}"/></a:xfrm>
    <a:prstGeom prst="pie"><a:avLst><a:gd name="adj1" fmla="val ${a1}"/><a:gd name="adj2" fmla="val ${a2}"/></a:avLst></a:prstGeom>
    <a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>
    <a:ln w="19050"><a:solidFill><a:srgbClr val="${borderHex}"/></a:solidFill></a:ln>
  </p:spPr>
</p:sp>`
}

/** 将 Chart 配置编译为高清矢量 DrawingML 形状集合 */
export const buildPptxChartShapes = ({
  chart,
  x,
  y,
  w,
  h,
  palette,
  cardFillHex,
  cardLineHex,
  takeId,
}: {
  chart: SlideChartSpec
  x: number
  y: number
  w: number
  h: number
  palette: SlideThemePalette
  cardFillHex?: string
  cardLineHex?: string
  takeId: () => number
}): string[] => {
  const shapes: string[] = []
  shapes.push(
    buildBoxXml({
      id: takeId(),
      name: 'ChartContainer',
      x,
      y,
      w,
      h,
      geom: 'roundRect',
      fillHex: cardFillHex ?? palette.surface,
      lineHex: cardLineHex ?? palette.border,
      padX: 0,
      padY: 0,
    })
  )

  const categories = chart.categories.slice(0, 10)
  const seriesList = chart.series.slice(0, 4)
  if (categories.length === 0 || seriesList.length === 0) {
    return shapes
  }

  // 图例条（顶部右侧）
  const showLegend = seriesList.length > 1 || chart.chartType === 'pie'
  const legendH = showLegend && chart.chartType !== 'pie' ? 320_000 : 0
  if (showLegend && chart.chartType !== 'pie') {
    const stepW = Math.min(2_200_000, Math.floor((w - 500_000) / seriesList.length))
    seriesList.forEach((sr, sIdx) => {
      const lx = x + 260_000 + sIdx * stepW
      const ly = y + 140_000
      const col = pickSeriesColor(sIdx, sr, palette)
      shapes.push(
        buildBoxXml({
          id: takeId(),
          name: `LegendDot${sIdx + 1}`,
          x: lx,
          y: ly + 55_000,
          w: 110_000,
          h: 110_000,
          geom: 'roundRect',
          fillHex: col,
          padX: 0,
          padY: 0,
        })
      )
      shapes.push(
        buildBoxXml({
          id: takeId(),
          name: `LegendText${sIdx + 1}`,
          x: lx + 140_000,
          y: ly,
          w: stepW - 180_000,
          h: 220_000,
          text: sr.name,
          fontSizePt: 10.5,
          colorHex: palette.muted,
          bold: true,
          padX: 0,
          padY: 0,
        })
      )
    })
  }

  if (chart.chartType === 'pie') {
    const firstSeries = seriesList[0]
    const values = categories.map((_, idx) => Math.max(0, firstSeries.values[idx] ?? 0))
    const total = values.reduce((acc, v) => acc + v, 0) || 1
    const pieSize = Math.min(w * 0.44, h - 520_000)
    const pieX = x + 360_000
    const pieY = y + Math.floor((h - pieSize) / 2)
    let cursorDeg = -90
    values.forEach((val, idx) => {
      const sweep = (val / total) * 360
      if (sweep <= 0.5) {
        return
      }
      const sliceColor =
        idx === 0
          ? palette.primary
          : idx === 1
            ? palette.accent
            : SERIES_FALLBACK_COLORS[(idx - 2) % SERIES_FALLBACK_COLORS.length]
      shapes.push(
        buildPieWedgeXml({
          id: takeId(),
          name: `PieSlice${idx + 1}`,
          x: pieX,
          y: pieY,
          size: pieSize,
          startDeg: cursorDeg,
          endDeg: cursorDeg + sweep,
          fillHex: sliceColor,
          borderHex: cardFillHex ?? palette.surface,
        })
      )
      cursorDeg += sweep
    })
    // 环形中心留白圆形成精致 Donut
    const holeSize = Math.round(pieSize * 0.48)
    shapes.push(
      buildBoxXml({
        id: takeId(),
        name: 'PieHole',
        x: pieX + Math.round((pieSize - holeSize) / 2),
        y: pieY + Math.round((pieSize - holeSize) / 2),
        w: holeSize,
        h: holeSize,
        geom: 'ellipse',
        fillHex: cardFillHex ?? palette.surface,
        text: chart.unit || firstSeries.name,
        fontSizePt: 11,
        bold: true,
        colorHex: palette.text,
        align: 'ctr',
        padX: 20_000,
        padY: 20_000,
      })
    )

    // 右侧图例明细
    const legX = pieX + pieSize + 360_000
    const legW = x + w - legX - 240_000
    const rowH = Math.min(420_000, Math.floor((h - 360_000) / Math.max(1, categories.length)))
    categories.forEach((cat, idx) => {
      const val = values[idx] ?? 0
      const pct = Math.round((val / total) * 1000) / 10
      const sliceColor =
        idx === 0
          ? palette.primary
          : idx === 1
            ? palette.accent
            : SERIES_FALLBACK_COLORS[(idx - 2) % SERIES_FALLBACK_COLORS.length]
      const ry = y + 220_000 + idx * rowH
      shapes.push(
        buildBoxXml({
          id: takeId(),
          name: `PieLegendDot${idx + 1}`,
          x: legX,
          y: ry + Math.round((rowH - 130_000) / 2),
          w: 130_000,
          h: 130_000,
          geom: 'roundRect',
          fillHex: sliceColor,
          padX: 0,
          padY: 0,
        })
      )
      shapes.push(
        buildBoxXml({
          id: takeId(),
          name: `PieLegendText${idx + 1}`,
          x: legX + 190_000,
          y: ry,
          w: Math.max(400_000, legW - 190_000),
          h: rowH,
          text: `${cat}  ${pct}% (${formatChartNum(val)}${chart.unit ? chart.unit : ''})`,
          fontSizePt: 11.5,
          colorHex: palette.text,
          padX: 0,
          padY: 0,
        })
      )
    })
    return shapes
  }

  const allVals = seriesList.flatMap((s) => categories.map((_, i) => Math.max(0, s.values[i] ?? 0)))
  const maxVal = Math.max(1, ...allVals) * 1.12
  const unitSuffix = chart.unit ?? ''

  if (chart.chartType === 'hbar') {
    const labelW = Math.min(1_900_000, Math.round(w * 0.25))
    const plotX = x + 220_000 + labelW
    const plotW = Math.max(1_200_000, w - labelW - 760_000)
    const plotTop = y + 200_000 + legendH
    const plotH = h - 380_000 - legendH
    const rowH = Math.floor(plotH / categories.length)
    const barGap = 28_000
    const singleBarH = Math.max(
      110_000,
      Math.min(340_000, Math.floor((rowH - 80_000) / seriesList.length) - barGap)
    )

    categories.forEach((cat, cIdx) => {
      const cy = plotTop + cIdx * rowH
      shapes.push(
        buildBoxXml({
          id: takeId(),
          name: `HBarCat${cIdx + 1}`,
          x: x + 180_000,
          y: cy,
          w: labelW,
          h: rowH,
          text: cat,
          fontSizePt: 11,
          bold: true,
          colorHex: palette.text,
          align: 'r',
          padX: 40_000,
          padY: 0,
        })
      )
      seriesList.forEach((sr, sIdx) => {
        const val = Math.max(0, sr.values[cIdx] ?? 0)
        const bw = Math.max(40_000, Math.round((val / maxVal) * plotW))
        const by = cy + 40_000 + sIdx * (singleBarH + barGap)
        const col = pickSeriesColor(sIdx, sr, palette)
        shapes.push(
          buildBoxXml({
            id: takeId(),
            name: `HBar_${cIdx}_${sIdx}`,
            x: plotX,
            y: by,
            w: bw,
            h: singleBarH,
            geom: 'roundRect',
            fillHex: col,
            padX: 0,
            padY: 0,
          })
        )
        if (chart.showValues !== false) {
          shapes.push(
            buildBoxXml({
              id: takeId(),
              name: `HBarVal_${cIdx}_${sIdx}`,
              x: plotX + bw + 50_000,
              y: by - 20_000,
              w: 760_000,
              h: singleBarH + 40_000,
              text: `${formatChartNum(val)}${unitSuffix}`,
              fontSizePt: 10,
              bold: true,
              colorHex: palette.muted,
              padX: 0,
              padY: 0,
            })
          )
        }
      })
    })
    return shapes
  }

  // 垂直柱状图 (bar) 与折线图 (line) 共用坐标系
  const axisX = x + 560_000
  const axisW = w - 820_000
  const axisTop = y + 260_000 + legendH
  const axisH = h - 760_000 - legendH
  const axisBottom = axisTop + axisH

  // 三条辅助参考线
  for (let t = 0; t <= 2; t += 1) {
    const gy = axisBottom - Math.round((axisH * t) / 2)
    shapes.push(
      buildBoxXml({
        id: takeId(),
        name: `GridLine${t}`,
        x: axisX,
        y: gy,
        w: axisW,
        h: 12_000,
        fillHex: palette.border,
        padX: 0,
        padY: 0,
      })
    )
    const tickVal = Math.round((maxVal * t) / 2)
    shapes.push(
      buildBoxXml({
        id: takeId(),
        name: `YTick${t}`,
        x: x + 100_000,
        y: gy - 110_000,
        w: 430_000,
        h: 220_000,
        text: formatChartNum(tickVal),
        fontSizePt: 9.5,
        colorHex: palette.muted,
        align: 'r',
        padX: 0,
        padY: 0,
      })
    )
  }

  const slotW = Math.floor(axisW / categories.length)
  categories.forEach((cat, cIdx) => {
    shapes.push(
      buildBoxXml({
        id: takeId(),
        name: `XCat${cIdx + 1}`,
        x: axisX + cIdx * slotW,
        y: axisBottom + 70_000,
        w: slotW,
        h: 340_000,
        text: cat,
        fontSizePt: 10.5,
        bold: true,
        colorHex: palette.text,
        align: 'ctr',
        anchor: 't',
        padX: 15_000,
        padY: 0,
      })
    )
  })

  if (chart.chartType === 'line') {
    seriesList.forEach((sr, sIdx) => {
      const col = pickSeriesColor(sIdx, sr, palette)
      const pts = categories.map((_, cIdx) => {
        const val = Math.max(0, sr.values[cIdx] ?? 0)
        return {
          px: axisX + cIdx * slotW + Math.round(slotW / 2),
          py: axisBottom - Math.round((val / maxVal) * axisH),
          val,
        }
      })
      for (let i = 0; i < pts.length - 1; i += 1) {
        shapes.push(
          buildConnectorLineXml({
            id: takeId(),
            name: `LineSeg_${sIdx}_${i}`,
            x1: pts[i].px,
            y1: pts[i].py,
            x2: pts[i + 1].px,
            y2: pts[i + 1].py,
            colorHex: col,
            widthPt: 2.5,
          })
        )
      }
      pts.forEach((pt, pIdx) => {
        const dotSize = 140_000
        shapes.push(
          buildBoxXml({
            id: takeId(),
            name: `LineDot_${sIdx}_${pIdx}`,
            x: pt.px - Math.round(dotSize / 2),
            y: pt.py - Math.round(dotSize / 2),
            w: dotSize,
            h: dotSize,
            geom: 'ellipse',
            fillHex: cardFillHex ?? palette.surface,
            lineHex: col,
            linePt: 2.25,
            padX: 0,
            padY: 0,
          })
        )
        if (chart.showValues !== false) {
          shapes.push(
            buildBoxXml({
              id: takeId(),
              name: `LineVal_${sIdx}_${pIdx}`,
              x: pt.px - 360_000,
              y: pt.py - 280_000,
              w: 720_000,
              h: 220_000,
              text: `${formatChartNum(pt.val)}${unitSuffix}`,
              fontSizePt: 9.5,
              bold: true,
              colorHex: col,
              align: 'ctr',
              padX: 0,
              padY: 0,
            })
          )
        }
      })
    })
    return shapes
  }

  // 默认垂直柱状图 (bar)
  const groupPad = Math.round(slotW * 0.18)
  const groupW = slotW - groupPad * 2
  const innerGap = 36_000
  const barW = Math.max(
    110_000,
    Math.min(540_000, Math.floor((groupW - innerGap * (seriesList.length - 1)) / seriesList.length))
  )
  const totalBarsW = barW * seriesList.length + innerGap * (seriesList.length - 1)

  categories.forEach((_, cIdx) => {
    const startX = axisX + cIdx * slotW + Math.round((slotW - totalBarsW) / 2)
    seriesList.forEach((sr, sIdx) => {
      const val = Math.max(0, sr.values[cIdx] ?? 0)
      const bh = Math.max(30_000, Math.round((val / maxVal) * axisH))
      const bx = startX + sIdx * (barW + innerGap)
      const by = axisBottom - bh
      const col = pickSeriesColor(sIdx, sr, palette)
      shapes.push(
        buildBoxXml({
          id: takeId(),
          name: `Bar_${cIdx}_${sIdx}`,
          x: bx,
          y: by,
          w: barW,
          h: bh,
          geom: 'roundRect',
          fillHex: col,
          padX: 0,
          padY: 0,
        })
      )
      if (chart.showValues !== false) {
        shapes.push(
          buildBoxXml({
            id: takeId(),
            name: `BarVal_${cIdx}_${sIdx}`,
            x: bx - 120_000,
            y: Math.max(y + 80_000, by - 250_000),
            w: barW + 240_000,
            h: 220_000,
            text: `${formatChartNum(val)}${unitSuffix}`,
            fontSizePt: 9.5,
            bold: true,
            colorHex: palette.muted,
            align: 'ctr',
            padX: 0,
            padY: 0,
          })
        )
      }
    })
  })

  return shapes
}

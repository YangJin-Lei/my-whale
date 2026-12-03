import clsx from 'clsx'
import { useEffect, useState, type CSSProperties } from 'react'
import { loadFile } from '../../services/chat/db.js'
import { resolveSlidePalette } from '../../services/office/pptxGenerator.js'
import type {
  SlideCardStyle,
  SlideChartSpec,
  SlideDeck,
  SlideImageItem,
  SlideItem,
  SlideThemePalette,
} from '../../services/office/types.js'
import styles from './SlideCanvas.module.css'

const hex = (val: string): string => `#${val}`
const CHART_SERIES_COLORS = ['0EA5E9', '10B981', 'F59E0B', '8B5CF6', 'EF4444']

const pickSeriesHex = (
  idx: number,
  custom: string | undefined,
  palette: SlideThemePalette
): string => {
  const clean = custom?.trim().replace(/^#/, '').toUpperCase()
  if (clean && /^[0-9A-F]{6}$/.test(clean)) {
    return hex(clean)
  }
  if (idx === 0) {
    return hex(palette.primary)
  }
  if (idx === 1) {
    return hex(palette.accent)
  }
  return hex(CHART_SERIES_COLORS[(idx - 2) % CHART_SERIES_COLORS.length])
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

const SlideImageTile = ({
  img,
  borderColor,
  mutedColor,
}: {
  img: SlideImageItem
  borderColor: string
  mutedColor: string
}) => {
  const [objectUrl, setObjectUrl] = useState<string>('')

  useEffect(() => {
    if (!img.fileId) {
      setObjectUrl('')
      return
    }
    let cancelled = false
    let created = ''
    void loadFile(img.fileId)
      .then((blob) => {
        if (cancelled || !blob) {
          return
        }
        created = URL.createObjectURL(blob)
        setObjectUrl(created)
      })
      .catch(() => {
        if (!cancelled) {
          setObjectUrl('')
        }
      })
    return () => {
      cancelled = true
      if (created) {
        URL.revokeObjectURL(created)
      }
    }
  }, [img.fileId])

  const src = img.dataUrl || objectUrl
  return (
    <div className={styles.imgTile}>
      <div className={styles.imgFrame} style={{ borderColor }}>
        {src ? (
          <img
            src={src}
            alt={img.caption || 'slide-media'}
            className={styles.imgEl}
            style={{ objectFit: img.fit ?? 'cover' }}
          />
        ) : (
          <div className={styles.imgPlaceholder} style={{ color: mutedColor }}>
            {img.caption || '图片素材'}
          </div>
        )}
      </div>
      {img.caption ? (
        <div className={styles.imgCaption} style={{ color: mutedColor }}>
          {img.caption}
        </div>
      ) : null}
    </div>
  )
}

const SlideChartView = ({
  chart,
  palette,
}: {
  chart: SlideChartSpec
  palette: SlideThemePalette
}) => {
  const categories = chart.categories.slice(0, 10)
  const seriesList = chart.series.slice(0, 4)
  const unit = chart.unit ?? ''

  if (chart.chartType === 'pie') {
    const first = seriesList[0]
    const vals = categories.map((_, idx) => Math.max(0, first?.values[idx] ?? 0))
    const total = vals.reduce((a, b) => a + b, 0) || 1
    let acc = 0
    const radius = 86
    const cx = 128
    const cy = 140
    const circumference = 2 * Math.PI * radius
    return (
      <div className={styles.pieWrap}>
        <svg viewBox="0 0 260 280" className={styles.pieSvg} aria-hidden="true">
          {vals.map((val, idx) => {
            const len = (val / total) * circumference
            const dashOffset = -acc
            acc += len
            const stroke = pickSeriesHex(idx, undefined, palette)
            return (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r={radius}
                fill="none"
                stroke={stroke}
                strokeWidth="44"
                strokeDasharray={`${len} ${circumference}`}
                strokeDashoffset={dashOffset}
                transform={`rotate(-90 ${cx} ${cy})`}
              />
            )
          })}
          <text
            x={cx}
            y={cy + 5}
            textAnchor="middle"
            fontSize="14"
            fontWeight="700"
            fill={hex(palette.text)}
          >
            {unit || first?.name || ''}
          </text>
        </svg>
        <div className={styles.pieLegend}>
          {categories.map((cat, idx) => {
            const val = vals[idx] ?? 0
            const pct = Math.round((val / total) * 1000) / 10
            return (
              <div key={idx} className={styles.legendRow}>
                <span
                  className={styles.legendSwatch}
                  style={{ background: pickSeriesHex(idx, undefined, palette) }}
                />
                <span className={styles.legendText} style={{ color: hex(palette.text) }}>
                  {cat}
                </span>
                <span className={styles.legendVal} style={{ color: hex(palette.muted) }}>
                  {pct}% ({formatChartNum(val)}
                  {unit})
                </span>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  const maxVal =
    Math.max(
      1,
      ...seriesList.flatMap((s) => categories.map((_, i) => Math.max(0, s.values[i] ?? 0)))
    ) * 1.12

  if (chart.chartType === 'hbar') {
    const plotLeft = 126
    const plotW = 365
    const rowH = Math.floor(244 / Math.max(1, categories.length))
    const barH = Math.max(10, Math.min(24, Math.floor((rowH - 8) / Math.max(1, seriesList.length))))
    return (
      <svg viewBox="0 0 560 280" className={styles.chartSvg} aria-label="horizontal bar chart">
        {seriesList.length > 1 ? (
          <g transform="translate(126, 12)">
            {seriesList.map((sr, sIdx) => (
              <g key={sIdx} transform={`translate(${sIdx * 108}, 0)`}>
                <rect width="10" height="10" rx="3" fill={pickSeriesHex(sIdx, sr.color, palette)} />
                <text x="14" y="9" fontSize="11" fill={hex(palette.muted)}>
                  {sr.name}
                </text>
              </g>
            ))}
          </g>
        ) : null}
        {categories.map((cat, cIdx) => {
          const y0 = 32 + cIdx * rowH
          return (
            <g key={cIdx}>
              <text
                x={plotLeft - 10}
                y={y0 + Math.round(rowH / 2)}
                textAnchor="end"
                fontSize="11.5"
                fontWeight="600"
                fill={hex(palette.text)}
              >
                {cat.slice(0, 10)}
              </text>
              {seriesList.map((sr, sIdx) => {
                const val = Math.max(0, sr.values[cIdx] ?? 0)
                const bw = Math.max(4, (val / maxVal) * plotW)
                const by = y0 + 4 + sIdx * (barH + 4)
                const col = pickSeriesHex(sIdx, sr.color, palette)
                return (
                  <g key={sIdx}>
                    <rect x={plotLeft} y={by} width={bw} height={barH} rx="4" fill={col} />
                    {chart.showValues !== false ? (
                      <text
                        x={plotLeft + bw + 6}
                        y={by + barH - 2}
                        fontSize="10.5"
                        fontWeight="600"
                        fill={hex(palette.muted)}
                      >
                        {formatChartNum(val)}
                        {unit}
                      </text>
                    ) : null}
                  </g>
                )
              })}
            </g>
          )
        })}
      </svg>
    )
  }

  const axisX = 48
  const axisTop = 36
  const axisW = 488
  const axisH = 202
  const axisBottom = axisTop + axisH
  const slotW = axisW / Math.max(1, categories.length)

  return (
    <svg viewBox="0 0 560 280" className={styles.chartSvg} aria-label="chart">
      {seriesList.length > 1 ? (
        <g transform="translate(48, 10)">
          {seriesList.map((sr, sIdx) => (
            <g key={sIdx} transform={`translate(${sIdx * 116}, 0)`}>
              <rect width="10" height="10" rx="3" fill={pickSeriesHex(sIdx, sr.color, palette)} />
              <text x="15" y="9" fontSize="11" fill={hex(palette.muted)}>
                {sr.name}
              </text>
            </g>
          ))}
        </g>
      ) : null}
      {[0, 0.5, 1].map((ratio, idx) => {
        const gy = axisBottom - ratio * axisH
        return (
          <g key={idx}>
            <line
              x1={axisX}
              y1={gy}
              x2={axisX + axisW}
              y2={gy}
              stroke={hex(palette.border)}
              strokeWidth="1"
            />
            <text x={axisX - 6} y={gy + 4} textAnchor="end" fontSize="10" fill={hex(palette.muted)}>
              {formatChartNum(Math.round(maxVal * ratio))}
            </text>
          </g>
        )
      })}
      {categories.map((cat, cIdx) => (
        <text
          key={cIdx}
          x={axisX + cIdx * slotW + slotW / 2}
          y={axisBottom + 18}
          textAnchor="middle"
          fontSize="11"
          fontWeight="600"
          fill={hex(palette.text)}
        >
          {cat.slice(0, 8)}
        </text>
      ))}
      {chart.chartType === 'line'
        ? seriesList.map((sr, sIdx) => {
            const col = pickSeriesHex(sIdx, sr.color, palette)
            const pts = categories.map((_, cIdx) => {
              const val = Math.max(0, sr.values[cIdx] ?? 0)
              return {
                x: axisX + cIdx * slotW + slotW / 2,
                y: axisBottom - (val / maxVal) * axisH,
                val,
              }
            })
            const polylinePts = pts.map((p) => `${p.x},${p.y}`).join(' ')
            return (
              <g key={sIdx}>
                <polyline
                  fill="none"
                  stroke={col}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={polylinePts}
                />
                {pts.map((p, pIdx) => (
                  <g key={pIdx}>
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r="4.5"
                      fill={hex(palette.surface)}
                      stroke={col}
                      strokeWidth="2.5"
                    />
                    {chart.showValues !== false ? (
                      <text
                        x={p.x}
                        y={p.y - 9}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill={col}
                      >
                        {formatChartNum(p.val)}
                        {unit}
                      </text>
                    ) : null}
                  </g>
                ))}
              </g>
            )
          })
        : categories.map((_, cIdx) => {
            const groupW = slotW * 0.64
            const gap = 4
            const barW = Math.min(
              44,
              Math.max(
                10,
                (groupW - gap * (seriesList.length - 1)) / Math.max(1, seriesList.length)
              )
            )
            const totalW = barW * seriesList.length + gap * (seriesList.length - 1)
            const startX = axisX + cIdx * slotW + (slotW - totalW) / 2
            return (
              <g key={cIdx}>
                {seriesList.map((sr, sIdx) => {
                  const val = Math.max(0, sr.values[cIdx] ?? 0)
                  const bh = Math.max(3, (val / maxVal) * axisH)
                  const bx = startX + sIdx * (barW + gap)
                  const by = axisBottom - bh
                  const col = pickSeriesHex(sIdx, sr.color, palette)
                  return (
                    <g key={sIdx}>
                      <rect x={bx} y={by} width={barW} height={bh} rx="4" fill={col} />
                      {chart.showValues !== false ? (
                        <text
                          x={bx + barW / 2}
                          y={Math.max(axisTop - 4, by - 5)}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="600"
                          fill={hex(palette.muted)}
                        >
                          {formatChartNum(val)}
                          {unit}
                        </text>
                      ) : null}
                    </g>
                  )
                })}
              </g>
            )
          })}
    </svg>
  )
}

const splitPrefix = (raw: string): { prefix: string; rest: string } | null => {
  const idx = raw.search(/[：:]/)
  if (idx <= 0 || idx > 22) {
    return null
  }
  const rest = raw.slice(idx + 1).trimStart()
  if (!rest || (raw[idx] === ':' && /^https?$/i.test(raw.slice(0, idx)))) {
    return null
  }
  return { prefix: raw.slice(0, idx + 1), rest }
}

const HighlightText = ({ text }: { text: string }) => {
  const parts = splitPrefix(text)
  if (!parts) {
    return <>{text}</>
  }
  return (
    <>
      <strong>{parts.prefix} </strong>
      {parts.rest}
    </>
  )
}

const resolveBoxStyle = (
  cardStyle: SlideCardStyle | undefined,
  palette: SlideThemePalette
): CSSProperties => {
  switch (cardStyle) {
    case 'outlined':
      return { background: 'transparent', borderColor: hex(palette.primary) }
    case 'soft':
      return { background: hex(palette.surfaceAlt), borderColor: 'transparent' }
    case 'minimal':
      return { background: 'transparent', borderColor: 'transparent', paddingLeft: 0 }
    case 'solid':
    default:
      return { background: hex(palette.surface), borderColor: hex(palette.border) }
  }
}

export const SlideCanvas = ({
  slide,
  deck,
  index,
  total,
  compact = false,
}: {
  slide: SlideItem
  deck: SlideDeck
  index: number
  total: number
  compact?: boolean
}) => {
  const palette = resolveSlidePalette(deck.theme, slide.style)
  const align = slide.style?.align ?? 'left'
  const titleMult =
    slide.style?.titleScale === 'sm' ? 0.85 : slide.style?.titleScale === 'lg' ? 1.2 : 1
  const showHeaderBar = slide.style?.showHeaderBar !== false
  const showFooter = slide.style?.showFooter !== false
  const boxStyle = resolveBoxStyle(slide.style?.cardStyle, palette)

  if (slide.layout === 'cover') {
    return (
      <div
        className={clsx(styles.canvas, compact && styles.compact)}
        style={{ background: hex(palette.coverBg), color: hex(palette.coverText) }}
      >
        <div
          className={styles.coverWrap}
          style={{
            textAlign: align,
            alignItems:
              align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
          }}
        >
          {slide.sectionLabel ? (
            <div className={styles.coverTag} style={{ color: hex(palette.accent) }}>
              {slide.sectionLabel}
            </div>
          ) : null}
          <div
            className={styles.coverTitle}
            style={
              titleMult === 1
                ? undefined
                : {
                    fontSize: `clamp(4px, ${(4 * titleMult).toFixed(2)}cqw, ${Math.round(40 * titleMult)}px)`,
                  }
            }
          >
            {slide.title}
          </div>
          {slide.subtitle || deck.subtitle ? (
            <div className={styles.coverSub} style={{ color: hex(palette.coverMuted) }}>
              {slide.subtitle || deck.subtitle}
            </div>
          ) : null}
          <div className={styles.coverMeta} style={{ color: hex(palette.coverMuted) }}>
            {[deck.author || 'my-whale', new Date().toISOString().slice(0, 10)].join(' · ')}
          </div>
        </div>
      </div>
    )
  }

  if (slide.layout === 'closing') {
    return (
      <div
        className={clsx(styles.canvas, compact && styles.compact)}
        style={{ background: hex(palette.coverBg), color: hex(palette.coverText) }}
      >
        <div className={styles.closingWrap}>
          <div className={styles.closingTitle}>{slide.title}</div>
          <div className={styles.closingSub} style={{ color: hex(palette.coverMuted) }}>
            {slide.subtitle || slide.bullets?.[0] || deck.title}
          </div>
        </div>
      </div>
    )
  }

  const renderBody = () => {
    switch (slide.layout) {
      case 'agenda': {
        const items = (slide.bullets ?? []).slice(0, 6)
        const cols =
          slide.style?.columnsCount === 1 || slide.style?.columnsCount === 2
            ? slide.style.columnsCount
            : items.length > 3
              ? 2
              : 1
        return (
          <div
            className={styles.agendaGrid}
            style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
          >
            {items.map((item, i) => (
              <div key={i} className={styles.agendaCard} style={boxStyle}>
                <div
                  className={styles.agendaNum}
                  style={{ background: hex(palette.primary), color: hex(palette.onPrimary) }}
                >
                  {String(i + 1).padStart(2, '0')}
                </div>
                <div className={styles.bulletRow} style={{ color: hex(palette.text) }}>
                  <span>
                    <HighlightText text={item} />
                  </span>
                </div>
              </div>
            ))}
          </div>
        )
      }

      case 'two_column': {
        const left = slide.columns?.[0] ?? {
          heading: '要点一',
          items: (slide.bullets ?? []).slice(0, 4),
        }
        const right = slide.columns?.[1] ?? {
          heading: '要点二',
          items: (slide.bullets ?? []).slice(4, 8),
        }
        return (
          <div className={styles.twoCol}>
            {[left, right].map((col, cIdx) => (
              <div key={cIdx} className={styles.colBox} style={boxStyle}>
                <div
                  className={styles.colHead}
                  style={{
                    background: hex(cIdx === 0 ? palette.primary : palette.accent),
                    color: hex(palette.onPrimary),
                  }}
                >
                  {col.heading}
                </div>
                <div className={styles.colBody} style={{ color: hex(palette.text) }}>
                  {col.items.slice(0, 6).map((item, i) => (
                    <div key={i} className={styles.bulletRow}>
                      <span
                        className={styles.bulletDot}
                        style={{ color: hex(cIdx === 0 ? palette.primary : palette.accent) }}
                      >
                        ▸
                      </span>
                      <span>
                        <HighlightText text={item} />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
      }

      case 'cards': {
        const cards = (slide.cards ?? []).slice(0, 6)
        const cols =
          slide.style?.columnsCount ??
          (cards.length <= 2 ? cards.length || 1 : cards.length === 4 ? 2 : 3)
        return (
          <div className={styles.cardsGrid} style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
            {cards.map((card, i) => (
              <div key={i} className={styles.cardItem} style={boxStyle}>
                <div
                  className={styles.cardStrip}
                  style={{ background: hex(i % 2 === 0 ? palette.primary : palette.accent) }}
                />
                <div className={styles.cardContent}>
                  <div className={styles.cardTitle} style={{ color: hex(palette.primary) }}>
                    {card.title}
                  </div>
                  <div className={styles.cardBody} style={{ color: hex(palette.text) }}>
                    {card.body}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      }

      case 'metrics': {
        const metrics = (slide.metrics ?? []).slice(0, 4)
        return (
          <div className={styles.metricsWrap}>
            <div
              className={styles.metricsGrid}
              style={{ gridTemplateColumns: `repeat(${Math.max(1, metrics.length)}, 1fr)` }}
            >
              {metrics.map((m, i) => (
                <div
                  key={i}
                  className={styles.metricTile}
                  style={{ background: hex(palette.surfaceAlt), borderColor: hex(palette.border) }}
                >
                  <div className={styles.metricValue} style={{ color: hex(palette.primary) }}>
                    {m.value}
                  </div>
                  <div className={styles.metricLabel} style={{ color: hex(palette.text) }}>
                    {m.label}
                  </div>
                  {m.detail ? (
                    <div className={styles.metricDetail} style={{ color: hex(palette.muted) }}>
                      {m.detail}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            {slide.bullets && slide.bullets.length > 0 ? (
              <div className={styles.bulletsCard} style={boxStyle}>
                {slide.bullets.slice(0, 2).map((b, i) => (
                  <div key={i} className={styles.bulletRow} style={{ color: hex(palette.text) }}>
                    <span className={styles.bulletDot} style={{ color: hex(palette.primary) }}>
                      ●
                    </span>
                    <span>
                      <HighlightText text={b} />
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )
      }

      case 'table': {
        const table = slide.table ?? { headers: ['项目', '说明'], rows: [] }
        return (
          <table className={styles.table}>
            <thead>
              <tr>
                {table.headers.map((h, i) => (
                  <th
                    key={i}
                    style={{
                      background: hex(palette.primary),
                      color: hex(palette.onPrimary),
                      borderColor: hex(palette.border),
                    }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.slice(0, 7).map((row, rIdx) => (
                <tr key={rIdx}>
                  {table.headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      style={{
                        background: hex(rIdx % 2 === 0 ? palette.surface : palette.surfaceAlt),
                        color: hex(palette.text),
                        borderColor: hex(palette.border),
                        fontWeight: cIdx === 0 ? 600 : 400,
                      }}
                    >
                      {row[cIdx] ?? '-'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )
      }

      case 'timeline': {
        const steps = (slide.timeline ?? []).slice(0, 5)
        return (
          <div
            className={styles.timelineWrap}
            style={{ gridTemplateColumns: `repeat(${Math.max(1, steps.length)}, 1fr)` }}
          >
            {steps.map((st, i) => (
              <div key={i} className={styles.timelineStep}>
                <div
                  className={styles.timelineBadge}
                  style={{ background: hex(palette.primary), color: hex(palette.onPrimary) }}
                >
                  {st.step}
                </div>
                <div className={styles.timelineCard} style={boxStyle}>
                  <div className={styles.cardTitle} style={{ color: hex(palette.primary) }}>
                    {st.title}
                  </div>
                  <div className={styles.cardBody} style={{ color: hex(palette.text) }}>
                    {st.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      }

      case 'quote': {
        const q = slide.quote ?? { text: slide.subtitle || slide.title, author: '' }
        return (
          <div
            className={styles.quoteBox}
            style={{ background: hex(palette.surfaceAlt), borderColor: hex(palette.border) }}
          >
            <div className={styles.quoteBar} style={{ background: hex(palette.primary) }} />
            <div className={styles.quoteInner}>
              <div className={styles.quoteText} style={{ color: hex(palette.text) }}>
                “{q.text}”
              </div>
              {q.author ? (
                <div className={styles.quoteAuthor} style={{ color: hex(palette.primary) }}>
                  —— {q.author}
                </div>
              ) : null}
            </div>
          </div>
        )
      }

      case 'custom': {
        const blocks = slide.blocks ?? []
        return (
          <div className={styles.customStage}>
            {blocks.map((blk, i) => {
              const blkAccent = blk.accentColor ? hex(blk.accentColor) : hex(palette.primary)
              const blkText = blk.textColor ? hex(blk.textColor) : hex(palette.text)
              const blkBg = blk.bgColor
                ? hex(blk.bgColor)
                : blk.kind === 'callout'
                  ? hex(palette.surfaceAlt)
                  : boxStyle.background
              const isText = blk.kind === 'text'
              return (
                <div
                  key={i}
                  className={styles.customBlock}
                  style={{
                    left: `${blk.x}%`,
                    top: `${blk.y}%`,
                    width: `${blk.w}%`,
                    height: `${blk.h}%`,
                    textAlign: blk.align ?? align,
                    justifyContent: blk.kind === 'stat' ? 'center' : 'flex-start',
                    background: isText ? 'transparent' : blkBg,
                    border: isText
                      ? 'none'
                      : `1px solid ${blk.kind === 'callout' ? blkAccent : String(boxStyle.borderColor ?? hex(palette.border))}`,
                  }}
                >
                  {blk.value ? (
                    <div className={styles.metricValue} style={{ color: blkAccent }}>
                      {blk.value}
                    </div>
                  ) : null}
                  {blk.title ? (
                    <div
                      className={styles.cardTitle}
                      style={{ color: blk.kind === 'stat' ? blkText : blkAccent }}
                    >
                      {blk.title}
                    </div>
                  ) : null}
                  {blk.body ? (
                    <div className={styles.cardBody} style={{ color: blkText }}>
                      {blk.body}
                    </div>
                  ) : null}
                  {blk.items && blk.items.length > 0 ? (
                    <div className={styles.colBody} style={{ color: blkText, padding: 0 }}>
                      {blk.items.map((it, itIdx) => (
                        <div key={itIdx} className={styles.bulletRow}>
                          <span className={styles.bulletDot} style={{ color: blkAccent }}>
                            ▸
                          </span>
                          <span>
                            <HighlightText text={it} />
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )
      }

      case 'chart': {
        const chart = slide.chart
        const takeaways = (slide.bullets ?? []).slice(0, 5)
        if (!chart) {
          return null
        }
        return (
          <div className={takeaways.length > 0 ? styles.chartWithTakeaways : styles.chartFull}>
            <div className={styles.chartCard} style={boxStyle}>
              <SlideChartView chart={chart} palette={palette} />
            </div>
            {takeaways.length > 0 ? (
              <div
                className={styles.bulletsCard}
                style={{
                  background: hex(palette.surfaceAlt),
                  borderColor: hex(palette.border),
                }}
              >
                {takeaways.map((item, i) => (
                  <div
                    key={i}
                    className={styles.bulletRow}
                    style={{ color: hex(palette.text), textAlign: align }}
                  >
                    <span className={styles.bulletDot} style={{ color: hex(palette.primary) }}>
                      ▸
                    </span>
                    <span>
                      <HighlightText text={item} />
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )
      }

      case 'image_text': {
        const imgs = (slide.images ?? []).slice(0, 2)
        const pos = slide.imagePosition ?? 'right'
        const cards = (slide.cards ?? []).slice(0, 3)
        const bullets = (slide.bullets ?? []).slice(0, 5)
        const textNode =
          cards.length > 0 && pos !== 'top' ? (
            <div className={styles.imgTextStack}>
              {cards.map((card, i) => (
                <div key={i} className={styles.cardBox} style={boxStyle}>
                  <div className={styles.cardTitle} style={{ color: hex(palette.primary) }}>
                    {card.title}
                  </div>
                  <div className={styles.cardBody} style={{ color: hex(palette.text) }}>
                    {card.body}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className={styles.bulletsCard} style={boxStyle}>
              {bullets.map((item, i) => (
                <div
                  key={i}
                  className={styles.bulletRow}
                  style={{ color: hex(palette.text), textAlign: align }}
                >
                  <span className={styles.bulletDot} style={{ color: hex(palette.primary) }}>
                    ●
                  </span>
                  <span>
                    <HighlightText text={item} />
                  </span>
                </div>
              ))}
            </div>
          )
        const mediaNode = (
          <div className={styles.imgGrid}>
            {imgs.map((img, i) => (
              <SlideImageTile
                key={`${img.fileId ?? ''}:${i}`}
                img={img}
                borderColor={hex(palette.border)}
                mutedColor={hex(palette.muted)}
              />
            ))}
          </div>
        )
        return (
          <div
            className={clsx(
              styles.imgTextWrap,
              pos === 'left' && styles.imgTextLeft,
              pos === 'top' && styles.imgTextTop
            )}
          >
            {pos === 'left' || pos === 'top' ? (
              <>
                {mediaNode}
                {textNode}
              </>
            ) : (
              <>
                {textNode}
                {mediaNode}
              </>
            )}
          </div>
        )
      }

      case 'bullets':
      default: {
        const items = (slide.bullets ?? []).slice(0, 7)
        return (
          <div className={styles.bulletsCard} style={boxStyle}>
            {items.map((item, i) => (
              <div
                key={i}
                className={styles.bulletRow}
                style={{ color: hex(palette.text), textAlign: align }}
              >
                <span className={styles.bulletDot} style={{ color: hex(palette.primary) }}>
                  ●
                </span>
                <span>
                  <HighlightText text={item} />
                </span>
              </div>
            ))}
          </div>
        )
      }
    }
  }

  return (
    <div
      className={clsx(styles.canvas, compact && styles.compact)}
      style={{ background: hex(palette.bg), color: hex(palette.text) }}
    >
      <div className={styles.inner}>
        {showHeaderBar ? (
          <div
            className={styles.sectionBadge}
            style={{ color: hex(palette.primary), textAlign: align }}
          >
            {slide.sectionLabel || deck.title}
          </div>
        ) : null}
        <div
          className={styles.title}
          style={{
            textAlign: align,
            ...(titleMult === 1
              ? {}
              : {
                  fontSize: `clamp(3.5px, ${(2.85 * titleMult).toFixed(2)}cqw, ${Math.round(30 * titleMult)}px)`,
                }),
          }}
        >
          {slide.title}
        </div>
        {slide.subtitle ? (
          <div className={styles.subtitle} style={{ color: hex(palette.muted), textAlign: align }}>
            {slide.subtitle}
          </div>
        ) : null}
        <div className={styles.body}>{renderBody()}</div>
        {showFooter ? (
          <div className={styles.footer} style={{ color: hex(palette.muted) }}>
            <span>{deck.title}</span>
            <span>
              {index + 1} / {total}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
}

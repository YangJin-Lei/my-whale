import clsx from 'clsx'
import type { CSSProperties } from 'react'
import { resolveSlidePalette } from '../../services/office/pptxGenerator.js'
import type {
  SlideCardStyle,
  SlideDeck,
  SlideItem,
  SlideThemePalette,
} from '../../services/office/types.js'
import styles from './SlideCanvas.module.css'

const hex = (val: string): string => `#${val}`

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
          <div className={styles.coverStripe} style={{ background: hex(palette.primary) }} />
          {slide.sectionLabel ? (
            <div className={styles.coverTag} style={{ color: hex(palette.accent) }}>
              {slide.sectionLabel}
            </div>
          ) : null}
          <div className={styles.coverPill} style={{ background: hex(palette.accent) }} />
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
        <div className={styles.topBar} style={{ background: hex(palette.primary) }} />
        <div className={styles.closingWrap}>
          <div className={styles.closingTitle}>{slide.title}</div>
          <div className={styles.closingSub} style={{ color: hex(palette.coverMuted) }}>
            {slide.subtitle || slide.bullets?.[0] || deck.title}
          </div>
          <div className={styles.closingAccent} style={{ background: hex(palette.accent) }} />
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
      {showHeaderBar ? (
        <div className={styles.topBar} style={{ background: hex(palette.primary) }} />
      ) : null}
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
                  fontSize: `clamp(3.5px, ${(2.75 * titleMult).toFixed(2)}cqw, ${Math.round(28 * titleMult)}px)`,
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
        {showHeaderBar ? (
          <div className={styles.headerRule} style={{ background: hex(palette.border) }} />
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

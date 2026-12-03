import type { SlideCustomBlock, SlideDeck, SlideItem } from './types.js'

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value))

const splitBulletToCard = (raw: string, fallbackIndex: number): { title: string; body: string } => {
  const match = raw.match(/^([^：:]{2,18})[：:](.+)$/)
  if (match) {
    return { title: match[1].trim(), body: match[2].trim() }
  }
  return { title: `要点 ${fallbackIndex + 1}`, body: raw.trim() }
}

const fixCustomBlocks = (
  blocks: SlideCustomBlock[]
): { blocks: SlideCustomBlock[]; changed: boolean } => {
  let changed = false
  const clamped = blocks.map((block) => {
    const w = clamp(Number.isFinite(block.w) ? block.w : 44, 12, 100)
    const h = clamp(Number.isFinite(block.h) ? block.h : 26, 12, 100)
    const x = clamp(Number.isFinite(block.x) ? block.x : 0, 0, 100 - w)
    const y = clamp(Number.isFinite(block.y) ? block.y : 0, 0, 100 - h)
    if (x !== block.x || y !== block.y || w !== block.w || h !== block.h) {
      changed = true
    }
    return { ...block, x, y, w, h }
  })

  for (let i = 0; i < clamped.length; i += 1) {
    for (let j = i + 1; j < clamped.length; j += 1) {
      const a = clamped[i]
      const b = clamped[j]
      const overlapX = a.x < b.x + b.w && a.x + a.w > b.x
      const overlapY = a.y < b.y + b.h && a.y + a.h > b.y
      if (overlapX && overlapY) {
        const nextY = clamp(a.y + a.h + 3, 0, 100 - b.h)
        if (nextY !== b.y) {
          clamped[j] = { ...b, y: nextY }
          changed = true
        }
      }
    }
  }

  return { blocks: clamped, changed }
}

const sanitizeSlideContent = (slide: SlideItem, fixes: string[], index: number): SlideItem => {
  let next: SlideItem = { ...slide }

  const cleanTitle = next.title.trim().replace(/[。.]+$/u, '')
  if (cleanTitle !== next.title) {
    next.title = cleanTitle || next.title.trim()
    fixes.push(`slide-${index + 1}:stripped-trailing-period`)
  }

  if (next.title.length > 22 && next.style?.titleScale === undefined) {
    next.style = { ...next.style, titleScale: 'sm' }
    fixes.push(`slide-${index + 1}:scaled-long-title`)
  }

  if (next.bullets) {
    const cleanedBullets = next.bullets.map((b) => b.trim()).filter(Boolean)
    if (cleanedBullets.length > 6) {
      next.bullets = cleanedBullets.slice(0, 6)
      fixes.push(`slide-${index + 1}:capped-bullets`)
    } else if (cleanedBullets.length !== next.bullets.length) {
      next.bullets = cleanedBullets
    }
  }

  if (next.cards) {
    const cleanedCards = next.cards.filter((c) => c.title.trim() || c.body.trim())
    if (cleanedCards.length > 6) {
      next.cards = cleanedCards.slice(0, 6)
      fixes.push(`slide-${index + 1}:capped-cards`)
    } else if (cleanedCards.length !== next.cards.length) {
      next.cards = cleanedCards
    }
  }

  if (next.metrics && next.metrics.length > 4) {
    next.metrics = next.metrics.slice(0, 4)
    fixes.push(`slide-${index + 1}:capped-metrics`)
  }

  if (next.timeline && next.timeline.length > 6) {
    next.timeline = next.timeline.slice(0, 6)
    fixes.push(`slide-${index + 1}:capped-timeline`)
  }

  if (next.table) {
    const headers = next.table.headers.slice(0, 6)
    const rows = next.table.rows.slice(0, 8).map((row) => row.slice(0, headers.length))
    if (headers.length !== next.table.headers.length || rows.length !== next.table.rows.length) {
      next.table = { headers, rows }
      fixes.push(`slide-${index + 1}:capped-table`)
    }
  }

  if (next.layout === 'custom' && next.blocks && next.blocks.length > 0) {
    const { blocks, changed } = fixCustomBlocks(next.blocks)
    if (changed) {
      next.blocks = blocks
      fixes.push(`slide-${index + 1}:fixed-custom-bounds`)
    }
  }

  if (next.layout === 'chart') {
    const hasCategories = (next.chart?.categories.length ?? 0) > 0
    const hasSeries =
      (next.chart?.series.length ?? 0) > 0 &&
      Boolean(next.chart?.series.some((s) => s.values.some((v) => Number.isFinite(v))))
    if (!hasCategories || !hasSeries) {
      next = {
        ...next,
        layout: 'bullets',
        bullets:
          next.bullets && next.bullets.length > 0 ? next.bullets : [next.subtitle || next.title],
      }
      fixes.push(`slide-${index + 1}:invalid-chart-fallback`)
    }
  }

  return next
}

/** 纯本地排版质检与自动纠偏（去标题句号、防内容溢出、打散连续要点页、纠正自由区块重叠） */
export const auditAndFixSlideDeck = (deck: SlideDeck): { deck: SlideDeck; fixes: string[] } => {
  const fixes: string[] = []
  const slides = deck.slides.map((slide, idx) => sanitizeSlideContent(slide, fixes, idx))

  // 防止连续 3 页正文均使用 bullets，中间页自动升级为 cards 或 two_column
  for (let i = 1; i < slides.length - 1; i += 1) {
    const prev = slides[i - 1]
    const curr = slides[i]
    const next = slides[i + 1]
    if (
      prev.layout === 'bullets' &&
      curr.layout === 'bullets' &&
      next.layout === 'bullets' &&
      curr.bullets &&
      curr.bullets.length >= 2
    ) {
      const hasSplitPairs = curr.bullets.some((item) => /^[^：:]{2,18}[：:]/.test(item))
      if (hasSplitPairs && curr.bullets.length >= 3) {
        slides[i] = {
          ...curr,
          layout: 'cards',
          cards: curr.bullets.slice(0, 6).map((item, idx) => splitBulletToCard(item, idx)),
        }
        fixes.push(`slide-${i + 1}:diversified-to-cards`)
      } else {
        const mid = Math.ceil(curr.bullets.length / 2)
        slides[i] = {
          ...curr,
          layout: 'two_column',
          columns: [
            { heading: '核心维度', items: curr.bullets.slice(0, mid) },
            { heading: '关键举措', items: curr.bullets.slice(mid) },
          ],
        }
        fixes.push(`slide-${i + 1}:diversified-to-two-column`)
      }
    }
  }

  return {
    deck: { ...deck, slides },
    fixes,
  }
}

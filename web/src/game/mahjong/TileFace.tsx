import clsx from 'clsx'
import styles from './Mahjong.module.css'

const WAN_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'] as const
const HONOR_CHARS = ['東', '南', '西', '北', '中', '發', '白'] as const

const DOT_LAYOUTS: Record<number, Array<[number, number, string]>> = {
  2: [
    [30, 23, '#1d4ed8'],
    [30, 57, '#15803d'],
  ],
  3: [
    [18, 19, '#1d4ed8'],
    [30, 40, '#dc2626'],
    [42, 61, '#15803d'],
  ],
  4: [
    [19, 23, '#1d4ed8'],
    [41, 23, '#15803d'],
    [19, 57, '#15803d'],
    [41, 57, '#1d4ed8'],
  ],
  5: [
    [18, 21, '#1d4ed8'],
    [42, 21, '#15803d'],
    [30, 40, '#dc2626'],
    [18, 59, '#15803d'],
    [42, 59, '#1d4ed8'],
  ],
  6: [
    [19, 19, '#15803d'],
    [41, 19, '#15803d'],
    [19, 41, '#dc2626'],
    [41, 41, '#dc2626'],
    [19, 61, '#dc2626'],
    [41, 61, '#dc2626'],
  ],
  7: [
    [16, 17, '#15803d'],
    [30, 23, '#15803d'],
    [44, 29, '#15803d'],
    [19, 46, '#dc2626'],
    [41, 46, '#dc2626'],
    [19, 64, '#dc2626'],
    [41, 64, '#dc2626'],
  ],
  8: [
    [19, 15, '#1d4ed8'],
    [41, 15, '#1d4ed8'],
    [19, 32, '#1d4ed8'],
    [41, 32, '#1d4ed8'],
    [19, 49, '#1d4ed8'],
    [41, 49, '#1d4ed8'],
    [19, 66, '#1d4ed8'],
    [41, 66, '#1d4ed8'],
  ],
  9: [
    [16, 17, '#15803d'],
    [30, 17, '#15803d'],
    [44, 17, '#15803d'],
    [16, 40, '#dc2626'],
    [30, 40, '#dc2626'],
    [44, 40, '#dc2626'],
    [16, 63, '#1d4ed8'],
    [30, 63, '#1d4ed8'],
    [44, 63, '#1d4ed8'],
  ],
}

const BAMBOO_LAYOUTS: Record<
  number,
  Array<{ x: number; y: number; h: number; color: string; tilt?: number }>
> = {
  2: [
    { x: 30, y: 12, h: 25, color: '#15803d' },
    { x: 30, y: 44, h: 25, color: '#15803d' },
  ],
  3: [
    { x: 30, y: 12, h: 24, color: '#15803d' },
    { x: 18, y: 44, h: 24, color: '#15803d' },
    { x: 42, y: 44, h: 24, color: '#15803d' },
  ],
  4: [
    { x: 19, y: 12, h: 25, color: '#1d4ed8' },
    { x: 41, y: 12, h: 25, color: '#15803d' },
    { x: 19, y: 44, h: 25, color: '#15803d' },
    { x: 41, y: 44, h: 25, color: '#1d4ed8' },
  ],
  5: [
    { x: 16, y: 12, h: 24, color: '#15803d' },
    { x: 44, y: 12, h: 24, color: '#1d4ed8' },
    { x: 30, y: 28, h: 24, color: '#dc2626' },
    { x: 16, y: 44, h: 24, color: '#1d4ed8' },
    { x: 44, y: 44, h: 24, color: '#15803d' },
  ],
  6: [
    { x: 17, y: 12, h: 25, color: '#15803d' },
    { x: 30, y: 12, h: 25, color: '#15803d' },
    { x: 43, y: 12, h: 25, color: '#15803d' },
    { x: 17, y: 44, h: 25, color: '#15803d' },
    { x: 30, y: 44, h: 25, color: '#15803d' },
    { x: 43, y: 44, h: 25, color: '#15803d' },
  ],
  7: [
    { x: 30, y: 8, h: 20, color: '#dc2626' },
    { x: 17, y: 31, h: 20, color: '#15803d' },
    { x: 30, y: 31, h: 20, color: '#1d4ed8' },
    { x: 43, y: 31, h: 20, color: '#15803d' },
    { x: 17, y: 54, h: 20, color: '#15803d' },
    { x: 30, y: 54, h: 20, color: '#1d4ed8' },
    { x: 43, y: 54, h: 20, color: '#15803d' },
  ],
  8: [
    { x: 15, y: 12, h: 23, color: '#15803d', tilt: -12 },
    { x: 30, y: 12, h: 23, color: '#15803d' },
    { x: 45, y: 12, h: 23, color: '#15803d', tilt: 12 },
    { x: 22, y: 29, h: 20, color: '#1d4ed8', tilt: 14 },
    { x: 38, y: 29, h: 20, color: '#1d4ed8', tilt: -14 },
    { x: 15, y: 46, h: 23, color: '#15803d', tilt: 12 },
    { x: 30, y: 46, h: 23, color: '#15803d' },
    { x: 45, y: 46, h: 23, color: '#15803d', tilt: -12 },
  ],
  9: [
    { x: 16, y: 8, h: 20, color: '#15803d' },
    { x: 30, y: 8, h: 20, color: '#dc2626' },
    { x: 44, y: 8, h: 20, color: '#1d4ed8' },
    { x: 16, y: 31, h: 20, color: '#15803d' },
    { x: 30, y: 31, h: 20, color: '#dc2626' },
    { x: 44, y: 31, h: 20, color: '#1d4ed8' },
    { x: 16, y: 54, h: 20, color: '#15803d' },
    { x: 30, y: 54, h: 20, color: '#dc2626' },
    { x: 44, y: 54, h: 20, color: '#1d4ed8' },
  ],
}

const renderBambooStalk = (
  key: number,
  x: number,
  y: number,
  h: number,
  color: string,
  tilt = 0
) => {
  const midY = y + h / 2
  return (
    <g key={key} transform={tilt ? `rotate(${tilt} ${x} ${midY})` : undefined}>
      <rect x={x - 3.1} y={y} width={6.2} height={h} rx={3} fill={color} />
      <rect x={x - 1} y={y + 2} width={1.8} height={h - 4} rx={0.9} fill="rgba(255,255,255,0.4)" />
      <rect x={x - 4.2} y={midY - 1.4} width={8.4} height={2.8} rx={1.2} fill={color} />
      <rect x={x - 3.6} y={midY - 0.5} width={7.2} height={1} fill="#fffdf7" />
    </g>
  )
}

export const MahjongTileFace = ({
  code,
  size = 'hand',
}: {
  code: number
  size?: 'hand' | 'mini'
}) => {
  const isMini = size === 'mini'

  // 0..8: 一万..九万
  if (code >= 0 && code <= 8) {
    return (
      <svg
        viewBox="0 0 60 80"
        className={clsx(styles.tileSvg, isMini && styles.tileSvgMini)}
        aria-hidden
      >
        <text
          x="30"
          y="34"
          textAnchor="middle"
          fontSize="26"
          fontWeight="900"
          fill="#0f172a"
          fontFamily="serif"
        >
          {WAN_NUMERALS[code]}
        </text>
        <text
          x="30"
          y="67"
          textAnchor="middle"
          fontSize="26"
          fontWeight="900"
          fill="#c92a2a"
          fontFamily="serif"
        >
          萬
        </text>
      </svg>
    )
  }

  // 9..17: 一条..九条
  if (code >= 9 && code <= 17) {
    const num = code - 8
    if (num === 1) {
      return (
        <svg
          viewBox="0 0 60 80"
          className={clsx(styles.tileSvg, isMini && styles.tileSvgMini)}
          aria-hidden
        >
          <path d="M18 58 Q30 46 42 58 L30 68 Z" fill="#15803d" />
          <circle cx="30" cy="36" r="13" fill="#16a34a" />
          <circle cx="33" cy="24" r="7" fill="#dc2626" />
          <path d="M40 23 L48 25 L40 28 Z" fill="#f59e0b" />
          <circle cx="35" cy="23" r="1.6" fill="#0f172a" />
          <path d="M16 40 Q26 28 38 42 Q26 49 16 40 Z" fill="#0284c7" />
        </svg>
      )
    }
    const stalks = BAMBOO_LAYOUTS[num] ?? []
    return (
      <svg
        viewBox="0 0 60 80"
        className={clsx(styles.tileSvg, isMini && styles.tileSvgMini)}
        aria-hidden
      >
        {stalks.map((s, idx) => renderBambooStalk(idx, s.x, s.y, s.h, s.color, s.tilt))}
      </svg>
    )
  }

  // 18..26: 一筒..九筒
  if (code >= 18 && code <= 26) {
    const num = code - 17
    if (num === 1) {
      return (
        <svg
          viewBox="0 0 60 80"
          className={clsx(styles.tileSvg, isMini && styles.tileSvgMini)}
          aria-hidden
        >
          <circle cx="30" cy="40" r="22" fill="#1e3a8a" />
          <circle cx="30" cy="40" r="17" fill="#fffdf7" />
          <circle cx="30" cy="40" r="14" fill="#15803d" />
          <circle cx="30" cy="40" r="7.5" fill="#dc2626" />
          <circle cx="30" cy="40" r="3" fill="#fde047" />
        </svg>
      )
    }
    const dots = DOT_LAYOUTS[num] ?? []
    const r = num >= 8 ? 6.6 : num >= 6 ? 7.6 : 8.8
    return (
      <svg
        viewBox="0 0 60 80"
        className={clsx(styles.tileSvg, isMini && styles.tileSvgMini)}
        aria-hidden
      >
        {dots.map(([cx, cy, color], idx) => (
          <g key={idx}>
            <circle cx={cx} cy={cy} r={r} fill={color} />
            <circle cx={cx} cy={cy} r={r * 0.48} fill="none" stroke="#fffdf7" strokeWidth="1.6" />
            <circle cx={cx} cy={cy} r={r * 0.2} fill="#fffdf7" />
          </g>
        ))}
      </svg>
    )
  }

  // 33: 白板
  if (code === 33) {
    return (
      <svg
        viewBox="0 0 60 80"
        className={clsx(styles.tileSvg, isMini && styles.tileSvgMini)}
        aria-hidden
      >
        <rect
          x="12"
          y="14"
          width="36"
          height="52"
          rx="4"
          fill="none"
          stroke="#1d4ed8"
          strokeWidth="3.5"
        />
        <rect
          x="17"
          y="19"
          width="26"
          height="42"
          rx="2"
          fill="none"
          stroke="#60a5fa"
          strokeWidth="1.6"
        />
      </svg>
    )
  }

  // 27..32: 东南西北中发
  const ch = HONOR_CHARS[code - 27] ?? '?'
  const fill = code === 31 ? '#dc2626' : code === 32 ? '#15803d' : '#0f172a'
  return (
    <svg
      viewBox="0 0 60 80"
      className={clsx(styles.tileSvg, isMini && styles.tileSvgMini)}
      aria-hidden
    >
      <text
        x="30"
        y="53"
        textAnchor="middle"
        fontSize="38"
        fontWeight="900"
        fill={fill}
        fontFamily="serif"
      >
        {ch}
      </text>
    </svg>
  )
}

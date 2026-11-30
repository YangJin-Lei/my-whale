import clsx from 'clsx'
import styles from './Doudizhu.module.css'
import { rankToLabel } from './engine.js'
import type { Card } from './types.js'

const SUIT_SYMBOLS: Record<Card['suit'], string> = {
  S: '♠',
  H: '♥',
  C: '♣',
  D: '♦',
  J: '',
}

export const PokerCardFace = ({
  card,
  size = 'lg',
  landlordMark = false,
}: {
  card: Card
  size?: 'xs' | 'sm' | 'lg'
  landlordMark?: boolean
}) => {
  const isRed = card.suit === 'H' || card.suit === 'D' || card.rank === 17
  const isJoker = card.rank === 16 || card.rank === 17
  const suitSymbol = SUIT_SYMBOLS[card.suit]
  const rankLabel = isJoker ? (card.rank === 17 ? '大' : '小') : rankToLabel(card.rank)
  const isCourt = card.rank >= 11 && card.rank <= 13
  const isAce = card.rank === 14

  if (isJoker) {
    return (
      <span
        className={clsx(
          styles.cardFaceWrap,
          size === 'xs' && styles.cardFaceXs,
          size === 'sm' && styles.cardFaceSm,
          card.rank === 17 ? styles.cardRed : styles.cardJokerBlack
        )}
      >
        <span className={styles.cornerStack}>
          <span className={styles.jokerVerticalRank}>{rankLabel}</span>
          <span className={styles.jokerVerticalRank}>王</span>
        </span>
        {size === 'lg' ? (
          <svg viewBox="0 0 36 44" className={styles.centerArtwork} aria-hidden>
            {card.rank === 17 ? (
              <>
                <path
                  d="M6 29 L9 14 L15 21 L18 11 L21 21 L27 14 L30 29 Z"
                  fill="#dc2626"
                  stroke="#f59e0b"
                  strokeWidth="1.5"
                />
                <rect x="7" y="31" width="22" height="3.5" rx="1.5" fill="#f59e0b" />
                <circle cx="18" cy="9" r="2.2" fill="#f59e0b" />
              </>
            ) : (
              <>
                <path
                  d="M18 10 L21.2 19 L30 19.5 L23 25.2 L25.5 34 L18 29 L10.5 34 L13 25.2 L6 19.5 L14.8 19 Z"
                  fill="#312e81"
                  stroke="#64748b"
                  strokeWidth="1.3"
                />
                <circle cx="18" cy="22.5" r="3" fill="#e2e8f0" />
              </>
            )}
          </svg>
        ) : null}
        {landlordMark && size === 'lg' ? (
          <span className={styles.landlordCornerMark}>主</span>
        ) : null}
      </span>
    )
  }

  return (
    <span
      className={clsx(
        styles.cardFaceWrap,
        size === 'xs' && styles.cardFaceXs,
        size === 'sm' && styles.cardFaceSm,
        isRed ? styles.cardRed : styles.cardBlack
      )}
    >
      <span className={styles.cornerStack}>
        <span className={styles.cardRank}>{rankLabel}</span>
        <span className={styles.cardSuit}>{suitSymbol}</span>
      </span>

      {size === 'lg' ? (
        isCourt ? (
          <span className={styles.courtCenterFrame}>
            <span className={styles.courtCenterGlyph}>{suitSymbol}</span>
            <span className={styles.courtCenterRank}>{rankLabel}</span>
          </span>
        ) : (
          <span className={clsx(styles.centerPip, isAce && styles.centerPipAce)}>{suitSymbol}</span>
        )
      ) : null}

      {landlordMark && size === 'lg' ? <span className={styles.landlordCornerMark}>主</span> : null}
    </span>
  )
}

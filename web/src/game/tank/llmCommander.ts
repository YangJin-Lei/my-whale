import { streamMessage } from '../../services/api/client.js'
import { getActiveApiKey, type Locale } from '../../services/settings.js'
import type { GameOpponent } from '../types.js'
import { posToCell } from './engine.js'
import type { TankLlmOrder, TankLlmTactic, TankMatchState, TankWorldState } from './types.js'

const VALID_TACTICS = new Set<TankLlmTactic>([
  'rush',
  'flank',
  'ricochet',
  'pickup',
  'ambush',
  'kite',
])

const TACTIC_LABELS_ZH: Record<TankLlmTactic, string> = {
  rush: '强攻突进',
  flank: '侧翼包抄',
  ricochet: '跳弹狙击',
  pickup: '抢夺道具',
  ambush: '路口伏击',
  kite: '拉扯风筝',
}

const TACTIC_LABELS_EN: Record<TankLlmTactic, string> = {
  rush: 'Rush',
  flank: 'Flank',
  ricochet: 'Ricochet',
  pickup: 'Pickup',
  ambush: 'Ambush',
  kite: 'Kite',
}

export const formatTankTacticLabel = (tactic: TankLlmTactic, locale: Locale): string =>
  locale === 'zh-CN' ? TACTIC_LABELS_ZH[tactic] : TACTIC_LABELS_EN[tactic]

type RawOrderJson = {
  tactic?: unknown
  aggression?: unknown
  targetCell?: unknown
  speech?: unknown
  thoughtSummary?: unknown
}

const parseOrderJson = (
  raw: string,
  cols: number,
  rows: number,
  locale: Locale
): TankLlmOrder | null => {
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first === -1 || last <= first) {
    return null
  }
  try {
    const parsed = JSON.parse(cleaned.slice(first, last + 1)) as RawOrderJson
    const tactic: TankLlmTactic =
      typeof parsed.tactic === 'string' && VALID_TACTICS.has(parsed.tactic as TankLlmTactic)
        ? (parsed.tactic as TankLlmTactic)
        : 'flank'
    const aggression =
      typeof parsed.aggression === 'number' && Number.isFinite(parsed.aggression)
        ? Math.max(0, Math.min(1, parsed.aggression))
        : 0.65
    let targetCell: { col: number; row: number } | null = null
    if (typeof parsed.targetCell === 'object' && parsed.targetCell !== null) {
      const cellObj = parsed.targetCell as { col?: unknown; row?: unknown }
      if (
        typeof cellObj.col === 'number' &&
        typeof cellObj.row === 'number' &&
        Number.isInteger(cellObj.col) &&
        Number.isInteger(cellObj.row) &&
        cellObj.col >= 0 &&
        cellObj.col < cols &&
        cellObj.row >= 0 &&
        cellObj.row < rows
      ) {
        targetCell = { col: cellObj.col, row: cellObj.row }
      }
    }
    const speech =
      typeof parsed.speech === 'string' && parsed.speech.trim()
        ? parsed.speech.replace(/\s+/g, ' ').trim().slice(0, 80)
        : formatTankTacticLabel(tactic, locale)
    const thoughtSummary =
      typeof parsed.thoughtSummary === 'string' && parsed.thoughtSummary.trim()
        ? parsed.thoughtSummary.replace(/\s+/g, ' ').trim().slice(0, 140)
        : `${formatTankTacticLabel(tactic, locale)}`

    return {
      tactic,
      aggression,
      targetCell,
      speech,
      thoughtSummary,
      issuedAt: Date.now(),
    }
  } catch {
    return null
  }
}

export type TankLlmTriggerReason =
  | 'round_start'
  | 'powerup_spawned'
  | 'tactical_replan'
  | 'manual'
  | 'round_end'

export const requestTankLlmOrder = async ({
  world,
  match,
  opponent,
  triggerReason,
  roundOutcome,
  signal,
  thinking,
  locale,
  onThinkingUpdate,
}: {
  world: TankWorldState
  match: TankMatchState
  opponent: GameOpponent
  triggerReason: TankLlmTriggerReason
  roundOutcome?: 'player' | 'ai' | 'draw'
  signal: AbortSignal
  thinking: boolean
  locale: Locale
  onThinkingUpdate?: (snippet: string) => void
}): Promise<TankLlmOrder | null> => {
  const apiKey = getActiveApiKey()
  if (!apiKey) {
    return null
  }

  const aiCell = posToCell(world.ai.x, world.ai.y, world.cols, world.rows)
  const playerCell = posToCell(world.player.x, world.player.y, world.cols, world.rows)
  const manhattan = Math.abs(aiCell.col - playerCell.col) + Math.abs(aiCell.row - playerCell.row)
  const powerUpsDesc =
    world.powerUps.length > 0
      ? world.powerUps.map((p) => `${p.kind}@(${p.col},${p.row})`).join(', ')
      : 'none'
  const playerBullets = world.bullets.filter((b) => b.owner === 'player').length
  const aiBullets = world.bullets.filter((b) => b.owner === 'ai').length

  const systemPrompt =
    locale === 'zh-CN'
      ? `${opponent.systemPrompt}\n你正在「坦克动荡」迷宫跳弹对战中担任 AI 坦克战术指挥官（底层 60fps 避弹与 A* 机动会自动执行，你要下达即时战术指令与简短嚣张台词）。请只输出纯 JSON：{"tactic":"rush|flank|ricochet|pickup|ambush|kite","aggression":0.0~1.0,"targetCell":{"col":整数,"row":整数}|null,"thoughtSummary":"25字内战术判断","speech":"20字内口语气泡"}。`
      : `${opponent.systemPrompt}\nYou are the tactical commander for the AI tank in Tank Trouble (60fps bullet dodging runs automatically). Reply with pure JSON only: {"tactic":"rush|flank|ricochet|pickup|ambush|kite","aggression":0.0~1.0,"targetCell":{"col":int,"row":int}|null,"thoughtSummary":"brief tactical note","speech":"short witty banter under 15 words"}.`

  const userPrompt = [
    `Grid: ${world.cols}x${world.rows}, Round: ${match.round}/${match.targetWins * 2 - 1}, Score You ${match.playerScore} : AI ${match.aiScore}`,
    `Trigger: ${triggerReason}${roundOutcome ? ` (${roundOutcome})` : ''}`,
    `AI cell: (${aiCell.col},${aiCell.row}) shield=${world.ai.shield} triple=${world.ai.tripleShot} speed=${world.ai.speedBoostTimer > 0}`,
    `Player cell: (${playerCell.col},${playerCell.row}) shield=${world.player.shield}, distance=${manhattan}`,
    `PowerUps: ${powerUpsDesc} | Active bullets: player=${playerBullets}, ai=${aiBullets}`,
    `Pick best tactic & optional targetCell inside 0..${world.cols - 1}, 0..${world.rows - 1}.`,
  ].join('\n')

  const timeoutCtrl = new AbortController()
  const onParentAbort = () => timeoutCtrl.abort()
  signal.addEventListener('abort', onParentAbort, { once: true })
  const timer = window.setTimeout(() => timeoutCtrl.abort(), 14_000)

  let rawText = ''
  let rawThinking = ''
  let lastEmit = 0

  try {
    const events = streamMessage(
      apiKey,
      {
        model: 'deepseek-flash',
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        thinking: { type: thinking ? 'enabled' : 'disabled' },
        safety_check: { level: 'high' },
      },
      timeoutCtrl.signal
    )

    for await (const ev of events) {
      if (timeoutCtrl.signal.aborted) {
        break
      }
      if (ev.type !== 'content_block_delta') {
        continue
      }
      if (ev.delta.type === 'text_delta') {
        rawText += ev.delta.text
      } else if (ev.delta.type === 'thinking_delta') {
        rawThinking += ev.delta.thinking
        const now = Date.now()
        if (onThinkingUpdate && now - lastEmit >= 360) {
          lastEmit = now
          onThinkingUpdate(rawThinking.replace(/\s+/g, ' ').trim().slice(0, 220))
        }
      }
    }

    return parseOrderJson(rawText, world.cols, world.rows, locale)
  } catch {
    return null
  } finally {
    window.clearTimeout(timer)
    signal.removeEventListener('abort', onParentAbort)
  }
}

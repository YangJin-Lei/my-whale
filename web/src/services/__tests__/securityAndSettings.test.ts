import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('audit regression guards', () => {
  beforeEach(() => {
    vi.resetModules()
    const mem = new Map<string, string>()
    vi.stubGlobal('__API_ORIGIN__', 'https://api.deepseek.com')
    vi.stubGlobal('window', {
      matchMedia: () => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
      localStorage: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => {
          mem.set(k, v)
        },
        removeItem: (k: string) => {
          mem.delete(k)
        },
      },
    })
  })

  it('normalizes invalid compactionLevel in localStorage to light', async () => {
    window.localStorage.setItem('chat-demo:compaction-level', 'invalid-garbage')
    const { useSettings } = await import('../settings.js')
    expect(useSettings.getState().compactionLevel).toBe('light')
  })

  it('enables hideThinkingTrace on all hidden-information games', async () => {
    const { doudizhuGame } = await import('../../game/doudizhu/index.js')
    const { mahjongGame } = await import('../../game/mahjong/index.js')
    const { werewolfGame } = await import('../../game/werewolf/index.js')
    const { drawGuessGame } = await import('../../game/drawguess/index.js')
    expect(doudizhuGame.hideThinkingTrace).toBe(true)
    expect(mahjongGame.hideThinkingTrace).toBe(true)
    expect(werewolfGame.hideThinkingTrace).toBe(true)
    expect(drawGuessGame.hideThinkingTrace).toBe(true)
  })

  it('allows memory auto-extract when custom API is configured without official key', async () => {
    const settingsMod = await import('../settings.js')
    settingsMod.setApiProvider('custom')
    settingsMod.setCustomApiConfig({
      url: 'https://example.com/v1',
      apiKey: 'sk-custom-test',
      model: 'gpt-4o-mini',
      protocol: 'openai',
    })
    expect(settingsMod.hasConfiguredActiveApi()).toBe(true)
  })
})

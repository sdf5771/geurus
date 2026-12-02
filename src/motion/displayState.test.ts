import { describe, expect, it } from 'vitest'
import type { AgentSnapshot, AgentStatus } from '../../shared/ipc'
import {
  CRASHED_UNCONFIRMED_HOLD_MS,
  SLEEPY_AFTER_IDLE_MS,
  classifyAgent,
  createAttentionTracker,
  topDisplayState,
} from './displayState'

function agent(agentId: string, status: AgentStatus, currentTool: string | null = null): AgentSnapshot {
  return {
    projectId: 'p',
    projectName: 'p',
    sessionId: 's',
    agentId,
    toolUseId: null,
    agentType: null,
    description: null,
    spawnDepth: null,
    status,
    currentTool,
  }
}

describe('classifyAgent', () => {
  it('상태별 매핑 — blocked는 데이터에서 나오지 않는다', () => {
    expect(classifyAgent(agent('a', 'abnormal'))).toBe('crashed')
    expect(classifyAgent(agent('a', 'completed'))).toBe('done')
    expect(classifyAgent(agent('a', 'async_launched'))).toBe('working')
    expect(classifyAgent(agent('a', 'unknown'))).toBe('working')
    expect(classifyAgent(agent('a', 'async_launched', 'Bash'))).toBe('tool')
  })
})

describe('topDisplayState — blocked > crashed > done > working > idle', () => {
  it('빈 목록은 idle', () => {
    expect(topDisplayState([])).toBe('idle')
  })

  it.each([
    [['working', 'done', 'idle'], 'done'],
    [['done', 'crashed', 'working'], 'crashed'],
    [['crashed', 'blocked'], 'blocked'],
    [['idle', 'working'], 'working'],
    [['working', 'tool', 'working'], 'tool'],
    [['sleepy'], 'sleepy'],
  ] as const)('%j → %s', (states, expected) => {
    expect(topDisplayState(states)).toBe(expected)
  })

  it('입력 순서와 무관하다', () => {
    const states = ['working', 'blocked', 'done', 'crashed'] as const
    expect(topDisplayState([...states].reverse())).toBe(topDisplayState(states))
  })
})

describe('createAttentionTracker — 미확인 판정', () => {
  it('첫 스냅샷에서 이미 종료된 에이전트는 확인된 기록으로 본다', () => {
    const t = createAttentionTracker(null)
    expect(t.update([agent('old', 'completed'), agent('bad', 'abnormal')], 0)).toEqual([])
    expect(topDisplayState(t.update([agent('old', 'completed'), agent('bad', 'abnormal')], 10))).toBe('idle')
  })

  it('이후 종료로 바뀐 done은 confirmDone 전까지 미확인', () => {
    const t = createAttentionTracker(null)
    t.update([agent('a', 'async_launched'), agent('b', 'async_launched')], 0)
    const states = t.update([agent('a', 'completed'), agent('b', 'async_launched')], 10)
    expect(topDisplayState(states)).toBe('done')
    t.confirmDone()
    expect(topDisplayState(t.update([agent('a', 'completed'), agent('b', 'async_launched')], 20))).toBe('working')
  })

  it('crashed는 hold 시간 경계에서 확인 처리된다', () => {
    const t = createAttentionTracker(1000)
    t.update([agent('a', 'async_launched')], 0)
    t.update([agent('a', 'abnormal')], 100)
    expect(t.nextExpiry()).toBe(1100)
    expect(t.update([agent('a', 'abnormal')], 1099)).toEqual(['crashed'])
    expect(t.update([agent('a', 'abnormal')], 1100)).toEqual([])
    expect(t.nextExpiry()).toBeNull()
  })

  it('hold가 미정(null)이면 crashed는 계속 유지되고 만료 예약도 없다', () => {
    const t = createAttentionTracker(null)
    t.update([agent('a', 'unknown')], 0)
    expect(t.update([agent('a', 'abnormal')], 1)).toEqual(['crashed'])
    expect(t.update([agent('a', 'abnormal')], 1e9)).toEqual(['crashed'])
    expect(t.nextExpiry()).toBeNull()
  })

  it('confirmDone은 crashed를 확인하지 않는다', () => {
    const t = createAttentionTracker(null)
    t.update([agent('a', 'unknown')], 0)
    t.update([agent('a', 'abnormal')], 1)
    t.confirmDone()
    expect(t.update([agent('a', 'abnormal')], 2)).toEqual(['crashed'])
  })

  it('같은 agentId라도 프로젝트·세션이 다르면 다른 에이전트', () => {
    const t = createAttentionTracker(null)
    const other = { ...agent('a', 'completed'), sessionId: 's2' }
    t.update([agent('a', 'completed')], 0)
    expect(t.update([agent('a', 'completed'), other], 1)).toEqual(['done'])
  })
})

describe('미정 상수', () => {
  it('정본에 값이 없어 결정 전까지 비워 둔다', () => {
    expect(SLEEPY_AFTER_IDLE_MS).toBeNull()
    expect(CRASHED_UNCONFIRMED_HOLD_MS).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import type { AgentSnapshot, AgentStatus } from '../../shared/ipc'
import {
  CRASHED_UNCONFIRMED_HOLD_MS,
  SLEEPY_AFTER_IDLE_MS,
  classifyAgent,
  createAttentionTracker,
  topDisplayState,
} from './displayState'

/** main 모니터 시작 시각(epoch ms). 종료 에이전트의 기본 endedAt은 그 뒤(앱 시작 뒤 종료) */
const START = 1_700_000_000_000
const AFTER_START = START + 1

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
    endedAt: status === 'completed' || status === 'abnormal' ? AFTER_START : null,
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
    expect(t.update([agent('old', 'completed'), agent('bad', 'abnormal')], 0, START)).toEqual([])
    expect(topDisplayState(t.update([agent('old', 'completed'), agent('bad', 'abnormal')], 10, START))).toBe('idle')
  })

  it('이후 종료로 바뀐 done은 confirmDone 전까지 미확인', () => {
    const t = createAttentionTracker(null)
    t.update([agent('a', 'async_launched'), agent('b', 'async_launched')], 0, START)
    const states = t.update([agent('a', 'completed'), agent('b', 'async_launched')], 10, START)
    expect(topDisplayState(states)).toBe('done')
    t.confirmDone()
    expect(topDisplayState(t.update([agent('a', 'completed'), agent('b', 'async_launched')], 20, START))).toBe('working')
  })

  it('crashed는 hold 시간 경계에서 확인 처리된다', () => {
    const t = createAttentionTracker(1000)
    t.update([agent('a', 'async_launched')], 0, START)
    t.update([agent('a', 'abnormal')], 100, START)
    expect(t.nextExpiry()).toBe(1100)
    expect(t.update([agent('a', 'abnormal')], 1099, START)).toEqual(['crashed'])
    expect(t.update([agent('a', 'abnormal')], 1100, START)).toEqual([])
    expect(t.nextExpiry()).toBeNull()
  })

  it('hold가 미정(null)이면 crashed는 계속 유지되고 만료 예약도 없다', () => {
    const t = createAttentionTracker(null)
    t.update([agent('a', 'unknown')], 0, START)
    expect(t.update([agent('a', 'abnormal')], 1, START)).toEqual(['crashed'])
    expect(t.update([agent('a', 'abnormal')], 1e9, START)).toEqual(['crashed'])
    expect(t.nextExpiry()).toBeNull()
  })

  it('confirmDone은 crashed를 확인하지 않는다', () => {
    const t = createAttentionTracker(null)
    t.update([agent('a', 'unknown')], 0, START)
    t.update([agent('a', 'abnormal')], 1, START)
    t.confirmDone()
    expect(t.update([agent('a', 'abnormal')], 2, START)).toEqual(['crashed'])
  })

  describe('종료 시각 — 앱 시작 뒤 종료만 새로 끝남 (N1)', () => {
    const BEFORE_START = START - 60_000
    const past = (id: string, status: 'completed' | 'abnormal') => ({ ...agent(id, status), endedAt: BEFORE_START })

    it('기준선 뒤 처음 나타난 과거 종료(endedAt < 시작)는 지난 기록 — crashed·done이 아니다', () => {
      const t = createAttentionTracker(null)
      expect(t.update([], 0, START)).toEqual([]) // 첫 스캔 완료 스냅샷: 읽기 실패로 0개
      expect(t.update([past('h1', 'completed'), past('h2', 'abnormal')], 10, START)).toEqual([])
      expect(t.update([past('h1', 'completed'), past('h2', 'abnormal')], 1e9, START)).toEqual([])
    })

    it('기준선 뒤 처음 나타나도 시작 뒤 종료(endedAt ≥ 시작)는 새로 끝남 — 짧은 에이전트 done을 놓치지 않는다', () => {
      const t = createAttentionTracker(null)
      t.update([], 0, START)
      expect(t.update([{ ...agent('quick', 'completed'), endedAt: START }], 10, START)).toEqual(['done'])
      expect(t.update([{ ...agent('quick', 'completed'), endedAt: START }, agent('bad', 'abnormal')], 20, START)).toEqual(['done', 'crashed'])
    })

    it('endedAt이 없으면 이번 실행에서 진행 중으로 본 적이 있을 때만 새로 끝남', () => {
      const t = createAttentionTracker(null)
      t.update([agent('run', 'async_launched')], 0, START)
      expect(t.update([{ ...agent('run', 'abnormal'), endedAt: null }, { ...agent('unseen', 'abnormal'), endedAt: null }], 10, START)).toEqual(['crashed'])
    })

    it('모니터 시작 시각을 모르면(null) 진행 중으로 본 적이 있는 것만 센다', () => {
      const t = createAttentionTracker(null)
      t.update([agent('run', 'unknown')], 0, null)
      expect(t.update([agent('run', 'completed'), agent('unseen', 'abnormal')], 10, null)).toEqual(['done'])
    })

    it('지난 기록으로 본 에이전트도 시작 뒤 새 종료 레코드가 오면(endedAt 갱신) 다시 판정한다', () => {
      const t = createAttentionTracker(null)
      t.update([], 0, START)
      expect(t.update([past('h2', 'abnormal')], 10, START)).toEqual([])
      expect(t.update([{ ...agent('h2', 'abnormal'), endedAt: START + 5 }], 20, START)).toEqual(['crashed'])
    })
  })

  it('같은 agentId라도 프로젝트·세션이 다르면 다른 에이전트', () => {
    const t = createAttentionTracker(null)
    const other = { ...agent('a', 'completed'), sessionId: 's2' }
    t.update([agent('a', 'completed')], 0, START)
    expect(t.update([agent('a', 'completed'), other], 1, START)).toEqual(['done'])
  })
})

describe('미정 상수', () => {
  it('정본에 값이 없어 결정 전까지 비워 둔다', () => {
    expect(SLEEPY_AFTER_IDLE_MS).toBeNull()
    expect(CRASHED_UNCONFIRMED_HOLD_MS).toBeNull()
  })
})

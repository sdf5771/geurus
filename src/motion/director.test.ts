import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSnapshot, AgentStatus } from '../../shared/ipc'
import { MOTION } from '../sprite/motion'
import { createAttentionTracker } from './displayState'
import { createGeuruDirector, parseForcedState, targetForState } from './director'
import { createMotionDriver, type MotionTarget } from './motionDriver'
import type { ResolvedFrame } from './player'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

function agent(agentId: string, status: AgentStatus, currentTool: string | null = null): AgentSnapshot {
  return {
    projectId: 'p', projectName: 'p', sessionId: 's', agentId,
    toolUseId: null, agentType: null, description: null, spawnDepth: null, status, currentTool,
  }
}

const motionTarget = (key: keyof typeof MOTION): MotionTarget => ({ kind: 'motion', key })
const total = (key: keyof typeof MOTION) => MOTION[key].frames.reduce((s, f) => s + f.ms, 0)

function recorder(options: Parameters<typeof createGeuruDirector>[0] extends infer O ? Omit<O, 'show'> : never = {}) {
  const shown: MotionTarget[] = []
  const director = createGeuruDirector({ show: (t) => shown.push(t), now: () => Date.now(), ...options })
  return { director, shown, last: () => shown[shown.length - 1] }
}

describe('targetForState', () => {
  it('상태별 모션, crashed는 정지 포즈(stand + conflict)', () => {
    expect(targetForState('blocked')).toEqual(motionTarget('blocked'))
    expect(targetForState('tool')).toEqual(motionTarget('tool'))
    expect(targetForState('sleepy')).toEqual(motionTarget('sleepy'))
    expect(targetForState('crashed')).toEqual({ kind: 'still', pose: 'stand', expr: 'conflict' })
  })
})

describe('parseForcedState — dev 강제 토글', () => {
  it('표시 상태 이름만 받는다', () => {
    expect(parseForcedState('blocked')).toBe('blocked')
    expect(parseForcedState('nope')).toBeNull()
    expect(parseForcedState(undefined)).toBeNull()
  })
})

describe('createGeuruDirector', () => {
  it('스냅샷 전(revision −1)에는 idle이고 기준선을 잡지 않는다', () => {
    const { director, last } = recorder({ tracker: createAttentionTracker(null) })
    expect(last()).toEqual(motionTarget('idle'))
    // 빈 초기 상태가 기준선이 되면, 첫 실제 스냅샷의 과거 종료 기록이 전부 미확인으로 뜬다
    director.update({ revision: 1, agents: [agent('old', 'completed'), agent('bad', 'abnormal')] })
    expect(director.state).toBe('idle')
  })

  it('우선순위 최상위 상태를 표현한다', () => {
    const { director, last } = recorder({ tracker: createAttentionTracker(null) })
    director.update({ revision: 1, agents: [agent('a', 'async_launched')] })
    expect(last()).toEqual(motionTarget('working'))
    director.update({ revision: 2, agents: [agent('a', 'async_launched', 'Bash')] })
    expect(last()).toEqual(motionTarget('tool'))
    director.update({ revision: 3, agents: [agent('a', 'abnormal'), agent('b', 'unknown')] })
    expect(director.state).toBe('crashed')
  })

  it('done이 끝나면 확인 처리되어 아래 상태로 내려간다', () => {
    const { director, last } = recorder({ tracker: createAttentionTracker(null) })
    director.update({ revision: 1, agents: [agent('a', 'async_launched'), agent('b', 'async_launched')] })
    director.update({ revision: 2, agents: [agent('a', 'completed'), agent('b', 'async_launched')] })
    expect(last()).toEqual(motionTarget('done'))
    director.handleFinished('done')
    expect(last()).toEqual(motionTarget('working'))
  })

  it('sleepy 임계가 주어지면 idle 지속 시간 경계에서 sleepy로', () => {
    const { director, last } = recorder({ tracker: createAttentionTracker(null), sleepyAfterMs: 60_000 })
    director.update({ revision: 1, agents: [] })
    vi.advanceTimersByTime(59_999)
    expect(last()).toEqual(motionTarget('idle'))
    vi.advanceTimersByTime(1)
    expect(last()).toEqual(motionTarget('sleepy'))
    // 일이 생기면 깨어나고, 다시 idle이 되면 처음부터 잰다
    director.update({ revision: 2, agents: [agent('a', 'async_launched')] })
    expect(last()).toEqual(motionTarget('working'))
    director.update({ revision: 3, agents: [] })
    expect(last()).toEqual(motionTarget('idle'))
    director.dispose()
  })

  it('sleepy 임계가 미정(null)이면 예약 타이머도 없다', () => {
    const { director } = recorder({ tracker: createAttentionTracker(null), sleepyAfterMs: null })
    director.update({ revision: 1, agents: [] })
    expect(vi.getTimerCount()).toBe(0)
    director.dispose()
  })

  it('crashed hold가 주어지면 만료 시각에 다시 판정한다', () => {
    const { director, last } = recorder({ tracker: createAttentionTracker(5_000), sleepyAfterMs: null })
    director.update({ revision: 1, agents: [agent('a', 'unknown')] })
    director.update({ revision: 2, agents: [agent('a', 'abnormal')] })
    expect(director.state).toBe('crashed')
    vi.advanceTimersByTime(4_999)
    expect(director.state).toBe('crashed')
    vi.advanceTimersByTime(1)
    expect(last()).toEqual(motionTarget('idle'))
    director.dispose()
  })

  it('강제 상태면 데이터를 무시한다', () => {
    const { director, last } = recorder({ forcedState: 'blocked' })
    director.update({ revision: 1, agents: [agent('a', 'async_launched')] })
    expect(last()).toEqual(motionTarget('blocked'))
  })

  it('시작 spawn은 상태 대상보다 먼저 요청된다', () => {
    const { shown } = recorder({ shouldSpawnOnStart: true })
    expect(shown.slice(0, 2)).toEqual([motionTarget('spawn'), motionTarget('idle')])
  })
})

describe('디렉터 + 실제 드라이버', () => {
  it('spawn → working, 완료되면 done 1회 → 남은 작업(working)으로', () => {
    const frames: ResolvedFrame[] = []
    let director: ReturnType<typeof createGeuruDirector> | null = null
    const driver = createMotionDriver({
      baseScale: 2,
      render: (f) => frames.push(f),
      onFinished: (k) => director?.handleFinished(k),
      now: () => Date.now(),
    })
    director = createGeuruDirector({
      show: (t) => driver.show(t),
      now: () => Date.now(),
      tracker: createAttentionTracker(null),
      shouldSpawnOnStart: true,
    })
    director.update({ revision: 1, agents: [agent('a', 'async_launched'), agent('b', 'async_launched')] })
    vi.advanceTimersByTime(total('spawn') - 1)
    expect(frames[frames.length - 1].scale).toBe(3)
    vi.advanceTimersByTime(1)
    expect(frames[frames.length - 1].expr).toBe('think') // working

    director.update({ revision: 2, agents: [agent('a', 'completed'), agent('b', 'async_launched')] })
    expect(frames[frames.length - 1].expr).toBe('merge')
    vi.advanceTimersByTime(total('done'))
    expect(director.state).toBe('working')
    expect(frames[frames.length - 1].expr).toBe('think')
    driver.dispose()
    director.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })
})

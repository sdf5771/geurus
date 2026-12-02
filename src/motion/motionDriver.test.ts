import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOTION } from '../sprite/motion'
import { IDLE_FRAME_INTERVAL_MS, createMotionDriver, nextWakeDelay } from './motionDriver'
import { resolveFrame, startMotion, type ResolvedFrame } from './player'

const last = <T,>(list: readonly T[]): T => list[list.length - 1]
const total = (key: keyof typeof MOTION) => MOTION[key].frames.reduce((s, f) => s + f.ms, 0)

// 순수 가짜 시계 — setTimeout·Date를 함께 가짜로 두고 명시적으로만 진행한다(실제 시간 미사용)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

function setup() {
  const frames: ResolvedFrame[] = []
  const finished: string[] = []
  const driver = createMotionDriver({
    baseScale: 2,
    render: (f) => frames.push(f),
    onFinished: (k) => finished.push(k),
    now: () => Date.now(),
  })
  return { driver, frames, finished }
}

describe('nextWakeDelay — 유휴만 프레임률 하향', () => {
  it('idle·sleepy는 최소 간격, 그 외는 프레임 경계 그대로', () => {
    expect(nextWakeDelay(startMotion('idle'))).toBe(Math.max(200, IDLE_FRAME_INTERVAL_MS))
    expect(nextWakeDelay(startMotion('sleepy'))).toBe(520)
    expect(nextWakeDelay(startMotion('working'))).toBe(90)
    expect(nextWakeDelay(startMotion('blocked'))).toBe(90)
  })

  it('하향 간격은 초당 2~4프레임 범위', () => {
    expect(1000 / IDLE_FRAME_INTERVAL_MS).toBeGreaterThanOrEqual(2)
    expect(1000 / IDLE_FRAME_INTERVAL_MS).toBeLessThanOrEqual(4)
  })
})

describe('createMotionDriver — 프레임 경계', () => {
  it('working: 90ms 직전엔 첫 프레임, 90ms에 둘째 프레임을 그린다', () => {
    const { driver, frames } = setup()
    driver.show({ kind: 'motion', key: 'working' })
    expect(frames).toHaveLength(1)
    vi.advanceTimersByTime(89)
    expect(frames).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(frames).toHaveLength(2)
    expect(frames[1]).toEqual(resolveFrame({ motion: 'working', frameIndex: 1, elapsed: 0 }, 2))
    driver.dispose()
  })

  it('working 한 바퀴 동안 프레임 수만큼 그린다(rAF 폴링 없음)', () => {
    const { driver, frames } = setup()
    driver.show({ kind: 'motion', key: 'working' })
    vi.advanceTimersByTime(total('working'))
    expect(frames).toHaveLength(MOTION.working.frames.length + 1)
    driver.dispose()
  })

  it('idle: 1초에 최대 4번만 그린다', () => {
    const { driver, frames } = setup()
    driver.show({ kind: 'motion', key: 'idle' })
    frames.length = 0
    vi.advanceTimersByTime(1000)
    expect(frames.length).toBeLessThanOrEqual(1000 / IDLE_FRAME_INTERVAL_MS)
    expect(frames.length).toBeGreaterThanOrEqual(2)
    // 첫 깨어남은 250ms — 249ms에는 아직 그리지 않는다
    driver.show({ kind: 'motion', key: 'working' })
    driver.show({ kind: 'motion', key: 'idle' })
    frames.length = 0
    vi.advanceTimersByTime(IDLE_FRAME_INTERVAL_MS - 1)
    expect(frames).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(frames).toHaveLength(1)
    driver.dispose()
  })

  it('같은 대상을 다시 show해도 재시작하지 않는다', () => {
    const { driver, frames } = setup()
    driver.show({ kind: 'motion', key: 'working' })
    vi.advanceTimersByTime(90)
    driver.show({ kind: 'motion', key: 'working' })
    expect(frames).toHaveLength(2)
    vi.advanceTimersByTime(70)
    expect(frames[2]).toEqual(resolveFrame({ motion: 'working', frameIndex: 2, elapsed: 0 }, 2))
    driver.dispose()
  })

  it('dispose 뒤에는 그리지 않는다', () => {
    const { driver, frames } = setup()
    driver.show({ kind: 'motion', key: 'working' })
    driver.dispose()
    vi.advanceTimersByTime(5000)
    expect(frames).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('1회성 모션과 전이', () => {
  it('done은 끝나는 순간 next(idle)로 전이하고 onFinished를 부른다', () => {
    const { driver, frames, finished } = setup()
    driver.show({ kind: 'motion', key: 'done' })
    vi.advanceTimersByTime(total('done') - 1)
    expect(finished).toEqual([])
    vi.advanceTimersByTime(1)
    expect(finished).toEqual(['done'])
    expect(last(frames)).toEqual(resolveFrame(startMotion('idle'), 2))
    driver.dispose()
  })

  it('1회성 재생 중 들어온 반복 대상은 끝난 뒤로 미룬다', () => {
    const { driver, frames } = setup()
    driver.show({ kind: 'motion', key: 'spawn' })
    driver.show({ kind: 'motion', key: 'working' })
    vi.advanceTimersByTime(total('spawn') - 1)
    expect(last(frames).scale).toBe(3)
    vi.advanceTimersByTime(1)
    expect(last(frames)).toEqual(resolveFrame(startMotion('working'), 2))
    driver.dispose()
  })

  it('1회성 재생 중 다른 1회성은 즉시 시작', () => {
    const { driver, frames } = setup()
    driver.show({ kind: 'motion', key: 'spawn' })
    driver.show({ kind: 'motion', key: 'done' })
    expect(last(frames)).toEqual(resolveFrame(startMotion('done'), 2))
    driver.dispose()
  })

  it('onFinished 안에서 show를 불러도 타이머 사슬이 하나다', () => {
    const frames: ResolvedFrame[] = []
    const driver = createMotionDriver({
      baseScale: 2,
      render: (f) => frames.push(f),
      onFinished: () => driver.show({ kind: 'motion', key: 'blocked' }),
      now: () => Date.now(),
    })
    driver.show({ kind: 'motion', key: 'done' })
    vi.advanceTimersByTime(total('done'))
    expect(last(frames)).toEqual(resolveFrame(startMotion('blocked'), 2))
    expect(vi.getTimerCount()).toBe(1)
    driver.dispose()
  })

  it('정지 대상(still)은 한 번 그리고 타이머를 두지 않는다', () => {
    const { driver, frames } = setup()
    driver.show({ kind: 'still', pose: 'stand', expr: 'conflict' })
    expect(frames).toEqual([{ pose: 'stand', expr: 'conflict', dx: 0, dy: 0, fx: [], scale: 2, flip: false }])
    expect(vi.getTimerCount()).toBe(0)
    driver.dispose()
  })
})

describe('동작 줄이기 (prefers-reduced-motion)', () => {
  it('켜면 정지 포즈 + 표정 한 장만, 프레임 타이머 없음', () => {
    const { driver, frames } = setup()
    driver.setReducedMotion(true)
    driver.show({ kind: 'motion', key: 'blocked' })
    expect(frames).toEqual([{ pose: 'stand', expr: 'conflict', dx: 0, dy: 0, fx: [], scale: 2, flip: false }])
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(10_000)
    expect(frames).toHaveLength(1)
    driver.dispose()
  })

  it('1회성 모션은 그리지 않고, 원래 길이 뒤에 끝남만 알린다', () => {
    const { driver, frames, finished } = setup()
    driver.setReducedMotion(true)
    driver.show({ kind: 'motion', key: 'done' })
    vi.advanceTimersByTime(total('done') - 1)
    expect(finished).toEqual([])
    expect(frames).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(finished).toEqual(['done'])
    // 후속 idle도 정지 프레임
    expect(last(frames)).toMatchObject({ expr: 'idle', dx: 0, dy: 0 })
    expect(vi.getTimerCount()).toBe(0)
    driver.dispose()
  })

  it('재생 중에 켜고 끄면 정지 → 반복 모션 처음부터', () => {
    const { driver, frames } = setup()
    driver.show({ kind: 'motion', key: 'working' })
    vi.advanceTimersByTime(100)
    driver.setReducedMotion(true)
    expect(last(frames)).toMatchObject({ pose: 'stand', dx: 0, dy: 0 })
    expect(vi.getTimerCount()).toBe(0)
    driver.setReducedMotion(false)
    expect(last(frames)).toEqual(resolveFrame(startMotion('working'), 2))
    expect(vi.getTimerCount()).toBe(1)
    driver.dispose()
  })

  it('1회성 재생 중 켰다 끄면 시작부터 흐른 시간 자리에서 이어 간다', () => {
    const { driver, frames, finished } = setup()
    driver.show({ kind: 'motion', key: 'done' })
    vi.advanceTimersByTime(50)
    driver.setReducedMotion(true)
    vi.advanceTimersByTime(200) // 시작 후 250ms → done 셋째 프레임(110+90 ≤ 250 < 320)
    driver.setReducedMotion(false)
    expect(last(frames)).toEqual(resolveFrame({ motion: 'done', frameIndex: 2, elapsed: 0 }, 2))
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(total('done') - 250)
    expect(finished).toEqual(['done'])
    driver.dispose()
  })
})

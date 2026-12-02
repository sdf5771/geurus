import { describe, expect, it } from 'vitest'
import { MOTION, MOTION_KEYS } from '../sprite/motion'
import {
  advancePlayer,
  frameOf,
  msUntilNextFrame,
  resolveFrame,
  startMotion,
  stillFrame,
} from './player'

const cycleMs = (key: keyof typeof MOTION) => MOTION[key].frames.reduce((s, f) => s + f.ms, 0)

describe('advancePlayer — 프레임 유지 시간 경계', () => {
  it('ms가 차기 1ms 전에는 같은 프레임, 차는 순간 다음 프레임', () => {
    const first = MOTION.idle.frames[0].ms // 200
    const before = advancePlayer(startMotion('idle'), first - 1).state
    expect(before.frameIndex).toBe(0)
    expect(msUntilNextFrame(before)).toBe(1)
    const at = advancePlayer(before, 1).state
    expect(at.frameIndex).toBe(1)
    expect(at.elapsed).toBe(0)
  })

  it('여러 프레임을 한 번에 건너뛰어도 누적 시간이 같다 (유휴 프레임률 하향 대비)', () => {
    let stepped = startMotion('working')
    for (let t = 0; t < 1234; t += 50) stepped = advancePlayer(stepped, Math.min(50, 1234 - t)).state
    const jumped = advancePlayer(startMotion('working'), 1234).state
    expect(jumped).toEqual(stepped)
  })

  it('loop 모션은 끝에서 처음으로 돌아간다', () => {
    const { state, finished } = advancePlayer(startMotion('blocked'), cycleMs('blocked'))
    expect(state).toEqual(startMotion('blocked'))
    expect(finished).toEqual([])
  })

  it('1회성 모션은 끝나면 next로 전이하고 finished로 알린다', () => {
    const before = advancePlayer(startMotion('done'), cycleMs('done') - 1)
    expect(before.state.motion).toBe('done')
    expect(before.finished).toEqual([])
    const after = advancePlayer(before.state, 1)
    expect(after.state).toEqual(startMotion('idle'))
    expect(after.finished).toEqual(['done'])
  })

  it('afterOneShot이 next보다 우선한다', () => {
    const { state } = advancePlayer(startMotion('spawn'), cycleMs('spawn'), () => 'working')
    expect(state).toEqual(startMotion('working'))
  })

  it('dt가 0·음수·NaN이면 그대로', () => {
    const s = advancePlayer(startMotion('tool'), 10).state
    for (const dt of [0, -5, Number.NaN]) expect(advancePlayer(s, dt).state).toBe(s)
  })

  it('Infinity에도 멈추지 않는다', () => {
    expect(() => advancePlayer(startMotion('idle'), Number.POSITIVE_INFINITY)).not.toThrow()
  })
})

describe('resolveFrame', () => {
  it('프레임 한정 expr이 모션 expr보다 우선 (idle 마지막 프레임 = blink)', () => {
    const last = { motion: 'idle' as const, frameIndex: 7, elapsed: 0 }
    expect(resolveFrame(last, 2).expr).toBe('blink')
    expect(resolveFrame(startMotion('idle'), 2).expr).toBe('idle')
  })

  it('scale은 프레임 값을 그대로, 없으면 무대 기본 배율', () => {
    const scales = MOTION.spawn.frames.map((_, i) => resolveFrame({ motion: 'spawn', frameIndex: i, elapsed: 0 }, 2).scale)
    expect(scales).toEqual([1, 1, 2, 2, 3, 3, 3])
    expect(resolveFrame(startMotion('working'), 2).scale).toBe(2)
  })

  it('flip·fx·dx·dy를 프레임에서 그대로 옮긴다', () => {
    const f = resolveFrame({ motion: 'tool', frameIndex: 4, elapsed: 0 }, 2)
    expect(f).toMatchObject({ pose: 'lean', dx: 1, dy: -1, flip: true, fx: [] })
    const b = resolveFrame({ motion: 'blocked', frameIndex: 1, elapsed: 0 }, 2)
    expect(b.fx).toEqual(frameOf({ motion: 'blocked', frameIndex: 1, elapsed: 0 }).fx)
  })
})

describe('stillFrame — 동작 줄이기', () => {
  it.each(MOTION_KEYS)('%s: 이동·fx·반전·배율 변화 없이 모션 기본 표정', (key) => {
    const f = stillFrame(key, 2)
    expect(f).toMatchObject({ dx: 0, dy: 0, fx: [], flip: false, scale: 2, expr: MOTION[key].expr })
    expect(f.pose).toBe(key === 'tool' ? 'lean' : 'stand')
  })
})

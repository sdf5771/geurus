import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAgentSnapshotStore } from '../agents/agentSnapshotStore'
import { bakeAllAtlases } from '../sprite/atlas'
import { MOTION } from '../sprite/motion'
import { SoftCanvas } from './__testing__/softCanvas'
import { mountMotionStage, type MotionStageDeps } from './motionStage'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

const DPR = 2
const atlases = bakeAllAtlases(DPR, (w, h) => {
  const surface = new SoftCanvas(w, h)
  return { ctx: surface, source: surface as unknown as CanvasImageSource }
})

function pointerEvent(type: string, x: number, y: number): Event {
  return Object.assign(new Event(type), { clientX: x, clientY: y })
}

function fakeMediaQuery(matches: boolean) {
  const target = new EventTarget()
  return {
    matches,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    change(next: boolean) {
      this.matches = next
      target.dispatchEvent(Object.assign(new Event('change'), { matches: next }))
    },
  }
}

function mount(overrides: Partial<MotionStageDeps> = {}) {
  const canvas = new SoftCanvas(360 * DPR, 240 * DPR)
  const ignores: boolean[] = []
  const pointerTarget = new EventTarget()
  const leaveTarget = new EventTarget()
  const store = createAgentSnapshotStore()
  const unmount = mountMotionStage({
    ctx: canvas as unknown as CanvasRenderingContext2D,
    width: canvas.width,
    height: canvas.height,
    atlases,
    dpr: DPR,
    store,
    setIgnoreMouse: (ignore) => ignores.push(ignore),
    pointerTarget,
    leaveTarget,
    now: () => Date.now(),
    ...overrides,
  })
  /** 지금 화면에 그려진 픽셀 기준으로 CSS 점이 그루 위인가 */
  const isOnGeuru = (x: number, y: number) => {
    const box = canvas.opaqueBox()
    if (!box) return false
    const dx = x * DPR
    const dy = y * DPR
    return dx >= box.left && dx < box.right && dy >= box.top && dy < box.bottom
  }
  return { canvas, ignores, pointerTarget, leaveTarget, store, unmount, isOnGeuru }
}

describe('mountMotionStage — 클릭 통과가 움직이는 그루를 따라간다', () => {
  // idle 정점(dy −3)에서만 그루 위인 점: 1단계 정지 히트박스 top 192 → 정점 top 186
  const PARKED = { x: 180, y: 188 }

  it('커서가 가만히 있어도 그루가 커서 아래로 오면 클릭을 받고, 떠나면 통과로 돌아간다', () => {
    const { ignores, pointerTarget, unmount, isOnGeuru } = mount()
    expect(ignores).toEqual([true]) // 마운트 sync

    pointerTarget.dispatchEvent(pointerEvent('mousemove', PARKED.x, PARKED.y))
    expect(isOnGeuru(PARKED.x, PARKED.y)).toBe(false)
    expect(ignores).toEqual([true])

    // 커서는 그대로, 시간만 흐른다. 매 순간 「마지막 전송값 = 그려진 픽셀 기준 판정의 반대」여야 한다
    const seen = new Set<boolean>()
    for (let t = 0; t < 2 * MOTION.idle.frames.reduce((s, f) => s + f.ms, 0); t += 10) {
      vi.advanceTimersByTime(10)
      const isOver = isOnGeuru(PARKED.x, PARKED.y)
      seen.add(isOver)
      expect(ignores[ignores.length - 1]).toBe(!isOver)
    }
    // 정점에서 위에 있었고, 내려와서는 밖이었다 — 두 경우를 모두 지나갔다
    expect(seen).toEqual(new Set([true, false]))
    unmount()
  })

  it('해제하면 타이머·리스너가 남지 않고, 안에 있었으면 통과로 되돌린다', () => {
    const { ignores, pointerTarget, unmount, isOnGeuru } = mount()
    pointerTarget.dispatchEvent(pointerEvent('mousemove', 180, 210))
    expect(isOnGeuru(180, 210)).toBe(true)
    expect(ignores[ignores.length - 1]).toBe(false)
    unmount()
    expect(ignores[ignores.length - 1]).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    const count = ignores.length
    pointerTarget.dispatchEvent(pointerEvent('mousemove', 300, 30))
    expect(ignores).toHaveLength(count)
  })

  it('창 밖으로 나가면 통과', () => {
    const { ignores, pointerTarget, leaveTarget, unmount } = mount()
    pointerTarget.dispatchEvent(pointerEvent('mousemove', 180, 210))
    leaveTarget.dispatchEvent(new Event('mouseleave'))
    expect(ignores[ignores.length - 1]).toBe(true)
    unmount()
  })

  it('그루 위 클릭만 onGeuruClick으로 넘긴다', () => {
    const clicks: [number, number][] = []
    const { pointerTarget, unmount } = mount({ onGeuruClick: (x, y) => clicks.push([x, y]) })
    pointerTarget.dispatchEvent(pointerEvent('click', 10, 10))
    pointerTarget.dispatchEvent(pointerEvent('click', 180, 210))
    expect(clicks).toEqual([[180, 210]])
    unmount()
  })
})

describe('mountMotionStage — 동작 줄이기', () => {
  it('켜져 있으면 처음부터 정지 프레임 한 장 — 시간이 흘러도 그려진 위치가 같다', () => {
    const media = fakeMediaQuery(true)
    const { canvas, unmount } = mount({ reducedMotion: media, shouldSpawnOnStart: true })
    const first = canvas.opaqueBox()
    // spawn(×1)이 아니라 기본 배율 정지 포즈 — 1단계 정지 렌더와 같은 자리
    expect(first).toEqual({ left: 168 * DPR, top: 192 * DPR, right: 192 * DPR, bottom: 222 * DPR })
    vi.advanceTimersByTime(5_000)
    expect(canvas.opaqueBox()).toEqual(first)
    expect(vi.getTimerCount()).toBe(0)
    unmount()
  })

  it('설정을 바꾸면 바로 따른다', () => {
    const media = fakeMediaQuery(false)
    const { canvas, unmount } = mount({ reducedMotion: media, forcedState: 'working' })
    vi.advanceTimersByTime(90 + 70) // working 셋째 프레임(stretch, dy −3)
    const moving = canvas.opaqueBox()!
    media.change(true)
    const still = canvas.opaqueBox()!
    expect(still.top).toBeGreaterThan(moving.top)
    expect(vi.getTimerCount()).toBe(0)
    media.change(false)
    expect(vi.getTimerCount()).toBe(1)
    unmount()
  })
})

describe('mountMotionStage — 스토어 연결', () => {
  it('스냅샷 갱신이 그루 표정에 반영된다(think 눈 = E)', () => {
    const { canvas, store, unmount } = mount()
    const eyeColor = () => {
      // 스프라이트 (x=5, y=8)은 idle에선 W(흰자), think에선 E
      const box = canvas.opaqueBox()!
      const p = 2 * DPR
      return canvas.get(box.left + (5 - 2) * p, box.top + (8 - 1) * p)
    }
    expect(eyeColor()).toBe('#f4ecd2')
    store.setState({
      revision: 1,
      agents: [{
        projectId: 'p', projectName: 'p', sessionId: 's', agentId: 'a', toolUseId: null, agentType: null,
        description: null, spawnDepth: null, status: 'async_launched', currentTool: null,
      }],
      issues: [],
    })
    // working 둘째 프레임(stand, dy −2)까지 진행 — stand라 위 좌표 계산이 그대로 맞는다
    vi.advanceTimersByTime(90)
    expect(eyeColor()).toBe('#10182b')
    unmount()
  })
})

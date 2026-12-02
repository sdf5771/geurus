import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSnapshot, AgentSnapshotMessage, AgentStatus } from '../../shared/ipc'
import { connectAgentSnapshots, createAgentSnapshotStore } from '../agents/agentSnapshotStore'
import { bakeAllAtlases } from '../sprite/atlas'
import { MOTION } from '../sprite/motion'
import { SoftCanvas } from './__testing__/softCanvas'
import type { DisplayState } from '../motion/displayState'
import { mountMotionStage, type MotionStageDeps } from './motionStage'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

const DPR = 2
/** main 모니터 시작 시각(epoch ms) */
const START = 1_700_000_000_000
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
        description: null, spawnDepth: null, status: 'async_launched', currentTool: null, endedAt: null,
      }],
      issues: [],
      initialScanComplete: true, monitorStartedAt: START,
    })
    // working 둘째 프레임(stand, dy −2)까지 진행 — stand라 위 좌표 계산이 그대로 맞는다
    vi.advanceTimersByTime(90)
    expect(eyeColor()).toBe('#10182b')
    unmount()
  })
})

describe('mountMotionStage — 첫 전체 스캔 완료 신호(initialScanComplete)', () => {
  const agent = (agentId: string, status: AgentStatus): AgentSnapshot => ({
    projectId: 'p', projectName: 'p', sessionId: 's', agentId, toolUseId: null, agentType: null,
    description: null, spawnDepth: null, status, currentTool: null,
    endedAt: status === 'completed' || status === 'abnormal' ? START + 1 : null,
  })
  const PAST = [agent('old', 'completed'), agent('bad', 'abnormal'), agent('run', 'unknown')]
  const issue = { sourceKind: 'session', code: 'read-failed' } as const

  /** main 대신 IPC 메시지를 보내는 가짜 브리지 — 실제 스토어 구독 경로(connectAgentSnapshots)를 그대로 탄다 */
  function fakeBridge() {
    let listener: ((m: AgentSnapshotMessage) => void) | null = null
    return {
      subscribeAgentSnapshot(next: (m: AgentSnapshotMessage) => void) {
        listener = next
        return () => { listener = null }
      },
      send(message: AgentSnapshotMessage) {
        listener?.(message)
      },
    }
  }

  /**
   * 동작 줄이기로 정지 프레임만 그리게 해, 지금 그려진 얼굴을 픽셀로 읽는다.
   * 왼쪽 눈 두 칸(스프라이트 (5,8)·(5,9)) — idle·think·conflict·merge가 이 두 칸에서 모두 다르다.
   */
  function mountStill(overrides: Partial<MotionStageDeps> = {}) {
    const harness = mount({ reducedMotion: fakeMediaQuery(true), ...overrides })
    const face = () => {
      const box = harness.canvas.opaqueBox()!
      const p = 2 * DPR
      const at = (x: number, y: number) => harness.canvas.get(box.left + (x - 2) * p, box.top + (y - 1) * p)
      return `${at(5, 8)}/${at(5, 9)}`
    }
    return { ...harness, face }
  }
  /** 강제 상태로 그린 기준 얼굴 — 같은 무대·같은 판독으로 얻어 비교 기준으로 쓴다 */
  const faceOf = (state: DisplayState) => {
    const { face, unmount } = mountStill({ forcedState: state })
    const value = face()
    unmount()
    return value
  }

  it('main 실제 송신 순서: 완료 전 스냅샷으로 기준선을 잡지 않아 과거 종료가 새로 끝남으로 뜨지 않는다', () => {
    const ref = { idle: faceOf('idle'), working: faceOf('working'), crashed: faceOf('crashed'), done: faceOf('done') }
    expect(new Set(Object.values(ref)).size).toBe(4) // 판독이 네 상태를 실제로 구분한다

    const { store, face, unmount } = mountStill()
    const bridge = fakeBridge()
    const disconnect = connectAgentSnapshots(bridge, store)
    expect(store.getState().revision).toBe(-1)
    expect(face()).toBe(ref.idle)

    bridge.send({ revision: 0, agents: [], issues: [], initialScanComplete: false, monitorStartedAt: START })
    bridge.send({ revision: 1, agents: [], issues: [issue], initialScanComplete: false, monitorStartedAt: START })
    expect(face()).toBe(ref.idle)
    bridge.send({ revision: 2, agents: PAST, issues: [issue], initialScanComplete: true, monitorStartedAt: START })
    expect(store.getState()).toMatchObject({ revision: 2, initialScanComplete: true, monitorStartedAt: START })
    // 과거 completed·abnormal은 기준선(이미 지난 기록) — crashed·done이 아니라 남은 진행 중(working)
    expect(face()).toBe(ref.working)

    // 기준선 뒤 새로 비정상 종료가 생기면 crashed가 나온다
    bridge.send({ revision: 3, agents: [...PAST.slice(0, 2), agent('run', 'abnormal')], issues: [], initialScanComplete: true, monitorStartedAt: START })
    expect(face()).toBe(ref.crashed)

    disconnect()
    unmount()
  })

  it('N1 재현 순서: 첫 스캔에서 읽기 실패(0개·true) → 권한 복구로 과거 종료가 처음 나타나도 idle, 시작 뒤 종료는 그대로 잡힌다', () => {
    const ref = { idle: faceOf('idle'), crashed: faceOf('crashed'), done: faceOf('done') }
    const { store, face, unmount } = mountStill()
    const bridge = fakeBridge()
    const disconnect = connectAgentSnapshots(bridge, store)
    const denied = { sourceKind: 'parent-transcript', code: 'permission-denied' } as const
    const BEFORE_START = START - 3_600_000
    const h1 = { ...agent('h1', 'completed'), endedAt: BEFORE_START }
    const h2 = { ...agent('h2', 'abnormal'), endedAt: BEFORE_START + 1 }

    bridge.send({ revision: 0, agents: [], issues: [], initialScanComplete: false, monitorStartedAt: START })
    // 부모 JSONL chmod 000 — 첫 스캔은 시도 완료로 끝나 0개·true가 기준선이 된다
    bridge.send({ revision: 1, agents: [], issues: [denied], initialScanComplete: true, monitorStartedAt: START })
    expect(face()).toBe(ref.idle)
    // chmod 644 — 다시 스캔되며 과거 h1(completed)·h2(failed)가 기준선 뒤 처음 나타난다
    bridge.send({ revision: 2, agents: [h1, h2], issues: [], initialScanComplete: true, monitorStartedAt: START })
    expect(face()).toBe(ref.idle)
    vi.advanceTimersByTime(60_000)
    expect(face()).toBe(ref.idle)

    // 시작 뒤에 끝난 에이전트는 처음 나타나도 새로 끝남이다
    bridge.send({ revision: 3, agents: [h1, h2, agent('a1', 'completed')], issues: [], initialScanComplete: true, monitorStartedAt: START })
    expect(face()).toBe(ref.done)
    bridge.send({ revision: 4, agents: [h1, h2, agent('a1', 'completed'), agent('a2', 'abnormal')], issues: [], initialScanComplete: true, monitorStartedAt: START })
    vi.advanceTimersByTime(10_000) // 재생 중인 done 1회가 끝난 뒤
    expect(face()).toBe(ref.crashed)

    disconnect()
    unmount()
  })

  it('루트를 못 읽어 true가 끝내 오지 않으면 진행 중 기록이 와도 idle에 머문다', () => {
    const idle = faceOf('idle')
    const { store, face, unmount } = mountStill()
    const bridge = fakeBridge()
    const disconnect = connectAgentSnapshots(bridge, store)
    bridge.send({ revision: 0, agents: [], issues: [], initialScanComplete: false, monitorStartedAt: START })
    for (let r = 1; r <= 5; r += 1) {
      bridge.send({ revision: r, agents: r === 5 ? PAST : [], issues: [issue], initialScanComplete: false, monitorStartedAt: START })
      vi.advanceTimersByTime(10_000)
      expect(face()).toBe(idle)
    }
    disconnect()
    unmount()
  })

  it('재구독(cleanup → false 초기화 → main이 현재 값 재전송)에도 과거 종료가 새로 끝남으로 잡히지 않는다', () => {
    const idle = faceOf('idle')
    const { store, face, unmount } = mountStill()
    const first = fakeBridge()
    const disconnectFirst = connectAgentSnapshots(first, store)
    first.send({ revision: 0, agents: [], issues: [], initialScanComplete: false, monitorStartedAt: START })
    first.send({ revision: 2, agents: [agent('old', 'completed'), agent('bad', 'abnormal')], issues: [], initialScanComplete: true, monitorStartedAt: START })
    expect(face()).toBe(idle)
    disconnectFirst()
    expect(store.getState()).toMatchObject({ revision: -1, initialScanComplete: false, monitorStartedAt: null })
    expect(face()).toBe(idle)

    const second = fakeBridge()
    const disconnectSecond = connectAgentSnapshots(second, store)
    second.send({ revision: 2, agents: [agent('old', 'completed'), agent('bad', 'abnormal')], issues: [], initialScanComplete: true, monitorStartedAt: START })
    expect(face()).toBe(idle)
    disconnectSecond()
    unmount()
  })
})

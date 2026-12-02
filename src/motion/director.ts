import type { AgentSnapshot } from '../../shared/ipc'
import type { MotionKey } from '../sprite/motion'
import {
  CRASHED_STILL,
  MOTION_FOR_STATE,
  SLEEPY_AFTER_IDLE_MS,
  createAttentionTracker,
  isDisplayState,
  topDisplayState,
  type AttentionTracker,
  type DisplayState,
} from './displayState'
import type { MotionTarget } from './motionDriver'

export function targetForState(state: DisplayState): MotionTarget {
  const key = MOTION_FOR_STATE[state]
  return key ? { kind: 'motion', key } : { kind: 'still', ...CRASHED_STILL }
}

/** dev 전용 상태 강제 — 값이 표시 상태 이름이 아니면 무시 */
export function parseForcedState(value: unknown): DisplayState | null {
  return isDisplayState(value) ? value : null
}

export interface DirectorSnapshot {
  /** 스토어 revision. 0 미만이면 아직 스냅샷을 받지 못한 것(종료 기록 기준선을 잡지 않는다) */
  readonly revision: number
  readonly agents: readonly AgentSnapshot[]
}

export interface DirectorOptions {
  readonly show: (target: MotionTarget) => void
  readonly now?: () => number
  readonly setTimer?: (callback: () => void, ms: number) => unknown
  readonly clearTimer?: (handle: unknown) => void
  readonly tracker?: AttentionTracker
  readonly sleepyAfterMs?: number | null
  /** dev 전용 강제 상태. 있으면 데이터와 무관하게 이 상태만 표현한다 */
  readonly forcedState?: DisplayState | null
  /** 시작할 때 spawn(땅에서 자라남)을 한 번 재생 */
  readonly shouldSpawnOnStart?: boolean
}

export interface GeuruDirector {
  update(snapshot: DirectorSnapshot): void
  /** 드라이버의 1회성 모션 끝 알림을 넘긴다 */
  handleFinished(key: MotionKey): void
  readonly state: DisplayState
  dispose(): void
}

/**
 * 화면 그루 1마리의 연출 — 스냅샷 → 표시 우선순위 최상위 상태 → 재생 대상.
 * 다수 그루·말풍선·확인 UI는 M4. 여기서는 정본 3-6 우선순위와 미확인 추적만 한다.
 */
export function createGeuruDirector(options: DirectorOptions): GeuruDirector {
  const now = options.now ?? (() => performance.now())
  const setTimer = options.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms))
  const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  const tracker = options.tracker ?? createAttentionTracker()
  const sleepyAfterMs = options.sleepyAfterMs === undefined ? SLEEPY_AFTER_IDLE_MS : options.sleepyAfterMs
  const forced = options.forcedState ?? null

  let snapshot: DirectorSnapshot = { revision: -1, agents: [] }
  let state: DisplayState = forced ?? 'idle'
  let idleSince: number | null = null
  let timer: unknown = null
  let isDisposed = false

  const cancelTimer = () => {
    if (timer !== null) clearTimer(timer)
    timer = null
  }

  const evaluate = () => {
    if (isDisposed) return
    cancelTimer()
    const t = now()
    let next: DisplayState
    if (forced) {
      next = forced
    } else {
      const states = snapshot.revision >= 0 ? tracker.update(snapshot.agents, t) : []
      next = topDisplayState(states)
    }

    const wakeAt: number[] = []
    if (!forced) {
      if (next === 'idle') {
        idleSince ??= t
        if (sleepyAfterMs !== null) {
          if (t - idleSince >= sleepyAfterMs) next = 'sleepy'
          else wakeAt.push(idleSince + sleepyAfterMs)
        }
      } else {
        idleSince = null
      }
      const expiry = tracker.nextExpiry()
      if (expiry !== null) wakeAt.push(expiry)
    }

    state = next
    options.show(targetForState(next))
    if (wakeAt.length > 0) timer = setTimer(evaluate, Math.max(0, Math.min(...wakeAt) - t))
  }

  if (options.shouldSpawnOnStart) options.show({ kind: 'motion', key: 'spawn' })
  evaluate()

  return {
    update(next) {
      snapshot = next
      evaluate()
    },
    handleFinished(key) {
      if (key === 'done') tracker.confirmDone()
      evaluate()
    },
    get state() {
      return state
    },
    dispose() {
      isDisposed = true
      cancelTimer()
    },
  }
}

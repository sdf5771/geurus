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
  /** 스토어 revision. 0 미만이면 아직 스냅샷을 받지 못한 것 */
  readonly revision: number
  readonly agents: readonly AgentSnapshot[]
  /**
   * main의 첫 전체 스캔 완료 여부(shared/ipc.ts `AgentSnapshotMessage.initialScanComplete`).
   * false인 스냅샷의 agents는 시작 시점 기록의 일부일 수 있어 디렉터가 통째로 무시한다.
   */
  readonly initialScanComplete: boolean
  /**
   * main 모니터 시작 시각(epoch ms, shared/ipc.ts `AgentSnapshotMessage.monitorStartedAt`).
   * 에이전트 `endedAt`과 비교해 「앱 시작 뒤에 일어난 종료」만 새로 끝남으로 센다. 모르면 null
   */
  readonly monitorStartedAt: number | null
}

/**
 * 이 스냅샷을 표시 판정에 써도 되는가.
 * 「이미 지난 기록」 기준선은 첫 전체 스캔이 끝난 스냅샷에서만 잡아야 한다 — 그 전 스냅샷(rev 0 자리표시자,
 * issue만 바뀐 중간 스냅샷, 루트를 못 읽어 재시도 중)으로 기준선을 잡으면, 뒤이어 오는 전체 목록의
 * 과거 종료 기록이 전부 「새로 끝남」(done·crashed)으로 뜬다.
 */
export function isUsableSnapshot(snapshot: DirectorSnapshot): boolean {
  return snapshot.revision >= 0 && snapshot.initialScanComplete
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

  /** 마지막으로 받은 쓸 수 있는 스냅샷. 첫 전체 스캔 완료 전에는 null — 이때는 아무 에이전트도 표시하지 않는다(idle) */
  let snapshot: DirectorSnapshot | null = null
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
      const states = snapshot ? tracker.update(snapshot.agents, t, snapshot.monitorStartedAt) : []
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
      // 완료 전 스냅샷은 버린다. 기준선이 잡힌 뒤 오는 false(재구독 직후 스토어 초기화)도 마찬가지로,
      // 직전 완료 스냅샷 기준의 표시를 그대로 두고 main이 다시 보내는 true를 기다린다
      if (!isUsableSnapshot(next)) return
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

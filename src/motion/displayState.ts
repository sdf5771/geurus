import type { AgentSnapshot } from '../../shared/ipc'
import type { ExprKey } from '../sprite/expr'
import type { MotionKey } from '../sprite/motion'
import type { PoseKey } from '../sprite/pose'

/**
 * 화면 그루 1마리가 표현할 상태 — 정본 3-6 「상태 ↔ 표정·모션 매핑」.
 * `tool`은 working과 같은 우선순위 단계(툴 실행 중인 working), `sleepy`는 idle의 장시간 변형.
 */
export type DisplayState = 'blocked' | 'crashed' | 'done' | 'working' | 'tool' | 'idle' | 'sleepy'

export const DISPLAY_STATES = ['blocked', 'crashed', 'done', 'working', 'tool', 'idle', 'sleepy'] as const satisfies readonly DisplayState[]

/** 표시 우선순위 (정본 3-6): blocked > 비정상 종료 > done(미확인) > working > idle. 작을수록 우선 */
const PRIORITY: Readonly<Record<DisplayState, number>> = {
  blocked: 0,
  crashed: 1,
  done: 2,
  working: 3,
  tool: 3,
  idle: 4,
  sleepy: 4,
}

// ───────────── 미정 값 — 정본·디자인 원본에 없음. 임의로 정하지 않고 PM/사용자 결정을 기다린다 ─────────────

/**
 * 미정: 장시간 idle → sleepy 전환 임계(ms). 정본 3-6은 「장시간 idle」만 적고 시간이 없다.
 * `null` = 자동 전환하지 않음(dev 강제 토글로만 sleepy 확인).
 */
export const SLEEPY_AFTER_IDLE_MS: number | null = null

/**
 * 미정: 비정상 종료(crashed)의 모션. MOTION 원본에 없다.
 * 표정은 `screen-layout.html` PRIO 표(crashed → `conflict`)에 근거, 움직임은 없음(정지 포즈).
 */
export const CRASHED_STILL: { readonly pose: PoseKey; readonly expr: ExprKey } = { pose: 'stand', expr: 'conflict' }

/**
 * 미정: 미확인 비정상 종료를 언제 확인 처리할지(ms). 확인 UI(그루 클릭 등)는 M4.
 * `null` = 앱 실행 중 계속 미확인 유지(그동안 working·idle은 가려진다).
 */
export const CRASHED_UNCONFIRMED_HOLD_MS: number | null = null

// ────────────────────────────────────────────────────────────────────────────────────────────────

/** 표시 상태 → 재생할 모션. crashed는 모션이 미정이라 null(정지 포즈 `CRASHED_STILL`) */
export const MOTION_FOR_STATE: Readonly<Record<DisplayState, MotionKey | null>> = {
  blocked: 'blocked',
  crashed: null,
  done: 'done',
  working: 'working',
  tool: 'tool',
  idle: 'idle',
  sleepy: 'sleepy',
}

export function isDisplayState(value: unknown): value is DisplayState {
  return typeof value === 'string' && (DISPLAY_STATES as readonly string[]).includes(value)
}

/**
 * 에이전트 1개 → 표시 상태.
 * - `abnormal` → crashed, `completed` → done
 * - `async_launched`·`unknown`(동기 spawn은 완료 전까지 결과 레코드가 없다) → 실행 중. 미결 툴이 있으면 tool
 * - blocked(승인 대기)는 M2 스냅샷에 판정 근거가 없어 데이터로는 나오지 않는다
 */
export function classifyAgent(agent: Pick<AgentSnapshot, 'status' | 'currentTool'>): DisplayState {
  switch (agent.status) {
    case 'abnormal':
      return 'crashed'
    case 'completed':
      return 'done'
    default:
      return agent.currentTool ? 'tool' : 'working'
  }
}

/** 우선순위 최상위 상태. 같은 단계면 앞선 것을 유지(working과 tool은 tool 우선 — 움직임이 더 구체적) */
export function topDisplayState(states: Iterable<DisplayState>): DisplayState {
  let top: DisplayState | null = null
  for (const state of states) {
    if (top === null) {
      top = state
      continue
    }
    const rank = PRIORITY[state]
    const topRank = PRIORITY[top]
    if (rank < topRank || (rank === topRank && state === 'tool')) top = state
  }
  return top ?? 'idle'
}

export function agentKey(agent: Pick<AgentSnapshot, 'projectId' | 'sessionId' | 'agentId'>): string {
  return JSON.stringify([agent.projectId, agent.sessionId, agent.agentId])
}

function isTerminal(agent: Pick<AgentSnapshot, 'status'>): boolean {
  return agent.status === 'completed' || agent.status === 'abnormal'
}

/**
 * 이 종료가 앱 시작 뒤에 일어났는가.
 * - `endedAt`·`monitorStartedAt`이 둘 다 있으면 `endedAt >= monitorStartedAt` (같은 기기 벽시계끼리 비교)
 * - 어느 한쪽이 없으면(timestamp 없는 기록 — 실측 0건) 이 앱 실행 중 진행 중으로 본 적이 있을 때만 시작 뒤 종료로 본다.
 *   모르는 기록을 새로 끝남으로 세면 crashed가 영구 고정되므로, 놓치는 쪽(done 미재생)을 택한다
 */
export function endedAfterStart(
  agent: Pick<AgentSnapshot, 'endedAt'>,
  monitorStartedAt: number | null,
  seenRunning: boolean,
): boolean {
  if (agent.endedAt === null || monitorStartedAt === null) return seenRunning
  return agent.endedAt >= monitorStartedAt
}

/**
 * 「미확인」 추적. 스냅샷에는 과거 세션의 종료 에이전트가 전부 들어 있어, 그대로 우선순위를 매기면
 * done·crashed가 영원히 최상위가 된다. 그래서:
 * - **첫 스냅샷에서 이미 종료된 에이전트는 확인된 기록**으로 보고 표시에서 뺀다. 디렉터는 첫 전체 스캔 완료
 *   (`initialScanComplete === true`) 스냅샷부터만 넘기므로, 이 「첫 스냅샷」은 시작 시점 기록의 완전한 목록이다
 * - 기준선 밖이라도 **종료가 앱(main 모니터) 시작 뒤에 일어난 것만** 새로 끝남이다(`endedAfterStart`).
 *   첫 스캔에서 읽기 실패한 세션이 나중에 읽히면 과거 종료가 기준선 뒤에 처음 나타나는데(N1), 이를 지난 기록으로 가린다
 * - 새로 끝남은 미확인. done은 `confirmDone()`(done 1회 재생 끝 — MOTION `next:'idle'`)으로,
 *   crashed는 `CRASHED_UNCONFIRMED_HOLD_MS`(미정)로 확인 처리한다
 */
export interface AttentionTracker {
  /**
   * 스냅샷을 반영하고 지금 표시할 상태 목록을 돌려준다.
   * `monitorStartedAt`은 main 모니터 시작 시각(epoch ms) — `now`(표시 시계)와는 다른 시계다
   */
  update(agents: readonly AgentSnapshot[], now: number, monitorStartedAt: number | null): DisplayState[]
  /** 지금 미확인인 done을 모두 확인 처리 */
  confirmDone(): void
  /** crashed 확인 처리 시각 중 가장 이른 것 — 그때 다시 `update`해야 한다. 없으면 null */
  nextExpiry(): number | null
}

export function createAttentionTracker(crashedHoldMs: number | null = CRASHED_UNCONFIRMED_HOLD_MS): AttentionTracker {
  let baseline: Set<string> | null = null
  const confirmed = new Set<string>()
  /** 진행 중(종료 아님)으로 본 적이 있는 에이전트 — `endedAt`이 없을 때의 판정 근거 */
  const seenRunning = new Set<string>()
  /** 종료로 바뀐 것을 처음 본 시각 */
  const terminalSince = new Map<string, number>()
  let lastAgents: readonly AgentSnapshot[] = []

  return {
    update(agents, now, monitorStartedAt) {
      lastAgents = agents
      if (!baseline) baseline = new Set(agents.filter(isTerminal).map(agentKey))
      const states: DisplayState[] = []
      for (const agent of agents) {
        const key = agentKey(agent)
        if (!isTerminal(agent)) {
          terminalSince.delete(key)
          seenRunning.add(key)
          states.push(classifyAgent(agent))
          continue
        }
        if (baseline.has(key) || confirmed.has(key)) continue
        // 앱 시작 전에 끝난 기록 — 늦게 읽혀 처음 나타나도 표시하지 않는다(N1). 확인 집합에 넣지 않아
        // 나중에 같은 에이전트의 새 종료 레코드(endedAt 갱신)가 오면 다시 판정한다
        if (!endedAfterStart(agent, monitorStartedAt, seenRunning.has(key))) {
          terminalSince.delete(key)
          continue
        }
        if (!terminalSince.has(key)) terminalSince.set(key, now)
        const state = classifyAgent(agent)
        if (state === 'crashed' && crashedHoldMs !== null && now - terminalSince.get(key)! >= crashedHoldMs) {
          confirmed.add(key)
          continue
        }
        states.push(state)
      }
      return states
    },
    confirmDone() {
      for (const agent of lastAgents) {
        const key = agentKey(agent)
        if (agent.status === 'completed' && terminalSince.has(key)) confirmed.add(key)
      }
    },
    nextExpiry() {
      if (crashedHoldMs === null) return null
      let earliest: number | null = null
      for (const agent of lastAgents) {
        const key = agentKey(agent)
        const since = terminalSince.get(key)
        if (agent.status !== 'abnormal' || since === undefined || confirmed.has(key)) continue
        const at = since + crashedHoldMs
        if (earliest === null || at < earliest) earliest = at
      }
      return earliest
    },
  }
}

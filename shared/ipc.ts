/**
 * main ↔ preload ↔ renderer IPC 계약 (1단계 오버레이 셸).
 * backend(electron/**)와 frontend(src/**)가 함께 import한다. 변경 시 양쪽 합의 필요.
 */

export const IPC = {
  /** renderer → main (send). payload: boolean. true=클릭 통과(forward), false=클릭 받음 */
  overlaySetIgnoreMouse: 'overlay:set-ignore-mouse',
  agentSnapshotRequest: 'agents:snapshot-request',
  agentSnapshot: 'agents:snapshot',
} as const

export type AgentStatus = 'async_launched' | 'completed' | 'abnormal' | 'unknown'

export interface AgentSnapshot {
  projectId: string
  projectName: string
  sessionId: string
  agentId: string
  toolUseId: string | null
  agentType: string | null
  description: string | null
  spawnDepth: number | null
  status: AgentStatus
  /** 가장 나중에 기록된 미결 tool_use 이름. 복수 툴 중 대표값일 수 있다. */
  currentTool: string | null
}

export interface MonitorIssue {
  sourceKind: 'projects' | 'session' | 'meta' | 'agent-transcript' | 'parent-transcript'
  code: 'permission-denied' | 'read-failed' | 'invalid-json' | 'invalid-record' | 'missing-cwd'
  agentKey?: string
}

export interface AgentSnapshotMessage {
  revision: number
  agents: AgentSnapshot[]
  issues: MonitorIssue[]
}

/** preload가 `window.geurus`로 노출하는 렌더러 API */
export interface GeurusApi {
  /**
   * 오버레이 창의 마우스 이벤트 무시 여부를 바꾼다.
   * - `true`: 클릭은 아래 앱으로 통과, mousemove는 렌더러로 계속 전달(forward)
   * - `false`: 창이 클릭을 받는다 (커서가 그루 히트박스 안에 있을 때)
   */
  setIgnoreMouseEvents(ignore: boolean): void
  /** 전체 스냅샷 수신. 반환 함수는 이 구독의 리스너만 해제한다. */
  subscribeAgentSnapshot(listener: (snapshot: AgentSnapshotMessage) => void): () => void
}

declare global {
  interface Window {
    /** preload가 없는 환경(일반 브라우저로 dev 서버를 연 경우 등)에서는 undefined */
    geurus?: GeurusApi
  }
}

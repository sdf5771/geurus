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
  /**
   * 첫 전체 스캔이 끝났는가. true인 스냅샷의 agents가 「앱 시작 시점에 이미 있던 기록」의 완전한 목록이다.
   * - true 조건: projects 루트를 읽어 찾은 모든 세션을 한 번씩 스캔(meta·부모 JSONL·자식 JSONL 결합)한 뒤.
   *   개별 파일 읽기 실패(issue로 보고)가 있어도 그 세션은 「시도 완료」로 보고 true가 된다.
   * - false: 첫 스캔 전 자리표시자(revision 0), 스캔 도중 issue만 바뀐 중간 스냅샷,
   *   projects 루트를 읽지 못해 재시도 중인 동안(루트가 없거나 권한 없음).
   * - 한 번 true가 되면 main 프로세스 수명 동안 다시 false가 되지 않는다. false→true 전환은
   *   agents·issues가 같아도 새 revision으로 보낸다. 앱을 다시 켜면 false부터 시작한다.
   */
  initialScanComplete: boolean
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

import { createStore, type StoreApi } from 'zustand/vanilla'
import type { AgentSnapshot, AgentSnapshotMessage, GeurusApi, MonitorIssue } from '../../shared/ipc'

export interface AgentSnapshotState {
  revision: number
  agents: AgentSnapshot[]
  issues: MonitorIssue[]
  /** main의 첫 전체 스캔 완료 여부(shared/ipc.ts 계약). false인 동안 agents는 시작 시점 기록의 일부일 수 있다. */
  initialScanComplete: boolean
  /** main 모니터 시작 시각(epoch ms, shared/ipc.ts 계약 v2.2). 스냅샷을 받기 전에는 null */
  monitorStartedAt: number | null
}

const EMPTY_SNAPSHOT: AgentSnapshotState = { revision: -1, agents: [], issues: [], initialScanComplete: false, monitorStartedAt: null }

export const agentSnapshotStore = createAgentSnapshotStore()

export function createAgentSnapshotStore() {
  return createStore<AgentSnapshotState>()(() => ({ ...EMPTY_SNAPSHOT }))
}

/** 프로젝트, 세션, 에이전트 ID를 각각 보존해 충돌 없는 식별에 사용한다. */
export function agentIdentity(agent: AgentSnapshot): readonly [string, string, string] {
  return [agent.projectId, agent.sessionId, agent.agentId]
}

/** 구독 한 번의 수명주기. StrictMode 재구독 때 revision과 기존 데이터를 초기화한다. */
export function connectAgentSnapshots(
  bridge: Pick<GeurusApi, 'subscribeAgentSnapshot'> | undefined,
  store: StoreApi<AgentSnapshotState> = agentSnapshotStore,
): () => void {
  store.setState({ ...EMPTY_SNAPSHOT })
  if (!bridge) return () => undefined

  let isActive = true
  const receive = (snapshot: AgentSnapshotMessage) => {
    if (!isActive || snapshot.revision <= store.getState().revision) return
    store.setState({
      revision: snapshot.revision,
      agents: snapshot.agents,
      issues: snapshot.issues,
      initialScanComplete: snapshot.initialScanComplete,
      monitorStartedAt: snapshot.monitorStartedAt,
    })
  }
  const unsubscribe = bridge.subscribeAgentSnapshot(receive)

  return () => {
    isActive = false
    unsubscribe()
    store.setState({ ...EMPTY_SNAPSHOT })
  }
}

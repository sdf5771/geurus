import { useEffect } from 'react'
import { connectAgentSnapshots } from './agentSnapshotStore'

/** 데이터 구독만 연결한다. 에이전트 화면과 스프라이트 동작은 후속 단계에서 결정한다. */
export function AgentSnapshotConnection() {
  useEffect(() => connectAgentSnapshots(window.geurus), [])
  return null
}

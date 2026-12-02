import { describe, expect, it, vi } from 'vitest'
import type { AgentSnapshotMessage } from '../../shared/ipc'
import {
  agentIdentity,
  connectAgentSnapshots,
  createAgentSnapshotStore,
} from './agentSnapshotStore'

const agent = {
  projectId: 'project-1',
  projectName: 'geurus',
  sessionId: 'session-1',
  agentId: 'agent-1',
  toolUseId: 'tool-1',
  agentType: 'frontend',
  description: '렌더러 작업',
  spawnDepth: 1,
  status: 'async_launched',
  currentTool: null,
  endedAt: null,
} as const

function snapshot(revision: number): AgentSnapshotMessage {
  return { revision, agents: [{ ...agent }], issues: [], initialScanComplete: true, monitorStartedAt: 1 }
}

describe('agent snapshot subscription', () => {
  it('전체 스냅샷을 저장하고 오래된 revision은 무시하며 식별 튜플을 보존한다', () => {
    const store = createAgentSnapshotStore()
    let receive: (value: AgentSnapshotMessage) => void = () => undefined
    const unsubscribe = vi.fn()
    const cleanup = connectAgentSnapshots(
      { subscribeAgentSnapshot: (listener) => ((receive = listener), unsubscribe) },
      store,
    )

    receive(snapshot(2))
    receive({ revision: 1, agents: [], issues: [], initialScanComplete: true, monitorStartedAt: 1 })
    receive({ revision: 2, agents: [], issues: [], initialScanComplete: true, monitorStartedAt: 1 })
    expect(store.getState().revision).toBe(2)
    expect(store.getState().agents).toEqual([{ ...agent }])
    expect(agentIdentity(store.getState().agents[0])).toEqual([
      'project-1',
      'session-1',
      'agent-1',
    ])

    cleanup()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    expect(store.getState()).toEqual({ revision: -1, agents: [], issues: [], initialScanComplete: false, monitorStartedAt: null })
  })

  it('첫 전체 스캔 완료 여부를 그대로 전달한다', () => {
    const store = createAgentSnapshotStore()
    let receive: (value: AgentSnapshotMessage) => void = () => undefined
    const cleanup = connectAgentSnapshots({ subscribeAgentSnapshot: (listener) => ((receive = listener), () => undefined) }, store)
    expect(store.getState().initialScanComplete).toBe(false)
    receive({ revision: 0, agents: [], issues: [], initialScanComplete: false, monitorStartedAt: 1 })
    expect(store.getState()).toMatchObject({ revision: 0, initialScanComplete: false, monitorStartedAt: 1 })
    receive({ revision: 2, agents: [{ ...agent }], issues: [], initialScanComplete: true, monitorStartedAt: 1 })
    expect(store.getState()).toMatchObject({ revision: 2, initialScanComplete: true, monitorStartedAt: 1 })
    cleanup()
    expect(store.getState().initialScanComplete).toBe(false)
  })

  it('StrictMode의 mount-cleanup-mount에서 재구독하며 이전 콜백을 차단한다', () => {
    const store = createAgentSnapshotStore()
    const listeners: Array<(value: AgentSnapshotMessage) => void> = []
    const unsubscribes = [vi.fn(), vi.fn()]
    const bridge = {
      subscribeAgentSnapshot: (listener: (value: AgentSnapshotMessage) => void) => {
        listeners.push(listener)
        return unsubscribes[listeners.length - 1]
      },
    }

    const firstCleanup = connectAgentSnapshots(bridge, store)
    listeners[0](snapshot(10))
    firstCleanup()
    const secondCleanup = connectAgentSnapshots(bridge, store)
    expect(store.getState().revision).toBe(-1)
    listeners[0](snapshot(11))
    expect(store.getState().revision).toBe(-1)
    listeners[1](snapshot(1))
    expect(store.getState().revision).toBe(1)
    expect(unsubscribes[0]).toHaveBeenCalledTimes(1)
    secondCleanup()
    expect(unsubscribes[1]).toHaveBeenCalledTimes(1)
  })

  it('브리지가 없는 일반 브라우저에서 빈 상태를 유지한다', () => {
    const store = createAgentSnapshotStore()
    store.setState(snapshot(3))
    const cleanup = connectAgentSnapshots(undefined, store)
    expect(store.getState()).toEqual({ revision: -1, agents: [], issues: [], initialScanComplete: false, monitorStartedAt: null })
    expect(cleanup).not.toThrow()
  })
})

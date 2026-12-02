import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC, type AgentSnapshotMessage, type GeurusApi } from '../shared/ipc'

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  on: vi.fn(),
  send: vi.fn(),
  removeListener: vi.fn(),
}))

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: { on: electron.on, send: electron.send, removeListener: electron.removeListener },
}))

describe('preload 에이전트 IPC 경계', () => {
  beforeEach(() => vi.clearAllMocks())

  it('계약된 API만 노출하고 스냅샷 요청·수신·개별 해제를 연결한다', async () => {
    vi.resetModules()
    await import('./preload')
    expect(electron.exposeInMainWorld).toHaveBeenCalledTimes(1)
    const [name, api] = electron.exposeInMainWorld.mock.calls[0] as [string, GeurusApi]
    expect(name).toBe('geurus')
    expect(Object.keys(api).sort()).toEqual(['setIgnoreMouseEvents', 'subscribeAgentSnapshot'])

    const first = vi.fn()
    const second = vi.fn()
    const stopFirst = api.subscribeAgentSnapshot(first)
    const stopSecond = api.subscribeAgentSnapshot(second)
    expect(electron.on).toHaveBeenCalledTimes(2)
    expect(electron.send.mock.calls).toEqual([
      [IPC.agentSnapshotRequest],
      [IPC.agentSnapshotRequest],
    ])
    const wrappedFirst = electron.on.mock.calls[0]?.[1] as (_event: unknown, snapshot: AgentSnapshotMessage) => void
    const wrappedSecond = electron.on.mock.calls[1]?.[1] as (_event: unknown, snapshot: AgentSnapshotMessage) => void
    const payload: AgentSnapshotMessage = { revision: 1, agents: [], issues: [], initialScanComplete: true, monitorStartedAt: 1 }
    wrappedFirst({ sender: 'unexposed-event' }, payload)
    wrappedSecond({ sender: 'unexposed-event' }, payload)
    expect(first).toHaveBeenCalledWith(payload)
    expect(second).toHaveBeenCalledWith(payload)
    expect(first.mock.calls[0]).toHaveLength(1)

    stopFirst()
    expect(electron.removeListener).toHaveBeenCalledWith(IPC.agentSnapshot, wrappedFirst)
    expect(electron.removeListener).not.toHaveBeenCalledWith(IPC.agentSnapshot, wrappedSecond)
    stopSecond()
    expect(electron.removeListener).toHaveBeenCalledWith(IPC.agentSnapshot, wrappedSecond)
  })
})

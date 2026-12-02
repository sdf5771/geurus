import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type AgentSnapshotMessage, type GeurusApi } from '../shared/ipc'

// 렌더러에는 계약된 함수만 노출한다. ipcRenderer 자체는 넘기지 않는다.
const api: GeurusApi = {
  setIgnoreMouseEvents: (ignore: boolean) => ipcRenderer.send(IPC.overlaySetIgnoreMouse, ignore),
  subscribeAgentSnapshot: (listener) => {
    if (typeof listener !== 'function') return () => undefined
    const wrapper = (_event: Electron.IpcRendererEvent, snapshot: AgentSnapshotMessage) => {
      listener(snapshot)
    }
    ipcRenderer.on(IPC.agentSnapshot, wrapper)
    ipcRenderer.send(IPC.agentSnapshotRequest)
    return () => ipcRenderer.removeListener(IPC.agentSnapshot, wrapper)
  },
}

contextBridge.exposeInMainWorld('geurus', api)

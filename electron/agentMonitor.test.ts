import { appendFile, mkdtemp, mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AgentMonitor } from './agentMonitor'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('AgentMonitor', () => {
  async function until(predicate: () => boolean): Promise<void> {
    const deadline = Date.now() + 5000
    while (!predicate()) {
      if (Date.now() > deadline) throw new Error('watcher timeout')
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
  }

  it('meta와 부모 완료 신호를 결합하고 cwd를 프로젝트 키로 쓴다', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
    dirs.push(root)
    const project = path.join(root, 'encoded-name')
    const subagents = path.join(project, 'session-1', 'subagents')
    await mkdir(subagents, { recursive: true })
    await writeFile(path.join(subagents, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'backend', description: 'task', toolUseId: 'toolu_1', spawnDepth: 1 }))
    const parent = [
      { cwd: '/tmp/actual-project', type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Agent', id: 'toolu_1', input: { subagent_type: 'backend' } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1' }] }, toolUseResult: { agentId: 'a1', status: 'async_launched' } },
      { type: 'user', message: { content: '<task-notification><task-id>a1</task-id><status>completed</status></task-notification>' } },
    ]
    await writeFile(path.join(project, 'session-1.jsonl'), parent.map((record) => JSON.stringify(record)).join('\n') + '\n')
    await writeFile(path.join(subagents, 'agent-a1.jsonl'), JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'read1', name: 'Read' }] } }) + '\n')
    const monitor = new AgentMonitor(() => undefined, root)
    try {
      await monitor.start()
      const snapshot = monitor.current()
      expect(snapshot.revision).toBe(1)
      expect(snapshot.agents).toHaveLength(1)
      expect(snapshot.agents[0]).toMatchObject({ projectName: 'actual-project', sessionId: 'session-1', agentId: 'a1', status: 'completed', currentTool: 'Read' })
      expect(snapshot.issues).toEqual([])
    } finally {
      await monitor.stop()
    }
  })

  it('root 밖 symlink를 따라가지 않는다', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
    const outside = await mkdtemp(path.join(os.tmpdir(), 'geurus-outside-'))
    dirs.push(root, outside)
    await mkdir(path.join(outside, 'session-1', 'subagents'), { recursive: true })
    await writeFile(path.join(outside, 'session-1', 'subagents', 'agent-a1.meta.json'), '{}')
    await symlink(outside, path.join(root, 'escape'))
    const monitor = new AgentMonitor(() => undefined, root)
    try {
      await monitor.start()
      expect(monitor.current().agents).toEqual([])
    } finally {
      await monitor.stop()
    }
  })

  it('새 meta와 부모 JSONL 변경·삭제를 스냅샷으로 반영한다', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
    dirs.push(root)
    const project = path.join(root, 'project')
    const subagents = path.join(project, 'session-1', 'subagents')
    await mkdir(subagents, { recursive: true })
    const parentFile = path.join(project, 'session-1.jsonl')
    await writeFile(parentFile, JSON.stringify({ cwd: '/tmp/real', type: 'user' }) + '\n')
    const monitor = new AgentMonitor(() => undefined, root)
    try {
      await monitor.start()
      expect(monitor.current().agents).toHaveLength(0)
      const metaFile = path.join(subagents, 'agent-a1.meta.json')
      await writeFile(metaFile, JSON.stringify({ agentType: 'backend', toolUseId: 'toolu_1', spawnDepth: 1 }))
      await until(() => monitor.current().agents.length === 1)
      const revision = monitor.current().revision
      await writeFile(parentFile, JSON.stringify({ cwd: '/tmp/real', type: 'user' }) + '\n' + JSON.stringify({ type: 'user', message: { content: '<task-notification><task-id>a1</task-id><status>completed</status></task-notification>' } }) + '\n')
      await until(() => monitor.current().agents[0]?.status === 'completed')
      expect(monitor.current().revision).toBeGreaterThan(revision)
      await rm(metaFile)
      await until(() => monitor.current().agents.length === 0)
    } finally {
      await monitor.stop()
    }
  })

  it('meta의 일시적 누락은 직전 유효 에이전트를 보존하고 복구 후에도 중복하지 않는다', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
    dirs.push(root)
    const project = path.join(root, 'project')
    const subagents = path.join(project, 'session-1', 'subagents')
    await mkdir(subagents, { recursive: true })
    await writeFile(path.join(project, 'session-1.jsonl'), JSON.stringify({ cwd: '/tmp/real', type: 'user' }) + '\n')
    const metaFile = path.join(subagents, 'agent-a1.meta.json')
    await writeFile(metaFile, JSON.stringify({ agentType: 'backend', toolUseId: 'toolu_1' }))
    const monitor = new AgentMonitor(() => undefined, root)
    try {
      await monitor.start()
      const initialRevision = monitor.current().revision
      await rename(metaFile, metaFile + '.bak')
      await new Promise((resolve) => setTimeout(resolve, 250))
      expect(monitor.current().agents).toHaveLength(1)
      expect(monitor.current().revision).toBe(initialRevision)
      await rename(metaFile + '.bak', metaFile)
      await new Promise((resolve) => setTimeout(resolve, 250))
      expect(monitor.current().agents).toHaveLength(1)
    } finally {
      await monitor.stop()
    }
  })

  it('시작 시 projects 폴더가 없어도 생성 후 자동 감지한다', async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
    dirs.push(base)
    const root = path.join(base, 'projects')
    const monitor = new AgentMonitor(() => undefined, root)
    try {
      await monitor.start()
      expect(monitor.current().issues).toContainEqual({ sourceKind: 'projects', code: 'read-failed' })
      const project = path.join(root, 'project')
      await mkdir(path.join(project, 'session-1', 'subagents'), { recursive: true })
      await writeFile(path.join(project, 'session-1.jsonl'), JSON.stringify({ cwd: '/tmp/real', type: 'user' }) + '\n')
      await writeFile(path.join(project, 'session-1', 'subagents', 'agent-a1.meta.json'), JSON.stringify({ agentType: 'backend', toolUseId: 'toolu_1' }))
      await until(() => monitor.current().agents.length === 1)
      expect(monitor.current().issues).toEqual([])
    } finally {
      await monitor.stop()
    }
  }, 7_000)

  it('JSONL append는 추가 바이트만 읽고 부분 줄·축소·파일 교체를 처리한다', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
    dirs.push(root)
    const project = path.join(root, 'project')
    const subagents = path.join(project, 'session-1', 'subagents')
    await mkdir(subagents, { recursive: true })
    await writeFile(path.join(project, 'session-1.jsonl'), JSON.stringify({ cwd: '/tmp/real', type: 'user' }) + '\n')
    await writeFile(path.join(subagents, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'backend', toolUseId: 'toolu_1' }))
    const child = path.join(subagents, 'agent-a1.jsonl')
    await writeFile(child, '')
    const monitor = new AgentMonitor(() => undefined, root)
    try {
      await monitor.start()
      const initialBytes = monitor.metrics().bytesRead
      const next = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'x1', name: 'Read' }] } }) + '\n'
      const split = Math.floor(next.length / 2)
      await appendFile(child, next.slice(0, split))
      await until(() => monitor.metrics().bytesRead >= initialBytes + split)
      expect(monitor.current().agents[0]?.currentTool).toBeNull()
      await appendFile(child, next.slice(split))
      await until(() => monitor.current().agents[0]?.currentTool === 'Read')
      expect(monitor.metrics().bytesRead - initialBytes).toBe(Buffer.byteLength(next))

      await writeFile(child, '')
      await until(() => monitor.current().agents[0]?.currentTool === null)
      await writeFile(child, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'y1', name: 'Bash' }] } }) + '\n')
      await until(() => monitor.current().agents[0]?.currentTool === 'Bash')
      const replacement = child + '.replacement'
      await writeFile(replacement, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'z1', name: 'Edit' }] } }) + '\n')
      await rename(replacement, child)
      await until(() => monitor.current().agents[0]?.currentTool === 'Edit')
    } finally {
      await monitor.stop()
    }
  })
})

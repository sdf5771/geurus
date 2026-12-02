import { appendFile, chmod, mkdtemp, mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentSnapshotMessage } from '../shared/ipc'
import { AgentMonitor } from './agentMonitor'

const dirs: string[] = []
/** root는 chmod 000 파일도 읽는다 — 권한 거부를 재현하는 테스트는 skip으로 집계한다 */
const isRoot = process.getuid?.() === 0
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

  describe('첫 전체 스캔 완료 신호 (initialScanComplete)', () => {
    async function sessionWithFinishedAgent(root: string, projectName: string, agentId: string): Promise<void> {
      const project = path.join(root, projectName)
      const subagents = path.join(project, 'session-1', 'subagents')
      await mkdir(subagents, { recursive: true })
      await writeFile(path.join(subagents, `agent-${agentId}.meta.json`), JSON.stringify({ agentType: 'backend', toolUseId: `toolu_${agentId}` }))
      const parent = [
        { cwd: `/tmp/${projectName}`, type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Agent', id: `toolu_${agentId}`, input: { subagent_type: 'backend' } }] } },
        { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `toolu_${agentId}` }] }, toolUseResult: { agentId, status: 'async_launched' } },
        { type: 'user', message: { content: `<task-notification><task-id>${agentId}</task-id><status>completed</status></task-notification>` } },
      ]
      await writeFile(path.join(project, 'session-1.jsonl'), parent.map((record) => JSON.stringify(record)).join('\n') + '\n')
    }

    /** 계약: revision 단조 증가, false 구간 뒤 true 구간 하나, true는 되돌아가지 않는다. */
    function expectContract(sent: AgentSnapshotMessage[]): void {
      for (let i = 1; i < sent.length; i += 1) expect(sent[i].revision).toBeGreaterThan(sent[i - 1].revision)
      const firstTrue = sent.findIndex((message) => message.initialScanComplete)
      expect(firstTrue).toBeGreaterThanOrEqual(0)
      expect(sent.slice(firstTrue).every((message) => message.initialScanComplete)).toBe(true)
    }

    it('구독 전 자리표시자는 revision 0·false이고, 빈 루트도 스캔이 끝나면 true를 새 revision으로 보낸다', async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
      dirs.push(root)
      const sent: AgentSnapshotMessage[] = []
      const monitor = new AgentMonitor((message) => sent.push(message), root, 1234)
      try {
        expect(monitor.current()).toEqual({ revision: 0, agents: [], issues: [], initialScanComplete: false, monitorStartedAt: 1234 })
        await monitor.start()
        expect(sent).toEqual([{ revision: 1, agents: [], issues: [], initialScanComplete: true, monitorStartedAt: 1234 }])
        expect(monitor.current()).toBe(sent[0])
      } finally {
        await monitor.stop()
      }
    })

    // root는 chmod 000도 읽을 수 있어 issue 경로를 재현하지 못한다 — 통과가 아니라 skip으로 집계되게 한다
    it.skipIf(isRoot)('main 순서 재현: 빈 rev 0 → 접근 오류 issue의 빈 중간 스냅샷(false) → 과거 종료 에이전트를 담은 완료 스냅샷(true)', async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
      dirs.push(root)
      await sessionWithFinishedAgent(root, 'good-project', 'old1')
      const locked = path.join(root, 'locked-project')
      await mkdir(locked)
      await chmod(locked, 0o000)
      const sent: AgentSnapshotMessage[] = []
      const monitor = new AgentMonitor((message) => sent.push(message), root)
      try {
        const placeholder = monitor.current()
        expect(placeholder).toMatchObject({ revision: 0, agents: [], initialScanComplete: false })
        await monitor.start()
        expectContract([placeholder, ...sent])
        const firstTrue = sent.findIndex((message) => message.initialScanComplete)
        const intermediate = sent.slice(0, firstTrue)
        // 실데이터 경합의 핵심: 접근 오류 issue가 에이전트 없이 먼저 나가고, 그 스냅샷은 완료가 아니다
        expect(intermediate.length).toBeGreaterThanOrEqual(1)
        expect(intermediate[0]).toMatchObject({ revision: 1, agents: [], initialScanComplete: false })
        // 워처 오류(projects/read-failed)와 discoverProject의 접근 오류(session/permission-denied) 중 무엇이 먼저 나가든 issue만 있는 스냅샷이다
        expect(intermediate[0].issues.length).toBeGreaterThan(0)
        expect(intermediate.flatMap((message) => message.issues)).toContainEqual({ sourceKind: 'session', code: 'permission-denied' })
        expect(intermediate.every((message) => message.agents.length === 0)).toBe(true)
        // 첫 true 스냅샷이 「시작 시점에 이미 끝나 있던」 기록을 완전히 담는다
        expect(sent[firstTrue].agents).toHaveLength(1)
        expect(sent[firstTrue].agents[0]).toMatchObject({ agentId: 'old1', status: 'completed' })
      } finally {
        await chmod(locked, 0o755)
        await monitor.stop()
      }
    })

    it('discoverAll과 겹친 다른 스캔이 첫 세션을 쥐고 있으면 그 스캔이 끝날 때까지 false를 유지한다', async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
      dirs.push(root)
      await sessionWithFinishedAgent(root, 'project-a', 'a1')
      await sessionWithFinishedAgent(root, 'project-b', 'b1')
      const sent: AgentSnapshotMessage[] = []
      const monitor = new AgentMonitor((message) => sent.push(message), root)
      interface MonitorInternals {
        discoverAll(): Promise<void>
        processPending(): Promise<void>
        scanSession(sessionDir: string): Promise<void>
      }
      const internals = monitor as unknown as MonitorInternals
      const discoverAll = internals.discoverAll.bind(monitor)
      const scanSession = internals.scanSession.bind(monitor)
      let release: () => void = () => undefined
      const gate = new Promise<void>((resolve) => (release = resolve))
      let entered: () => void = () => undefined
      const blocked = new Promise<void>((resolve) => (entered = resolve))
      let concurrent: Promise<void> = Promise.resolve()
      let gated = false
      // 첫 세션 스캔을 막아 두고(대기 상태 확인 후 해제) 워처 타이머가 발화한 것과 같은 processPending을 끼워 넣는다
      internals.scanSession = async (sessionDir: string) => {
        if (!gated) {
          gated = true
          entered()
          await gate
        }
        await scanSession(sessionDir)
      }
      internals.discoverAll = async () => {
        await discoverAll()
        concurrent = internals.processPending.call(monitor)
        await blocked
      }
      try {
        const started = monitor.start()
        await blocked
        await started // tryStart의 processPending은 processing=true라 즉시 돌아온다
        expect(monitor.current().initialScanComplete).toBe(false)
        expect(sent.every((message) => !message.initialScanComplete)).toBe(true)
        release()
        await concurrent
        expectContract(sent)
        const firstTrue = sent.find((message) => message.initialScanComplete)
        expect(firstTrue?.agents.map((agent) => agent.agentId).sort()).toEqual(['a1', 'b1'])
      } finally {
        release()
        await monitor.stop()
      }
    })

    // root는 chmod 000도 읽을 수 있다. endedAt 배선·미래 가드는 아래 chmod 없는 케이스가 따로 검증한다
    it.skipIf(isRoot)('N1 재현: 첫 스캔에서 부모 JSONL 읽기 실패(0개·true) → 권한 복구 뒤 나타난 과거 종료는 endedAt < monitorStartedAt', async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
      dirs.push(root)
      const project = path.join(root, 'project')
      const subagents = path.join(project, 'session-1', 'subagents')
      await mkdir(subagents, { recursive: true })
      const pastAt = Date.now() - 3_600_000
      const iso = (ms: number) => new Date(ms).toISOString()
      for (const id of ['h1', 'h2']) await writeFile(path.join(subagents, `agent-${id}.meta.json`), JSON.stringify({ agentType: 'backend', toolUseId: `toolu_${id}` }))
      const parentFile = path.join(project, 'session-1.jsonl')
      const records = [
        { cwd: '/tmp/project', type: 'assistant', timestamp: iso(pastAt - 1_000), message: { content: [
          { type: 'tool_use', name: 'Agent', id: 'toolu_h1', input: { subagent_type: 'backend' } },
          { type: 'tool_use', name: 'Agent', id: 'toolu_h2', input: { subagent_type: 'backend' } },
        ] } },
        { type: 'user', timestamp: iso(pastAt), message: { content: '<task-notification><task-id>h1</task-id><status>completed</status></task-notification>' } },
        { type: 'user', timestamp: iso(pastAt + 1), message: { content: '<task-notification><task-id>h2</task-id><status>failed</status></task-notification>' } },
      ]
      await writeFile(parentFile, records.map((record) => JSON.stringify(record)).join('\n') + '\n')
      await chmod(parentFile, 0o000)
      const startedAt = Date.now()
      const sent: AgentSnapshotMessage[] = []
      const monitor = new AgentMonitor((message) => sent.push(message), root, startedAt)
      try {
        await monitor.start()
        const firstTrue = sent.find((message) => message.initialScanComplete)
        expect(firstTrue).toMatchObject({ agents: [], monitorStartedAt: startedAt })
        expect(firstTrue?.issues).toContainEqual({ sourceKind: 'parent-transcript', code: 'permission-denied' })
        await chmod(parentFile, 0o644)
        await until(() => monitor.current().agents.length === 2)
        const late = monitor.current()
        expect(late).toMatchObject({ initialScanComplete: true, monitorStartedAt: startedAt })
        expect(late.agents.map((agent) => [agent.agentId, agent.status, agent.endedAt])).toEqual([
          ['h1', 'completed', pastAt],
          ['h2', 'abnormal', pastAt + 1],
        ])
        expect(late.agents.every((agent) => agent.endedAt !== null && agent.endedAt < late.monitorStartedAt)).toBe(true)

        // 시작 뒤 종료는 endedAt ≥ monitorStartedAt, 다른 시계의 먼 미래 timestamp는 신뢰하지 않는다(null)
        await writeFile(path.join(subagents, 'agent-n1.meta.json'), JSON.stringify({ agentType: 'backend', toolUseId: 'toolu_n1' }))
        await writeFile(path.join(subagents, 'agent-f1.meta.json'), JSON.stringify({ agentType: 'backend', toolUseId: 'toolu_f1' }))
        const endedNow = Date.now()
        await appendFile(parentFile, [
          { type: 'assistant', timestamp: iso(endedNow), message: { content: [
            { type: 'tool_use', name: 'Agent', id: 'toolu_n1', input: { subagent_type: 'backend' } },
            { type: 'tool_use', name: 'Agent', id: 'toolu_f1', input: { subagent_type: 'backend' } },
          ] } },
          { type: 'user', timestamp: iso(endedNow), message: { content: '<task-notification><task-id>n1</task-id><status>completed</status></task-notification>' } },
          { type: 'user', timestamp: iso(endedNow + 24 * 3_600_000), message: { content: '<task-notification><task-id>f1</task-id><status>failed</status></task-notification>' } },
        ].map((record) => JSON.stringify(record)).join('\n') + '\n')
        await until(() => monitor.current().agents.length === 4)
        const byId = new Map(monitor.current().agents.map((agent) => [agent.agentId, agent]))
        expect(byId.get('n1')).toMatchObject({ status: 'completed', endedAt: endedNow })
        expect(endedNow).toBeGreaterThanOrEqual(startedAt)
        expect(byId.get('f1')).toMatchObject({ status: 'abnormal', endedAt: null })
      } finally {
        await chmod(parentFile, 0o644).catch(() => undefined)
        await monitor.stop()
      }
    }, 7_000)

    it('endedAt 배선과 5분 미래 가드: 종료 레코드 timestamp를 그대로 싣고, 스캔 시각 +5분까지는 유지·넘으면 null (chmod 없음, 시계 고정)', async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
      dirs.push(root)
      const project = path.join(root, 'project')
      const subagents = path.join(project, 'session-1', 'subagents')
      await mkdir(subagents, { recursive: true })
      // main 시계를 고정한다. 가드는 스캔 시점 Date.now() 기준이라 실제 대기 없이 경계 양쪽을 만든다
      const NOW = Date.parse('2026-12-02T12:00:00.000Z')
      const MINUTE = 60_000
      const iso = (ms: number) => new Date(ms).toISOString()
      const cases: Array<[id: string, at: number, expected: number | null]> = [
        ['past', NOW - 60 * MINUTE, NOW - 60 * MINUTE], // 시작 전 종료도 값 그대로
        ['now', NOW, NOW],
        ['plus4m', NOW + 4 * MINUTE, NOW + 4 * MINUTE], // 허용 안쪽
        ['plus5m', NOW + 5 * MINUTE, NOW + 5 * MINUTE], // 경계(<=)는 유지
        ['plus5m1', NOW + 5 * MINUTE + 1, null], // 경계 1ms 밖
        ['plus6m', NOW + 6 * MINUTE, null],
        ['plus24h', NOW + 24 * 60 * MINUTE, null],
      ]
      for (const [id] of cases) await writeFile(path.join(subagents, `agent-${id}.meta.json`), JSON.stringify({ agentType: 'backend', toolUseId: `toolu_${id}` }))
      const records = [
        { cwd: '/tmp/project', type: 'assistant', timestamp: iso(NOW - 2 * 60 * MINUTE), message: { content: [
          ...cases.map(([id]) => ({ type: 'tool_use', name: 'Agent', id: `toolu_${id}`, input: { subagent_type: 'backend' } })),
          { type: 'tool_use', name: 'Agent', id: 'toolu_running', input: { subagent_type: 'backend' } },
        ] } },
        ...cases.map(([id, at], index) => ({ type: 'user', timestamp: iso(at), message: { content: `<task-notification><task-id>${id}</task-id><status>${index % 2 === 0 ? 'completed' : 'failed'}</status></task-notification>` } })),
      ]
      await writeFile(path.join(subagents, 'agent-running.meta.json'), JSON.stringify({ agentType: 'backend', toolUseId: 'toolu_running' }))
      await writeFile(path.join(project, 'session-1.jsonl'), records.map((record) => JSON.stringify(record)).join('\n') + '\n')
      vi.spyOn(Date, 'now').mockReturnValue(NOW)
      const sent: AgentSnapshotMessage[] = []
      const monitor = new AgentMonitor((message) => sent.push(message), root, NOW - 30 * MINUTE)
      try {
        await monitor.start()
        const snapshot = monitor.current()
        expect(snapshot).toMatchObject({ initialScanComplete: true, monitorStartedAt: NOW - 30 * MINUTE })
        expect(sent.at(-1)).toBe(snapshot)
        const byId = new Map(snapshot.agents.map((agent) => [agent.agentId, agent]))
        expect(byId.size).toBe(cases.length + 1)
        for (const [id, , expected] of cases) {
          expect.soft(byId.get(id)?.endedAt, id).toBe(expected)
          expect.soft(byId.get(id)?.status, id).toBe(cases.findIndex(([other]) => other === id) % 2 === 0 ? 'completed' : 'abnormal')
        }
        // 종료가 아니면 endedAt은 null
        expect(byId.get('running')?.endedAt).toBeNull()
        expect(byId.get('running')?.status).not.toMatch(/^(completed|abnormal)$/)
      } finally {
        vi.restoreAllMocks()
        await monitor.stop()
      }
    })

    it('projects 루트를 읽지 못해 재시도하는 동안은 false, 생성 후 스캔이 끝나면 true', async () => {
      const base = await mkdtemp(path.join(os.tmpdir(), 'geurus-monitor-'))
      dirs.push(base)
      const root = path.join(base, 'projects')
      const sent: AgentSnapshotMessage[] = []
      const monitor = new AgentMonitor((message) => sent.push(message), root)
      try {
        await monitor.start()
        expect(monitor.current()).toMatchObject({ revision: 1, agents: [], initialScanComplete: false })
        await sessionWithFinishedAgent(root, 'project', 'late1')
        await until(() => monitor.current().initialScanComplete)
        expectContract(sent)
        expect(sent.find((message) => message.initialScanComplete)?.agents.map((agent) => agent.agentId)).toEqual(['late1'])
      } finally {
        await monitor.stop()
      }
    }, 7_000)
  })
})

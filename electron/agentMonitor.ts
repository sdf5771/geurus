import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import chokidar, { type FSWatcher } from 'chokidar'
import type { AgentSnapshot, AgentSnapshotMessage, MonitorIssue } from '../shared/ipc'
import { latestPendingTool, parentFacts, parseMonitorLines, recordCwd, type ParsedLines } from './transcript'

type SourceKind = MonitorIssue['sourceKind']
type TranscriptKind = 'parent-transcript' | 'agent-transcript'

interface TranscriptCache {
  dev: number
  ino: number
  offset: number
  mtimeMs: number
  tail: Buffer
  parsed: ParsedLines
}

interface SessionState {
  agents: Map<string, AgentSnapshot>
  issues: MonitorIssue[]
  missingSince: Map<string, number>
}

const AGENT_META = /^agent-([a-zA-Z0-9]+)\.meta\.json$/
const META_GRACE_MS = 1_000
const RETRY_MS = 1_000
// 오래된 파일은 LRU로 해제한다. 일반적인 활성 세션의 append는 캐시를 유지한다.
const MAX_CACHED_TRANSCRIPTS = 1_024
const MAX_CACHED_METAS = 2_048
const READ_CHUNK_BYTES = 256 * 1024
/** 스캔 시점보다 이만큼 넘게 미래인 종료 timestamp는 다른 시계의 기록으로 보고 endedAt을 비운다 */
const FUTURE_END_TOLERANCE_MS = 5 * 60 * 1000

function errorCode(error: unknown): MonitorIssue['code'] {
  const code = (error as NodeJS.ErrnoException)?.code
  return code === 'EACCES' || code === 'EPERM' ? 'permission-denied' : 'read-failed'
}

function agentKey(projectId: string, sessionId: string, agentId: string): string {
  return JSON.stringify([projectId, sessionId, agentId])
}

export class AgentMonitor {
  private watcher: FSWatcher | null = null
  private rootReal = ''
  private revision = 0
  private snapshot: AgentSnapshotMessage
  /** 첫 discoverAll이 찾은 세션 중 아직 한 번도 스캔하지 않은 것. null이면 첫 discoverAll 전. */
  private initialSessions: Set<string> | null = null
  private initialScanComplete = false
  private readonly sessions = new Map<string, SessionState>()
  private readonly transcriptCache = new Map<string, TranscriptCache>()
  private readonly metaCache = new Map<string, { dev: number; ino: number; size: number; mtimeMs: number; value: Record<string, unknown> }>()
  private readonly pendingSessions = new Set<string>()
  private readonly pendingProjects = new Set<string>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private expireTimer: ReturnType<typeof setTimeout> | null = null
  private processing = false
  private stopped = false
  private bytesRead = 0

  constructor(
    private readonly send: (snapshot: AgentSnapshotMessage) => void,
    private readonly root = path.join(os.homedir(), '.claude', 'projects'),
    /** 「앱 시작 뒤 종료」 판정 기준 시각(epoch ms). 테스트에서만 바꾼다 */
    private readonly startedAt = Date.now(),
  ) {
    this.snapshot = { revision: 0, agents: [], issues: [], initialScanComplete: false, monitorStartedAt: startedAt }
  }

  current(): AgentSnapshotMessage {
    return this.snapshot
  }

  /** 원문을 노출하지 않는 워처 부하 측정값. */
  metrics(): { bytesRead: number; cachedTranscripts: number; sessions: number } {
    return { bytesRead: this.bytesRead, cachedTranscripts: this.transcriptCache.size, sessions: this.sessions.size }
  }

  async start(): Promise<void> {
    await this.tryStart()
  }

  async stop(): Promise<void> {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    if (this.retryTimer) clearTimeout(this.retryTimer)
    if (this.expireTimer) clearTimeout(this.expireTimer)
    await this.watcher?.close()
    this.watcher = null
    this.transcriptCache.clear()
    this.metaCache.clear()
  }

  private async tryStart(): Promise<void> {
    if (this.stopped || this.watcher) return
    try {
      this.rootReal = await fs.realpath(this.root)
      if (!(await fs.stat(this.rootReal)).isDirectory()) throw new Error('not a directory')
    } catch (error) {
      this.publish([{ sourceKind: 'projects', code: errorCode(error) }])
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null
        void this.tryStart()
      }, RETRY_MS)
      return
    }

    const watcher = chokidar.watch(this.rootReal, {
      ignoreInitial: true,
      depth: 4,
      followSymlinks: false,
      ignored: (watchedPath, stats) => Boolean(stats?.isFile() && !/\.(?:jsonl|meta\.json)$/.test(watchedPath)),
      awaitWriteFinish: { stabilityThreshold: 80, pollInterval: 20 },
    })
    this.watcher = watcher
    watcher.on('all', (event, changedPath) => {
      if (event === 'add' || event === 'change' || event === 'unlink' || event === 'addDir' || event === 'unlinkDir') {
        this.queuePath(changedPath)
      }
    })
    watcher.on('error', () => {
      this.publish([{ sourceKind: 'projects', code: 'read-failed' }])
    })
    await new Promise<void>((resolve) => watcher.once('ready', resolve))
    if (this.stopped) return
    await this.discoverAll()
    // 첫 스캔 대상 확정. discoverAll 도중 다른 processPending이 이미 가져간 세션은 그 실행이 끝날 때 반영된다.
    // 그 실행은 아직 루프 안에서 대기 중이므로(processing=true) 아래 완료 판정은 그 실행의 끝에서 일어난다.
    if (!this.initialScanComplete) this.initialSessions = new Set(this.pendingSessions)
    await this.processPending()
  }

  private queuePath(changedPath: string): void {
    const relative = path.relative(this.rootReal, changedPath)
    if (relative.startsWith('..') || path.isAbsolute(relative)) return
    const parts = relative.split(path.sep)
    if (parts.length === 1) {
      if (parts[0]) this.pendingProjects.add(path.join(this.rootReal, parts[0]))
    } else if (parts.length === 2 && parts[1]?.endsWith('.jsonl')) {
      this.pendingSessions.add(path.join(this.rootReal, parts[0], parts[1].slice(0, -'.jsonl'.length)))
    } else if (parts.length >= 2) {
      this.pendingSessions.add(path.join(this.rootReal, parts[0], parts[1]))
    }
    this.schedule()
  }

  private schedule(delay = 100): void {
    if (this.stopped || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.processPending()
    }, delay)
  }

  private async processPending(): Promise<void> {
    if (this.processing || this.stopped) return
    this.processing = true
    try {
      const projects = [...this.pendingProjects]
      this.pendingProjects.clear()
      for (const projectDir of projects) await this.discoverProject(projectDir)
      const sessions = [...this.pendingSessions]
      this.pendingSessions.clear()
      for (const sessionDir of sessions) {
        await this.scanSession(sessionDir)
        this.initialSessions?.delete(sessionDir)
      }
      if (this.initialSessions && this.initialSessions.size === 0) {
        this.initialSessions = null
        this.initialScanComplete = true
      }
      this.publish()
    } finally {
      this.processing = false
      if (this.pendingProjects.size || this.pendingSessions.size) this.schedule()
    }
  }

  private async inside(candidate: string): Promise<boolean> {
    try {
      const real = await fs.realpath(candidate)
      return real === this.rootReal || real.startsWith(this.rootReal + path.sep)
    } catch {
      return false
    }
  }

  private async entries(directory: string, kind: SourceKind, issues: MonitorIssue[]) {
    if (!(await this.inside(directory))) return []
    try {
      return await fs.readdir(directory, { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') issues.push({ sourceKind: kind, code: errorCode(error) })
      return []
    }
  }

  private async discoverAll(): Promise<void> {
    const issues: MonitorIssue[] = []
    const projects = await this.entries(this.rootReal, 'projects', issues)
    for (const project of projects) {
      if (project.isDirectory()) await this.discoverProject(path.join(this.rootReal, project.name))
    }
    this.publish(issues)
  }

  private async discoverProject(projectDir: string): Promise<void> {
    const issues: MonitorIssue[] = []
    const entries = await this.entries(projectDir, 'session', issues)
    const found = new Set<string>()
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const sessionDir = path.join(projectDir, entry.name)
      found.add(sessionDir)
      this.pendingSessions.add(sessionDir)
    }
    for (const sessionDir of this.sessions.keys()) {
      if (path.dirname(sessionDir) === projectDir && !found.has(sessionDir)) this.deleteSession(sessionDir)
    }
    if (issues.length) this.publish(issues)
  }

  private deleteSession(sessionDir: string): void {
    this.sessions.delete(sessionDir)
    for (const file of this.transcriptCache.keys()) {
      if (file === path.join(path.dirname(sessionDir), `${path.basename(sessionDir)}.jsonl`) || file.startsWith(sessionDir + path.sep)) {
        this.transcriptCache.delete(file)
      }
    }
    for (const file of this.metaCache.keys()) {
      if (file.startsWith(sessionDir + path.sep)) this.metaCache.delete(file)
    }
  }

  private async readMeta(file: string, issues: MonitorIssue[]): Promise<Record<string, unknown> | null> {
    if (!(await this.inside(file))) return null
    try {
      const stat = await fs.stat(file)
      if (!stat.isFile()) return null
      const cached = this.metaCache.get(file)
      if (cached?.dev === stat.dev && cached.ino === stat.ino && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
        this.metaCache.delete(file)
        this.metaCache.set(file, cached)
        return cached.value
      }
      const value: unknown = JSON.parse(await fs.readFile(file, 'utf8'))
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const meta = value as Record<string, unknown>
        this.metaCache.delete(file)
        this.metaCache.set(file, { dev: stat.dev, ino: stat.ino, size: stat.size, mtimeMs: stat.mtimeMs, value: meta })
        while (this.metaCache.size > MAX_CACHED_METAS) {
          const oldest = this.metaCache.keys().next().value
          if (oldest === undefined) break
          this.metaCache.delete(oldest)
        }
        return meta
      }
      issues.push({ sourceKind: 'meta', code: 'invalid-record' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null
      issues.push({ sourceKind: 'meta', code: error instanceof SyntaxError ? 'invalid-json' : errorCode(error) })
    }
    return null
  }

  private retainCache(file: string, cache: TranscriptCache): void {
    this.transcriptCache.delete(file)
    this.transcriptCache.set(file, cache)
    while (this.transcriptCache.size > MAX_CACHED_TRANSCRIPTS) {
      const oldest = this.transcriptCache.keys().next().value
      if (oldest === undefined) break
      this.transcriptCache.delete(oldest)
    }
  }

  private async transcript(file: string, kind: TranscriptKind, issues: MonitorIssue[]): Promise<ParsedLines> {
    const cached = this.transcriptCache.get(file)
    if (!(await this.inside(file))) return cached?.parsed ?? { records: [], invalid: false }
    try {
      const stat = await fs.stat(file)
      if (!stat.isFile()) return cached?.parsed ?? { records: [], invalid: false }
      const sameFile = cached?.dev === stat.dev && cached.ino === stat.ino
      const append = sameFile && stat.size >= cached.offset && !(stat.size === cached.offset && stat.mtimeMs !== cached.mtimeMs)
      if (append && stat.size === cached.offset) return cached.parsed
      const cache: TranscriptCache = append ? cached : {
        dev: stat.dev, ino: stat.ino, offset: 0, mtimeMs: stat.mtimeMs,
        tail: Buffer.alloc(0), parsed: { records: [], invalid: false },
      }
      const handle = await fs.open(file, 'r')
      try {
        while (cache.offset < stat.size) {
          const length = Math.min(READ_CHUNK_BYTES, stat.size - cache.offset)
          const chunk = Buffer.allocUnsafe(length)
          const { bytesRead } = await handle.read(chunk, 0, length, cache.offset)
          if (bytesRead === 0) break
          cache.offset += bytesRead
          this.bytesRead += bytesRead
          const combined = Buffer.concat([cache.tail, chunk.subarray(0, bytesRead)])
          const newline = combined.lastIndexOf(10)
          if (newline < 0) {
            cache.tail = combined
            continue
          }
          const parsed = parseMonitorLines(combined.subarray(0, newline + 1).toString('utf8'), kind === 'parent-transcript')
          for (const record of parsed.records) cache.parsed.records.push(record)
          cache.parsed.invalid ||= parsed.invalid
          cache.tail = Buffer.from(combined.subarray(newline + 1))
        }
      } finally {
        await handle.close()
      }
      cache.mtimeMs = stat.mtimeMs
      this.retainCache(file, cache)
      return cache.parsed
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') issues.push({ sourceKind: kind, code: errorCode(error) })
      return cached?.parsed ?? { records: [], invalid: false }
    }
  }

  private async scanSession(sessionDir: string): Promise<void> {
    const sessionId = path.basename(sessionDir)
    const metaDir = path.join(sessionDir, 'subagents')
    const issues: MonitorIssue[] = []
    const entries = await this.entries(metaDir, 'meta', issues)
    const previous = this.sessions.get(sessionDir) ?? { agents: new Map<string, AgentSnapshot>(), issues: [], missingSince: new Map<string, number>() }
    const next: SessionState = { agents: new Map(), issues, missingSince: previous.missingSince }
    const found = new Set<string>()
    const metas = entries.filter((entry) => entry.isFile() && AGENT_META.test(entry.name))
    const parentFile = path.join(path.dirname(sessionDir), `${sessionId}.jsonl`)
    const parent = metas.length ? await this.transcript(parentFile, 'parent-transcript', issues) : { records: [], invalid: false }
    if (parent.invalid) issues.push({ sourceKind: 'parent-transcript', code: 'invalid-json' })
    for (const entry of metas) {
      const agentId = AGENT_META.exec(entry.name)?.[1]
      if (!agentId) continue
      found.add(agentId)
      const meta = await this.readMeta(path.join(metaDir, entry.name), issues)
      if (!meta) {
        const old = previous.agents.get(agentId)
        if (old) next.agents.set(agentId, old)
        continue
      }
      const transcript = await this.transcript(path.join(metaDir, `agent-${agentId}.jsonl`), 'agent-transcript', issues)
      if (transcript.invalid) issues.push({ sourceKind: 'agent-transcript', code: 'invalid-json' })
      const cwd = recordCwd(parent.records) ?? recordCwd(transcript.records)
      if (!cwd || !path.isAbsolute(cwd)) {
        issues.push({ sourceKind: 'session', code: 'missing-cwd' })
        const old = previous.agents.get(agentId)
        if (old) next.agents.set(agentId, old)
        continue
      }
      const projectId = createHash('sha256').update(cwd).digest('hex')
      const facts = parentFacts(parent.records, agentId, typeof meta['toolUseId'] === 'string' ? meta['toolUseId'] : null)
      const key = agentKey(projectId, sessionId, agentId)
      const agentType = typeof meta['agentType'] === 'string' ? meta['agentType'] : facts.agentType
      if (!facts.toolUseId || !agentType) issues.push({ sourceKind: 'meta', code: 'invalid-record', agentKey: key })
      const endedAt = facts.endedAt !== null && facts.endedAt <= Date.now() + FUTURE_END_TOLERANCE_MS ? facts.endedAt : null
      next.agents.set(agentId, {
        projectId, projectName: path.basename(cwd), sessionId, agentId,
        toolUseId: facts.toolUseId,
        agentType,
        description: typeof meta['description'] === 'string' ? meta['description'] : facts.description,
        spawnDepth: Number.isInteger(meta['spawnDepth']) ? (meta['spawnDepth'] as number) : null,
        status: facts.status,
        currentTool: latestPendingTool(transcript.records),
        endedAt,
      })
      next.missingSince.delete(agentId)
    }
    const now = Date.now()
    let needsExpiry = false
    for (const [agentId, old] of previous.agents) {
      if (found.has(agentId)) continue
      const missingSince = next.missingSince.get(agentId) ?? now
      next.missingSince.set(agentId, missingSince)
      if (now - missingSince < META_GRACE_MS) {
        next.agents.set(agentId, old)
        needsExpiry = true
      } else {
        next.missingSince.delete(agentId)
        this.transcriptCache.delete(path.join(metaDir, `agent-${agentId}.jsonl`))
        this.metaCache.delete(path.join(metaDir, `agent-${agentId}.meta.json`))
      }
    }
    if (next.agents.size === 0 && metas.length === 0) this.deleteSession(sessionDir)
    else this.sessions.set(sessionDir, next)
    if (needsExpiry && !this.expireTimer) {
      this.expireTimer = setTimeout(() => {
        this.expireTimer = null
        this.pendingSessions.add(sessionDir)
        this.schedule()
      }, META_GRACE_MS)
    }
  }

  private publish(globalIssues: MonitorIssue[] = []): void {
    const agents: AgentSnapshot[] = []
    const issues = [...globalIssues]
    for (const session of this.sessions.values()) {
      agents.push(...session.agents.values())
      issues.push(...session.issues)
    }
    agents.sort((a, b) => agentKey(a.projectId, a.sessionId, a.agentId).localeCompare(agentKey(b.projectId, b.sessionId, b.agentId)))
    issues.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    const initialScanComplete = this.initialScanComplete
    if (
      initialScanComplete === this.snapshot.initialScanComplete &&
      JSON.stringify({ agents, issues }) === JSON.stringify({ agents: this.snapshot.agents, issues: this.snapshot.issues })
    ) return
    this.snapshot = { revision: ++this.revision, agents, issues, initialScanComplete, monitorStartedAt: this.startedAt }
    this.send(this.snapshot)
  }
}

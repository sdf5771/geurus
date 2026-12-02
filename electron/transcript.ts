import type { AgentStatus } from '../shared/ipc'

type RecordValue = Record<string, unknown>

function object(value: unknown): RecordValue | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as RecordValue)
    : null
}

function string(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function contentBlocks(value: unknown): RecordValue[] {
  return Array.isArray(value) ? value.map(object).filter((item): item is RecordValue => item !== null) : []
}

export interface ParsedLines {
  records: RecordValue[]
  invalid: boolean
}

/** 파일 끝의 아직 flush 되지 않은 줄은 다음 변경까지 보류한다. */
export function parseCompleteLines(contents: string): ParsedLines {
  const end = contents.lastIndexOf('\n')
  const records: RecordValue[] = []
  let invalid = false
  if (end < 0) return { records, invalid }
  for (const line of contents.slice(0, end).split('\n')) {
    if (!line.trim()) continue
    try {
      const value = object(JSON.parse(line) as unknown)
      if (value) records.push(value)
      else invalid = true
    } catch {
      invalid = true
    }
  }
  return { records, invalid }
}

/** 대용량 원문과 프롬프트를 메모리에 보관하지 않고 모니터링에 필요한 필드만 남긴다. */
export function parseMonitorLines(contents: string, parent: boolean): ParsedLines {
  const records: RecordValue[] = []
  let invalid = false
  let cwdSeen = false
  let start = 0
  while (true) {
    const end = contents.indexOf('\n', start)
    if (end < 0) break
    const line = contents.slice(start, end)
    start = end + 1
    if (!line.trim()) continue
    let record: RecordValue | null
    try {
      record = object(JSON.parse(line) as unknown)
    } catch {
      invalid = true
      continue
    }
    if (!record) {
      invalid = true
      continue
    }
    if (!cwdSeen) {
      const cwd = string(record['cwd'])
      if (cwd) {
        records.push({ cwd })
        cwdSeen = true
      }
    }
    const message = object(record['message'])
    if (record['type'] === 'assistant') {
      const blocks = contentBlocks(message?.['content']).filter((block) =>
        block['type'] === 'tool_use' && (!parent || block['name'] === 'Agent'),
      )
      if (blocks.length) records.push({ type: 'assistant', message: { content: blocks.map((block) => ({
        type: block['type'], id: block['id'], name: block['name'],
        input: parent ? { subagent_type: object(block['input'])?.['subagent_type'], description: object(block['input'])?.['description'] } : undefined,
      })) } })
    } else if (record['type'] === 'user') {
      if (parent) {
        // 종료 시각(parentFacts의 endedAt) 판정에 쓰려고 기록 시각만 함께 남긴다
        const timestamp = string(record['timestamp']) ?? undefined
        const result = object(record['toolUseResult'])
        if (result) records.push({ type: 'user', timestamp, toolUseResult: { agentId: result['agentId'], status: result['status'] }, message: { content: contentBlocks(message?.['content']).filter((block) => block['type'] === 'tool_result').map((block) => ({ type: block['type'], tool_use_id: block['tool_use_id'] })) } })
        const content = string(message?.['content'])
        if (content?.includes('<task-notification>')) {
          const taskId = /<task-id>\s*([^<]+)\s*<\/task-id>/.exec(content)?.[1]
          const status = /<status>\s*([^<]+)\s*<\/status>/.exec(content)?.[1]
          if (taskId && status) records.push({ type: 'user', timestamp, message: { content: `<task-notification><task-id>${taskId}</task-id><status>${status}</status></task-notification>` } })
        }
      } else {
        const blocks = contentBlocks(message?.['content']).filter((block) => block['type'] === 'tool_result')
        if (blocks.length) records.push({ type: 'user', message: { content: blocks.map((block) => ({ type: block['type'], tool_use_id: block['tool_use_id'] })) } })
      }
    }
  }
  return { records, invalid }
}

export function recordCwd(records: RecordValue[]): string | null {
  for (const record of records) {
    const cwd = string(record['cwd'])
    if (cwd) return cwd
  }
  return null
}

export interface ParentAgentFacts {
  toolUseId: string | null
  agentType: string | null
  description: string | null
  status: AgentStatus
  /**
   * 종료 시각(epoch ms). status를 completed·abnormal로 정한 마지막 부모 레코드의 `timestamp`.
   * 종료가 아니거나 그 레코드에 해석 가능한 timestamp가 없으면 null.
   */
  endedAt: number | null
}

/** ISO 8601 `timestamp` → epoch ms. 없거나 해석할 수 없으면 null */
function recordTime(record: RecordValue): number | null {
  const value = string(record['timestamp'])
  if (!value) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

export function parentFacts(records: RecordValue[], agentId: string, metaToolUseId: string | null): ParentAgentFacts {
  let toolUseId = metaToolUseId
  let agentType: string | null = null
  let description: string | null = null
  let status: AgentStatus = 'unknown'
  let endedAt: number | null = null
  const useIds = new Map<string, { agentType: string | null; description: string | null }>()

  for (const record of records) {
    const message = object(record['message'])
    if (record['type'] === 'assistant') {
      for (const block of contentBlocks(message?.['content'])) {
        if (block['type'] !== 'tool_use' || block['name'] !== 'Agent') continue
        const id = string(block['id'])
        if (!id) continue
        const input = object(block['input'])
        useIds.set(id, {
          agentType: string(input?.['subagent_type']),
          description: string(input?.['description']),
        })
      }
    }
    if (record['type'] !== 'user') continue
    const result = object(record['toolUseResult'])
    if (result && result['agentId'] === agentId) {
      const blocks = contentBlocks(message?.['content'])
      const matching = blocks.find((block) => block['type'] === 'tool_result')
      const resultUseId = string(matching?.['tool_use_id'])
      if (resultUseId && (!toolUseId || resultUseId === toolUseId)) toolUseId = resultUseId
      const raw = string(result['status'])
      if (raw === 'completed') {
        status = 'completed'
        endedAt = recordTime(record)
      } else if (raw === 'async_launched' && status === 'unknown') status = 'async_launched'
      else if (raw && raw !== 'async_launched') {
        status = 'abnormal'
        endedAt = recordTime(record)
      }
    }
    const text = string(message?.['content'])
    if (!text || !text.includes('<task-notification>')) continue
    const taskId = /<task-id>\s*([^<]+)\s*<\/task-id>/.exec(text)?.[1]?.trim()
    if (taskId !== agentId) continue
    const raw = /<status>\s*([^<]+)\s*<\/status>/.exec(text)?.[1]?.trim()
    if (raw) {
      status = raw === 'completed' ? 'completed' : 'abnormal'
      endedAt = recordTime(record)
    }
  }
  const spawned = toolUseId ? useIds.get(toolUseId) : undefined
  agentType = spawned?.agentType ?? null
  description = spawned?.description ?? null
  return { toolUseId, agentType, description, status, endedAt }
}

export function latestPendingTool(records: RecordValue[]): string | null {
  const pending = new Map<string, string>()
  for (const record of records) {
    const message = object(record['message'])
    if (record['type'] === 'assistant') {
      for (const block of contentBlocks(message?.['content'])) {
        if (block['type'] !== 'tool_use') continue
        const id = string(block['id'])
        const name = string(block['name'])
        if (id && name) pending.set(id, name)
      }
    } else if (record['type'] === 'user') {
      for (const block of contentBlocks(message?.['content'])) {
        if (block['type'] === 'tool_result') {
          const id = string(block['tool_use_id'])
          if (id) pending.delete(id)
        }
      }
    }
  }
  return [...pending.values()].at(-1) ?? null
}

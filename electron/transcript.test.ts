import { describe, expect, it } from 'vitest'
import { latestPendingTool, parentFacts, parseCompleteLines, parseMonitorLines, recordCwd } from './transcript'

const line = (value: unknown) => JSON.stringify(value) + '\n'

describe('Claude transcript facts', () => {
  it('부분 줄은 무시하고 완전한 줄만 읽는다', () => {
    const parsed = parseCompleteLines(line({ cwd: '/tmp/project' }) + '{"type":"assistant"')
    expect(recordCwd(parsed.records)).toBe('/tmp/project')
    expect(parsed.invalid).toBe(false)
  })

  it('비동기 시작 tool_result는 완료가 아니고 task-notification이 완료 신호다', () => {
    const spawn = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { subagent_type: 'backend', description: 'work' } }] } }
    const launch = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1' }] }, toolUseResult: { agentId: 'a1', status: 'async_launched' } }
    expect(parentFacts([spawn, launch], 'a1', 'toolu_1')).toEqual({ toolUseId: 'toolu_1', agentType: 'backend', description: 'work', status: 'async_launched', endedAt: null })
    const done = { type: 'user', message: { content: '<task-notification><task-id>a1</task-id><status>completed</status></task-notification>' } }
    expect(parentFacts([spawn, launch, done], 'a1', 'toolu_1').status).toBe('completed')
  })

  it('명시적 비정상 종료만 abnormal이며 동기 완료도 처리한다', () => {
    const result = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1' }] }, toolUseResult: { agentId: 'a1', status: 'completed' } }
    expect(parentFacts([result], 'a1', 'toolu_1').status).toBe('completed')
    const failed = { type: 'user', message: { content: '<task-notification><task-id>a1</task-id><status>failed</status></task-notification>' } }
    expect(parentFacts([failed], 'a1', 'toolu_1').status).toBe('abnormal')
    expect(parentFacts([], 'a1', 'toolu_1').status).toBe('unknown')
  })

  it('종료 시각은 status를 종료로 정한 마지막 부모 레코드의 timestamp이고, 모니터 파싱 뒤에도 남는다', () => {
    const spawn = { type: 'assistant', timestamp: '2026-08-19T00:00:00.000Z', message: { content: [{ type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { subagent_type: 'backend', prompt: 'secret' } }] } }
    const launch = { type: 'user', timestamp: '2026-08-19T00:00:01.000Z', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1' }] }, toolUseResult: { agentId: 'a1', status: 'async_launched' } }
    const done = { type: 'user', timestamp: '2026-08-19T00:14:48.249Z', message: { content: 'x <task-notification><task-id>a1</task-id><status>completed</status><summary>s</summary></task-notification>' } }
    const parsed = parseMonitorLines([spawn, launch, done].map(line).join(''), true)
    expect(parentFacts(parsed.records, 'a1', 'toolu_1')).toMatchObject({ status: 'completed', endedAt: Date.parse('2026-08-19T00:14:48.249Z') })
    // 진행 중이면 null
    expect(parentFacts(parsed.records.slice(0, 2), 'a1', 'toolu_1').endedAt).toBeNull()
    // 동기 완료는 toolUseResult 레코드 시각, 뒤의 비정상 알림이 오면 그 시각으로 바뀐다
    const sync = { type: 'user', timestamp: '2026-08-19T01:00:00Z', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1' }] }, toolUseResult: { agentId: 'a1', status: 'completed' } }
    const failed = { type: 'user', timestamp: '2026-08-19T02:00:00Z', message: { content: '<task-notification><task-id>a1</task-id><status>failed</status></task-notification>' } }
    expect(parentFacts([sync], 'a1', 'toolu_1').endedAt).toBe(Date.parse('2026-08-19T01:00:00Z'))
    expect(parentFacts([sync, failed], 'a1', 'toolu_1')).toMatchObject({ status: 'abnormal', endedAt: Date.parse('2026-08-19T02:00:00Z') })
    // timestamp가 없거나 해석할 수 없으면 null
    expect(parentFacts([{ ...sync, timestamp: undefined }], 'a1', 'toolu_1').endedAt).toBeNull()
    expect(parentFacts([{ ...sync, timestamp: 'not-a-date' }], 'a1', 'toolu_1').endedAt).toBeNull()
  })

  it('복수 미결 툴에서는 가장 나중의 툴을 대표값으로 보낸다', () => {
    const first = { type: 'assistant', message: { content: [{ type: 'tool_use', id: '1', name: 'Read' }, { type: 'tool_use', id: '2', name: 'Bash' }] } }
    expect(latestPendingTool([first])).toBe('Bash')
    const resolved = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: '2' }] } }
    expect(latestPendingTool([first, resolved])).toBe('Read')
  })
})

import { describe, expect, it } from 'vitest'
import { latestPendingTool, parentFacts, parseCompleteLines, recordCwd } from './transcript'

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
    expect(parentFacts([spawn, launch], 'a1', 'toolu_1')).toEqual({ toolUseId: 'toolu_1', agentType: 'backend', description: 'work', status: 'async_launched' })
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

  it('복수 미결 툴에서는 가장 나중의 툴을 대표값으로 보낸다', () => {
    const first = { type: 'assistant', message: { content: [{ type: 'tool_use', id: '1', name: 'Read' }, { type: 'tool_use', id: '2', name: 'Bash' }] } }
    expect(latestPendingTool([first])).toBe('Bash')
    const resolved = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: '2' }] } }
    expect(latestPendingTool([first, resolved])).toBe('Read')
  })
})

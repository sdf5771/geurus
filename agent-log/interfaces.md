# 에이전트 간 계약 · 역할 경계

> 최종 갱신: 2026-09-15

## 역할 경계 (Electron 특수 규칙 — PM 브리프 5절)

| 영역 | 담당 |
|---|---|
| `electron/**`, `shared/**`, vite·vitest·tsconfig, `package.json`, `index.html`, `.gitignore` — 창·트레이·IPC 핸들러·워처·JSONL 파싱·Herdr 소켓·수명주기·빌드 구성 | **backend** |
| `src/**`, `scripts/**` — React·캔버스 렌더·스프라이트 래스터화·애니메이션 루프·Zustand·스냅샷 스크립트 | **frontend** |
| 시안이 **없는** 신규 화면(설정 창·트레이 메뉴 확장·온보딩) | **web-design** |
| `docs/**`, `agent-log*`, `README.md` | **PM** |

- IPC 메시지 스키마는 backend↔frontend **선합의**, PM 조율
- `POSE`/`LEAF`/`EXPR`/`MOTION`/`BUBBLE`/`GARDEN`/`AGENT_TYPE`/`TRAY`는 HTML 원본에서 **이식만** (재설계 금지)

## IPC 계약 v1 (1단계, PM 확정 2026-09-15)

- 공유 파일 `shared/ipc.ts` — 채널 상수 `IPC.overlaySetIgnoreMouse` + `GeurusApi` 타입 + `window.geurus?: GeurusApi` 전역 선언(선택 속성)
- 채널 `overlay:set-ignore-mouse` — renderer→main, `ipcRenderer.send`, payload `boolean` (`true` = 클릭 통과)
- preload: `contextBridge.exposeInMainWorld('geurus', { setIgnoreMouseEvents(ignore) })` — **이 함수 하나만** 노출
- main 핸들러(`electron/ignoreMouse.ts`): 창 존재·미파괴 + `event.sender === overlay.webContents` + `typeof payload === 'boolean'`일 때만 적용. `true` → `setIgnoreMouseEvents(true, { forward: true })`, `false` → `setIgnoreMouseEvents(false)`
- 렌더러(`src/overlay/hitTracker.ts`): 히트 상태가 **바뀔 때만** 전송. 마운트 시 `sync()`로 `true` 1회. `mouseleave`·cleanup 시 안에 있었으면 `true`
- 복구 책임 분담: main이 새 문서 커밋(`did-navigate`)·크래시에서 `true` 복귀, 렌더러가 마운트 `sync()` — **이중 복구** ([architecture.md](architecture.md))

## 사용자 확정 조건 (창)

- 초기 위치: 주 디스플레이 작업 영역 우하단 **임시** 배치. **좌표 하드코딩 금지** → `screen.getPrimaryDisplay().workArea` 기준 (`electron/overlayBounds.ts` `bottomRightPosition`, 360×240, 여백 16)
- **창 위치 저장·복원 금지** — 멀티모니터 정책 없이 저장하면 모니터 분리 시 화면 밖에 뜸. 4단계에서 정책과 함께
- 포커스: 실행 시 포커스를 가져가지 않음(`show:false` → `showInactive()`)
- **그루 클릭 시 포커스 정책(`focusable`) — 보류 확정** [2026-09-16]
  - 1단계는 클릭해도 하는 일이 없어 지금 정할 필요가 없음. 현 상태(클릭 시 앱이 활성화됨) 유지
  - **2단계에서 "클릭하면 무엇을 할지"가 정해질 때 함께 결정**한다
  - 그때 qa가 실측할 것: `focusable:false`에서 클릭이 정상 수신되는지, 앱 활성화가 실제로 억제되는지 (현재는 **추정**)
  - 판단 재료: 클릭 목적이 5단계 Herdr pane 점프면 Geurus가 중간에 활성화될 필요가 없음(이중 전환) ↔ 4단계 드래그 그립·정원 패널 조작, 단축키·입력이 필요해지면 `focusable:false`는 뒤집어야 함

## 다음 단계 합의 필요

- 그루 클릭 동작과 `focusable` 정책은 해당 사용자 인터랙션을 만들 때 결정한다. 2단계 데이터 레이어에는 클릭 UI를 추가하지 않는다

## IPC 계약 v2 (2단계 데이터 레이어, backend↔frontend 합의 2026-09-18)

- `shared/ipc.ts`는 backend가 소유한다. `window.geurus.subscribeAgentSnapshot(listener): () => void`로 **전체 스냅샷**을 구독하고 해제한다. preload는 listener 등록 뒤 최초 snapshot을 요청하고, 해제 시 해당 wrapper listener만 제거한다
- 스냅샷: `{ revision: number, agents: AgentSnapshot[], issues: MonitorIssue[] }`. main이 실제 값 변화마다 단조 증가 revision을 부여한다. renderer는 `revision <= lastRevision`을 무시하며 새 구독·reload 때 lastRevision을 초기화한다
- 에이전트: `{ projectId, projectName, sessionId, agentId, toolUseId, agentType, description, spawnDepth, status, currentTool }`. `toolUseId`·`agentType`·`description`·`spawnDepth`·`currentTool`은 없으면 `null`; status는 `'async_launched' | 'completed' | 'abnormal' | 'unknown'`
- renderer 식별 키는 `(projectId, sessionId, agentId)` 튜플. `projectId`는 검증된 레코드 `cwd`를 main에서 안정 ID로 매핑하고, `projectName`은 그 basename. 인코딩 디렉터리명을 경로로 역변환하지 않는다
- `currentTool`은 자식 JSONL에서 가장 나중에 등장한 **미결** `tool_use` 이름 또는 `null`인 대표값이며 유일한 실행 도구라는 뜻이 아니다. `async_launched`도 실행 완료나 현재 활동 확정이 아니다
- `abnormal`은 실제 종료 알림에서 `completed` 외 status를 관측한 때만. meta 누락·부분 JSONL·일시적 파일 부재·무활동만으로 종료를 추정하지 않고 `unknown` 또는 마지막 유효 상태를 유지한다
- issue는 `{ sourceKind: 'projects' | 'session' | 'meta' | 'agent-transcript' | 'parent-transcript', code: 'permission-denied' | 'read-failed' | 'invalid-json' | 'invalid-record' | 'missing-cwd', agentKey?: string }`. 절대경로·원문 프롬프트·오류 원문을 IPC에 싣지 않는다
- main은 `~/.claude/projects` 아래 실경로만 읽고 symlink 탈출을 막는다. 훅·Claude 설정을 수정하지 않는다. renderer는 `window.geurus`가 없을 때 빈 데이터로 안전하게 동작한다
- 2단계는 데이터·IPC 구독 연결까지. 새 화면·노출 상태 문구·클릭 동작·Herdr 연동은 포함하지 않는다

### v2.1 — 첫 전체 스캔 완료 신호 (backend 2026-12-02, PR #6 B1/D1 대응)

- 스냅샷에 `initialScanComplete: boolean` 추가 → `{ revision, agents, issues, initialScanComplete }`
- **true**: projects 루트를 읽어 첫 `discoverAll`이 찾은 모든 세션을 한 번씩 스캔(meta·부모 JSONL·자식 JSONL 결합)한 뒤. 개별 파일 읽기 실패는 issue로 보고하고 해당 세션은 「시도 완료」로 친다. true인 첫 스냅샷의 agents가 「앱 시작 시점에 이미 있던 기록」의 완전한 목록이다
- **false**: 첫 스캔 전 자리표시자(revision 0), 스캔 도중 issue만 바뀐 중간 스냅샷, projects 루트가 없거나 읽기 권한이 없어 1초 간격으로 재시도하는 동안(루트가 생기고 첫 스캔이 끝나면 true)
- 단조: main 프로세스 수명 동안 true → false로 돌아가지 않는다. false→true 전환은 agents·issues가 같아도 새 revision으로 보낸다(빈 루트면 rev 1 = `{ agents: [], initialScanComplete: true }`). 앱 재시작은 false부터, 렌더러 reload·재구독은 main의 현재 스냅샷(이미 true면 true)을 받는다
- 보내는 순서(실데이터): 구독 요청 응답 `rev 0 · [] · false` → (접근 오류 issue가 있으면) `rev 1.. · [] · issues · false` 중간 스냅샷 0개 이상 → `rev N · 전체 agents · true` → 이후 변화마다 `true`
- 렌더러 규칙(frontend 몫): 「이미 지난 기록」 기준선은 `initialScanComplete === true`인 첫 스냅샷으로 잡는다. revision ≥ 0만으로 기준선을 잡지 않는다
- 기존 계약(revision 단조 증가·`revision <= last` 무시·구독/해제·오버레이 외 webContents 요청 거부·preload 브리지 시그니처)은 그대로다

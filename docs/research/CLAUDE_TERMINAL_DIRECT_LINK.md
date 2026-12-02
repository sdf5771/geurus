# Herdr 없이 Claude 세션을 Apple Terminal 탭에 연결하는 조사

확인일: 2026-09-18 (Asia/Seoul) · 범위: macOS Apple Terminal, 현재 설치된 Claude Code 2.1.275. 이 문서는 연결 가능성을 조사한다. 앱의 연결 정책이나 구현을 확정하지 않는다.

## 조사 질문과 판단 기준

Geurus의 JSONL 부모 `sessionId`를 **현재 실행 중인** Apple Terminal의 정확한 탭까지 독립적으로 연결할 수 있는가? 합격 조건은 `sessionId → Claude PID → TTY → Terminal tab/window`의 각 단계가 동일 시점에 일대일로 검증되고, 다른 세션으로 오이동하지 않는 것이다. 종료·재시작·복수 탭에서는 연결을 다시 검증해야 한다. Herdr는 이 경로의 전제 조건이 아니다.

## 요약

1. **부분 확인:** 현재 기기의 Terminal 스크립팅 사전은 탭 `tty`와 창 `id`·`selected tab`을 노출하며, `ps`에서 Claude 프로세스별 TTY가 보인다. 따라서 **PID를 이미 정확히 안다면** 실행 중 탭을 찾는 경로가 있다.
2. **핵심 미확인:** Claude의 JSONL `sessionId`가 해당 PID/TTY에 자동 노출된다는 공식 계약은 찾지 못했다. 현재 자료만으로 `sessionId → PID`를 일반적으로 보장할 수 없으며, 앱에 자동 점프를 넣어서는 안 된다.
3. **조건부 대안:** CLI의 `--session-id`/`--resume`처럼 실행 인자에 ID가 명시된 일부 프로세스는 후보가 될 수 있으나 일반 실행을 포괄하지 않는다. Claude의 `CLAUDE_CODE_SESSION_ID`는 **도구·훅·MCP subprocess**에서 제공된다는 계약이며 외부 Geurus가 부모 Claude 프로세스에서 읽을 수 있다는 계약이 아니다. 훅 설치는 현재 프로젝트 범위에서 금지되어 있다.

## 근거표

| 주장 | 출처·확인 날짜 | 등급 |
|---|---|---|
| Apple Terminal의 로컬 스크립팅 사전에는 `window.id`, `window.tabs`, `window.selected tab`, `tab.tty`, `tab.selected`가 있다. `tab.contents`/`history`도 있지만 프롬프트 노출 위험으로 사용하지 않는다. 탭 자체의 안정적 `id`는 사전에서 확인되지 않았다. | 로컬 `/System/Applications/Utilities/Terminal.app`에 `sdef` 조회, 2026-09-18; Apple은 [Terminal의 스크립트 가능성](https://developer.apple.com/library/archive/documentation/LanguagesUtilities/Conceptual/MacAutomationScriptingGuide/CallCommandLineUtilities.html)을 문서화 | 확인됨 |
| 현재 로컬 `ps -axo pid,ppid,tty,comm`에서 Terminal 프로세스 하나와 TTY가 있는 Claude 프로세스 8개를 관찰했다. PID·TTY·명령명만 관찰했고 세션 ID나 프롬프트는 기록하지 않았다. 이 표본만으로 모든 Claude 프로세스가 Terminal 탭이라는 결론은 불가하다. | 로컬 읽기 전용 관찰, 2026-09-18; [Apple 명령줄 안내](https://developer.apple.com/library/archive/documentation/OpenSource/Conceptual/ShellScripting/CommandLInePrimer/CommandLine.html) | 확인됨 |
| 설치된 `claude --help`는 `--session-id <uuid>`, `--resume [value]`, `--fork-session`을 안내한다. 실행 인자에 ID가 있을 때만 프로세스 명령줄에서 식별자 후보를 얻을 수 있다. `--fork-session`은 다른 ID를 만든다. | 로컬 Claude Code 2.1.275 `claude --help`, 2026-09-18; [Claude CLI 참조](https://code.claude.com/docs/en/cli-reference) | 확인됨 |
| `CLAUDE_CODE_SESSION_ID`는 Bash/PowerShell 도구, 훅, stdio MCP **subprocess**에서 자동 제공되며 `/clear`와 `--resume`에 따른 갱신 규칙이 있다. 외부 앱의 임의 프로세스 열거 인터페이스로 문서화되어 있지 않다. | [Claude 환경 변수](https://code.claude.com/docs/en/env-vars), 2026-09-18 | 확인됨 |
| Claude 훅 입력에는 `session_id`와 transcript 경로가 있으나 프로젝트는 `~/.claude/` 읽기 전용·훅 설치 금지다. 이 문서에서 훅은 구현 후보가 아니다. | [Claude 훅 참조](https://code.claude.com/docs/en/hooks), 2026-09-18; 저장소 `agent-log.md`, 2026-09-18 | 확인됨 |
| AppleScript `activate`는 앱을 전면으로 가져온다. 특정 탭 선택은 Terminal 사전의 `tab.selected`로 **가능할 것으로 보이나**, 실제 현재 버전에서 접근 권한·Spaces·전체 화면 동작은 실측 전이다. | [AppleScript `activate`](https://developer.apple.com/library/archive/documentation/AppleScript/Conceptual/AppleScriptLangGuide/reference/ASLR_cmds.html), 로컬 Terminal `sdef`, 2026-09-18 | 추정 |
| 앱이 Apple Events로 Terminal을 제어하려면 개인정보 사용 설명과 Automation 권한 경로를 검토해야 한다. GUI 클릭을 System Events로 구현한다면 별도 Accessibility 허가가 필요하다. | [Apple `NSAppleEventsUsageDescription`](https://developer.apple.com/documentation/bundleresources/information-property-list/nsappleeventsusagedescription), [Apple GUI 스크립팅](https://developer.apple.com/library/archive/documentation/LanguagesUtilities/Conceptual/MacAutomationScriptingGuide/AutomatetheUserInterface.html), 2026-09-18 | 확인됨 |

## 연결 단계와 실패 경계

| 단계 | 현재 증거 | 실패 조건 |
|---|---|---|
| M2 부모 `sessionId` → 현재 Claude PID | **미확인.** JSONL ID는 저장 파일 식별자다. `--resume`/`--session-id` 명시 실행은 일부 단서일 뿐, 일반 실행·`/clear`·fork를 포괄하지 않는다. `lsof`의 JSONL 열린 파일도 지속성 미확인. | 후보 0개/2개 이상, ID 갱신, 파일이 닫힘, 권한 거부, 프로세스 재사용 |
| PID → TTY | `ps`로 현재 프로세스의 TTY를 얻을 수 있음. | 프로세스 종료, `??` TTY, 래퍼/자식 관계 변화, 오래된 PID |
| TTY → Terminal tab/window | Terminal 사전 `tab.tty`; 창 `id`, 탭은 창 안의 객체 참조. | 다른 터미널 앱, 탭 닫힘/이동, Automation 거부, 동일 TTY의 중복/불일치 |
| 탭 선택 → 앱 전면 활성화 | `tab.selected`와 `activate`의 문서·사전 단서. | 별도 OS 실측 없음. 다른 Space/전체 화면/최소화에서는 미검증 |

종료 후 JSONL은 남아도 해당 PID/TTY/탭이 없으면 원래 탭으로 이동할 수 없다. 재시작과 `--resume`은 같은 세션 ID를 다시 사용할 수 있지만 **새 PID/TTY/탭**이므로 기존 연결을 폐기하고 매번 재검증해야 한다. 같은 세션을 복수 탭에서 재개한 경우 정책은 사용자 Q2의 답을 기다린다. 이 문단은 위 공식 CLI 계약과 OS 프로세스·TTY 성질에서의 **추정**이며 실험 전까지 제품 보장이 아니다.

## 후보 비교

| 후보 | 일반 실행 포괄 | 현재 정확도 근거 | 비용·권한 | 판단 |
|---|---|---|---|---|
| **실행 인자 명시 ID + PID/TTY + Terminal 사전** | 낮음 (`--session-id`/`--resume` 명시 실행에 한정) | 부분 확인 | 프로세스 열거·Terminal Automation | 읽기 전용 PoC 우선 후보. 인자만 보고 즉시 포커스하지 말고 JSONL·현재 PID 재확인 |
| **Claude PID 열린 JSONL 파일 + TTY + Terminal 사전** | 미상 | `lsof` 유지 여부 미측정 | 프로세스 파일 열거 권한·민감 경로 취급 | 지속적으로 열려 있을 때만 후보. 파일명 외 본문 수집 금지 |
| **창 제목/현재 디렉터리/활성 프로세스명** | 높을 수 있음 | 세션 ID 고유성 없음 | 적음 | 단독 매칭 근거에서 제외 |
| **Claude 훅 등록/터미널 시작 래퍼** | 높을 수 있음 | 훅 ID 계약은 있음 | 설치·운영 부담 | 이 프로젝트의 현재 `~/.claude/` 수정·훅 금지 제약으로 제외 |
| **Herdr** | 이 조사와 독립 | 기존 backend 조사 별도 | 선택적 외부 앱 | Geurus의 직접 연결 선행 조건으로 두지 않음 |

## 작은 읽기 전용 PoC 설계 — backend/QA 후속

**현재 조사에서 PoC를 실행하지 않았다.** Terminal로 Apple Event를 보내면 권한 프롬프트가 뜰 수 있으므로 먼저 사전과 프로세스만 읽었다. 후속 PoC는 사용자가 이미 실행 중인 Terminal·Claude 세션을 대상으로 하고, 탭 생성·선택·포커스·훅·설정 변경은 하지 않는다.

1. backend가 로컬 격리 스크립트에서 M2 부모 세션 목록을 메모리 내에서만 읽는다. 프롬프트/JSONL 본문, 세션 ID 원문, 명령줄 전체를 로그나 산출물에 남기지 않는다.
2. `ps`로 Claude PID/PPID/TTY/시작 시각과 명령줄에서 **명시적** ID 인자 존재 여부만 추출한다. `lsof`는 특정 Claude PID의 열린 JSONL 파일명에 한정해 옵션으로 비교한다. CLI에 ID가 없거나 열린 파일이 없으면 `미연결`로 둔다.
3. Terminal 읽기 전용 AppleScript 질의로 창 ID·탭 TTY만 받는다. Automation 허가가 없으면 `권한 필요`로 분리한다. `contents`·`history`는 읽지 않는다.
4. 내부에서 ID→PID→TTY→탭이 일대일인 경우만 `후보`로 표시하고, 각 연결을 두 번 연속 샘플링한다. 그 사이 PID 시작 시각/TTY/탭 참조가 달라지면 무효 처리한다. UI 포커스는 하지 않는다.
5. QA는 **두 개 이상 동시 Claude 탭, 일반 실행, `--resume` 실행, 종료, 재시작, `/clear`, 탭 이동/닫힘**을 분리해 관찰한다. 실제 ID와 프롬프트는 보고하지 않고 분모·일대일 성공·모호·거부 건수만 남긴다.

**합격선:** 지원한다고 표시할 모든 사례에서 잘못된 대상 연결 **0건**, 자동 연결은 각 단계의 일대일 증거와 재검증이 있는 경우에만 허용. 일반 실행에서 `sessionId → PID`를 증명할 수 없으면 자동 직접 연결 범위를 명시 ID 실행으로 제한하거나 다른 독립 계약을 재설계해야 한다. 포커스 PoC는 이 읽기 전용 매핑이 통과한 뒤 별도로 진행한다.

## 미확인 사항과 재조사 시점

- Claude가 일반 대화형 실행에서 외부 앱에 현재 세션 ID→PID를 안정적으로 노출하는지 **미확인**. 공식 문서에서 해당 계약을 발견하지 못했다는 사실이 불가능의 증명은 아니다.
- Terminal의 읽기 전용 Apple Event 질의도 실제 Geurus 패키징/서명 상태에서 권한 프롬프트·거부가 어떻게 나타나는지 미측정. 선택·전면화·Spaces 동작도 미측정.
- `lsof`가 Claude JSONL 핸들을 지속 보유하는지 미측정. 이 경로가 실패하면 실행 인자 없는 기존 세션의 자동 연결은 근거가 없다.
- Claude Code 버전 또는 macOS Terminal 스크립팅 사전이 바뀌거나 backend PoC 결과가 나오면 재조사한다.

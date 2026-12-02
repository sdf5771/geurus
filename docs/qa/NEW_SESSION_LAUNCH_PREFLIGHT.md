# Geurus 시작 Claude 세션 → Apple Terminal 탭 연결 사전 검증

확인일: 2026-09-18 (Asia/Seoul). 범위는 **앞으로 Geurus에서 새로 시작할 대화형 Claude 세션**이다. 기존 세션 소급 연결, Herdr, Claude 훅, 제품 코드 변경은 이 검증에 포함하지 않는다. 이 문서는 실행 전 설계와 합격선을 기록한다. **Claude 세션 실행·Terminal 탭 생성·선택·전면화는 하지 않았다.**

## 확인된 계약과 한계

| 항목 | 사전 확인 | 실기기 미확인 |
|---|---|---|
| Claude CLI | 로컬 Claude Code 2.1.275 `claude --help`와 [공식 CLI 참조](https://code.claude.com/docs/en/cli-reference)는 대화형 `claude`, `--session-id <uuid>`(유효 UUID 필수), `--resume`, `--fork-session`을 안내한다. `--session-id`로 시작할 대화의 ID를 지정할 수 있다. | 해당 ID의 대화형 프로세스·JSONL이 예상 프로젝트에 생성되고, 종료·재개 때 어떻게 유지되는지 이 경로로 아직 실행 검증하지 않았다. |
| Terminal AppleScript | 현재 설치된 Terminal의 `sdef`는 `do script <text>`가 실행한 **tab 객체를 반환**하고 `in` 매개변수로 기존 tab/window를 받을 수 있음을 보인다. `window.id`, `window.selected tab`, `tab.tty`(읽기 전용), `tab.selected`가 노출된다. Apple도 [Terminal 스크립트 가능성](https://developer.apple.com/library/archive/documentation/LanguagesUtilities/Conceptual/MacAutomationScriptingGuide/CallCommandLineUtilities.html)을 안내한다. | 대상 창을 지정하지 않은 `do script`가 실제로 새 탭/창 중 무엇을 만드는지, 반환 객체를 Electron 측에서 어떻게 안전하게 재조회할지, Spaces·최소화·전체 화면에서 전환이 정확한지 미측정이다. 탭에는 안정적인 고유 ID가 사전에 노출되지 않는다. |
| 권한 | Terminal에 Apple Event를 보내면 macOS [자동화 권한](https://support.apple.com/en-by/guide/mac-help/mchl07817563/mac)이 적용된다. 패키징 앱은 [`NSAppleEventsUsageDescription`](https://developer.apple.com/documentation/bundleresources/information-property-list/nsappleeventsusagedescription) 설정 검토가 필요하다. | 개발 실행 주체와 서명된 앱 각각의 허가 프롬프트·거부 처리, 앱 재서명 뒤 권한 동작은 미측정이다. AppleScript 객체 선택만 쓰는 경우 Accessibility 권한이 필요한지는 단정하지 않는다. GUI 스크립팅으로 대체하면 별도 권한을 검토한다. |

현재 M2 snapshot의 그루 키는 `(projectId, sessionId, agentId)`이고 클릭 대상은 부모 `sessionId`이다. 기존 읽기 전용 조사에서 일반 기존 세션 36개는 Terminal 탭까지 일대일 연결된 사례가 0개였다([결과](TERMINAL_SESSION_MAPPING_POC.md)). 새 경로는 Geurus가 시작 전에 UUID를 정하고, 해당 실행에서 반환된 탭을 등록한다는 점이 다르다. 이 차이가 정확성을 보장하는지는 다음 실험에서 검증해야 한다.

## 구현 후보 계약 — 아직 승인된 제품 동작이 아님

1. Electron main에서 암호학적 UUID를 생성하고 UUID 형식을 검증한다. 재사용·충돌을 거부한다. 프로젝트 작업 디렉터리와 `claude` 실행 파일을 확인한다. `--continue`, `--resume`, `--fork-session`, `-p`, 초기 프롬프트, 기타 임의 셸 구문을 함께 받지 않는 **새 대화 전용** 요청을 정의한다. 호출 시 사용자에게 보이는 명령은 Geurus가 고정한 최소 인자만 사용한다.
2. Terminal `do script`에 보낼 명령은 검증된 실행 파일·작업 디렉터리·UUID로만 조합한다. `do script`의 입력은 **셸 문자열**이므로 경로를 이어 붙이기 전에 POSIX 셸 단일 인자 인용을 적용하고, AppleScript에는 별도 argv 또는 안전하게 인코딩한 문자열로 넘긴다. renderer 입력이나 프로젝트명/프롬프트를 그대로 셸 명령에 삽입하지 않는다. 비밀번호·토큰·프롬프트를 인자·로그에 넣지 않는다. macOS Terminal의 셸 초기화로 `PATH`가 달라질 수 있으므로 검증한 실행 파일의 절대 경로를 사용한다.
3. `do script`의 반환 탭을 근거로 **후보** `(sessionId, Terminal bundle ID, window ID, tab TTY, 생성 시각)`를 main 메모리에 기록한다. 반환 즉시 탭의 현재 창/TTY를 다시 읽고, 실행된 Claude 프로세스의 `--session-id`·PID 시작 시각·TTY, 해당 프로젝트 JSONL 파일명을 **서로 독립적으로** 대조한다. `do script` 성공만으로 연결을 `ready`로 올리지 않는다. `tab.tty`가 아직 비어 있거나 Claude 시작 전이면 `pending`으로 두고 제한된 시간 내 재시도한다.
4. 클릭 직전에는 앱의 메모리 연결, 현재 M2 부모 `sessionId`, 살아 있는 Claude PID와 시작 시각, PID→TTY, Terminal window/TTY, 대상 탭이 **각각 하나**인지 다시 확인한다. 탭 순서는 식별자가 아니다. 하나라도 없거나 중복·불일치면 포커스를 건드리지 않고 `unavailable`/`ambiguous`/`permission-denied` 등 결과만 반환한다. 프로젝트명·창 제목·최근 선택 탭·`async_launched` 상태를 단독 근거로 삼지 않는다.
5. 탭 닫힘, Claude 종료, 프로세스 재시작, Terminal 재실행, 권한 철회, JSONL의 현 세션 ID 변경이 확인되면 연결을 폐기한다. Geurus 재시작 뒤의 자동 복구는 이 범위에서 지원하지 않는다. 같은 ID로 `--resume`한 별도 탭은 새 연결으로 자동 간주하지 않는다. 복수 검증 대상 정책은 사용자 결정 전이므로 자동 선택하지 않는다.
6. **`/clear`는 핵심 미해결 위험이다.** [공식 환경 변수 문서](https://code.claude.com/docs/en/env-vars)는 Claude 내부 subprocess의 세션 ID가 `/clear` 뒤 갱신된다고 명시한다. 외부 Geurus가 훅 없이 이를 즉시 알 수 있다는 계약은 없다. 시작 인자의 구 ID, 살아 있는 PID/TTY, 남아 있는 구 JSONL만으로 현재 대화가 여전히 구 ID라는 증거가 되지 않는다. `/clear` 후 새 ID로의 자동 재등록을 실증하기 전까지 이 경로의 정확한 클릭 이동은 **합격 처리할 수 없다**. ID 갱신을 감지할 수 없다면 제품 범위에서 `/clear` 사용 후 연결을 보장하지 않는다고 명시하고, 오이동을 막을 추가 검증 또는 사용자 재시작 흐름을 설계해야 한다.

## 비용·화면 변경 없는 현재 검증과 다음 실험

이번 사전 검증은 `claude --version`, `claude --help`, Terminal `sdef`, 기존 읽기 전용 PoC와 문서 확인만 했다. UUID 생성, 명령 인용, 반환 객체/TTY 파싱은 순수 함수 mock으로 검사할 수 있다. 실제 세션, `do script`, Apple Event 전송, 권한 요청, 탭 선택은 실행하지 않았다. 따라서 등록·포커스·`/clear` 결과를 실증했다고 주장하지 않는다.

| 순서 | 다음 검증 | 합격선 |
|---|---|---|
| 1. 무부작용 단위 검증 | UUID 형식/중복, 경로 공백·따옴표·개행·셸 메타문자 인용, AppleScript argv 전달, 창 ID/TTY 파싱, 0·2개 후보·PID 재사용·권한 거부 mock | 실제 명령 실행 없이 셸 주입 0건, 잘못된 대상 `ready` 0건, 오류에는 원문 ID·명령줄·절대경로 없음 |
| 2. 명시적 실기기 발사 PoC | 사용자가 시작을 요청한 뒤 시험 프로젝트에서 **새** 대화형 세션 1개를 Geurus 경로로 열고 반환 탭/CLI 인자/PID/TTY/JSONL을 비교 | 동일 UUID와 단일 탭을 두 번 연속 확인; 부팅 지연·사용자 취소·권한 거부는 안전 실패 |
| 3. 수명주기 PoC | 두 세션 동시 실행, 탭 닫힘·이동, Claude 종료·재시작, `/clear`, Terminal 재시작, Geurus 재시작, 권한 철회 | 잘못된 탭 활성화 0건. 특히 `/clear` 후 구 ID 클릭은 이동하지 않고, 새 ID를 증명했을 때만 재등록 |
| 4. 포커스 PoC | 매핑이 통과한 뒤에만 탭 선택/Terminal 전면화; 다른 Space·전체 화면·최소화·보조 모니터 포함 | 클릭한 그루의 **검증된 단일 탭만** 전면화. 다른 세션 전환 0건, 클릭 통과·드래그 회귀 없음 |

QA 증거는 케이스별 건수와 통과/실패만 기록한다. 세션 UUID 원문, 셸 명령, 작업 디렉터리, 프롬프트, Terminal 내용·히스토리는 저장하거나 출력하지 않는다. 애플리케이션 로그에도 이 원칙을 적용한다.

## PM·후속 구현에 전달할 미결 사항

- 복수 탭이 한 세션에 대응하는 경우 사용자 정책은 아직 없다. `first`/`frontmost` 같은 암묵적 선택을 구현하지 않는다.
- 기존 Terminal 세션 연결은 사용자 선택상 필수가 아니다. 이번 조사의 0/36 결과를 새 세션 발사 경로의 성공 증거로 사용하지 않는다.
- `--session-id`와 Terminal `do script`의 **각자 문서화된 동작**은 확인됐지만, 결합된 세션↔탭 연결·`/clear` 갱신·포커스는 실기기 PoC 전까지 미확정이다.
- 화면 시작 액션과 오류 문구, 시작 디렉터리 선택은 product-planner/web-design과 먼저 합의해야 한다. 이 문서는 UI를 정하지 않는다.

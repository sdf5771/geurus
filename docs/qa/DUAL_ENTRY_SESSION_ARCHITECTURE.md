# 메뉴바·터미널 명령 공통 Claude 세션 시작 구조 검토

확인일: 2026-09-18. 사용자 확정 범위는 **Geurus에서 새로 시작한 세션만**, **메뉴바와 터미널 명령 둘 다**, **Apple Terminal 먼저**다. Herdr는 의존하지 않는다. 이 문서는 구현 전 아키텍처 제안과 실증 관문이다. Claude 세션·Terminal 탭 실행/전면화, 소켓 생성, 설정·훅 변경은 하지 않았다. Figma URL은 제공되지 않았다.

## 현 코드와 실증된 범위

- `electron/main.ts`는 Electron main, overlay, M2 `AgentMonitor`와 renderer IPC를 소유한다. 배포 실행에서 `requestSingleInstanceLock()`을 쓰지만 Vite 개발 실행에서는 재시작 경합 때문에 잠금을 생략한다. 현재 외부 CLI 요청을 받는 통로가 없다.
- `electron/tray.ts`는 `종료`만 제공한다. 시작 메뉴, 폴더 선택, 진행/오류 화면은 없다. 입력 UI를 추가하면 현재 제거된 macOS 앱 메뉴의 최소 편집 역할도 검토해야 한다.
- `package.json`에는 `dev`/`build`/`start`는 있지만 설치형 CLI 진입점, `bin`, 앱 패키징·서명·설치 스크립트가 없다. 현재 `electron`은 개발 의존성이다. `npm start`는 개발 작업 트리 실행이며 사용자용 CLI 설치 계약이 아니다.
- [시작 명세](../plans/GEURUS_SESSION_LAUNCH.md)와 [사전 검증](NEW_SESSION_LAUNCH_PREFLIGHT.md)은 Claude CLI의 명시적 UUID와 Terminal `do script` 반환 탭을 **각각** 확인했다. UUID↔프로세스↔TTY↔탭의 결합, 포커스, `/clear` 감지는 실기기에서 확인하지 않았다.

## 권장 경계: main이 시작·검증·등록을 전부 소유

두 진입점은 `LaunchRequest`를 같은 `SessionLaunchService.start()`에 전달한다. 메뉴바는 main 내부 호출, 터미널 명령은 별도 CLI 클라이언트가 **실행 중인 main에 로컬 IPC 요청**을 보낸다. CLI가 직접 `claude` 또는 Terminal AppleScript를 실행하지 않는다. 이 구조에서 UUID 발급, 작업 폴더·실행 파일 확인, Terminal 반환 탭 수집, 프로세스/TTY/JSONL 대조, 메모리 등록, 클릭 직전 재검증이 한 프로세스에서 일어난다. M2 JSONL 관찰은 기존처럼 읽기 전용이다.

```ts
type LaunchRequest = {
  requestId: string // 호출 단위 무작위 ID. 재전송 중복 방지; 세션 ID와 다름
  workingDirectory: string // main이 실재·접근 가능성을 다시 검증
  terminal: 'apple-terminal'
}
type LaunchResult =
  | { status: 'ready'; connectionRef: string }
  | { status: 'pending'; connectionRef: string }
  | { status: 'failed'; reason: 'invalid-input' | 'cli-missing' | 'app-unavailable' | 'permission-denied' | 'launch-failed' | 'verification-failed' | 'ambiguous' | 'timeout' }

interface SessionLaunchService {
  start(request: LaunchRequest): Promise<LaunchResult>
  focus(connectionRef: string, parentSessionId: string): Promise<'focused' | 'unavailable' | 'ambiguous' | 'permission-denied'>
  invalidate(connectionRef: string, reason: string): void
}
```

`connectionRef`는 앱 실행 중에만 유효한 불투명 참조다. 원문 세션 UUID·작업 폴더·셸 명령·프롬프트를 CLI 응답, renderer 상태, 진단 로그에 넣지 않는다. 메뉴바/CLI 모두 호출 완료만 `ready`로 표시하지 않는다. 반환 탭과 현재 Claude 프로세스·시작 시각·TTY·해당 JSONL이 **단일 대상으로 교차 확인**돼야 한다. `pending`은 포커스 가능 상태가 아니다. 같은 `requestId` 재전송은 새 Terminal 탭을 중복 생성하지 않아야 하며, 무기한 보관 대신 앱 실행 동안 제한된 TTL과 상한을 둔다.

테스트에서는 `TerminalAdapter.launch/inspect/focus`, `ClaudeProcessAdapter.inspect`, `TranscriptAdapter.inspect`, `ConnectionRegistry`, `LocalCommandTransport`를 분리해 fake로 대체한다. `start()`가 탭 객체만으로 `ready`를 반환하거나 `focus()`가 재검증 없이 포커스를 바꾸면 실패하도록 계약 테스트를 둔다. `workingDirectory`와 `claude` 실행 파일은 main에서 재검증하고 셸 문자열 결합에는 단일 인자 인용을 적용한다. 임의 `claude` 인자·초기 프롬프트·셸 조각은 요청 스키마에 받지 않는다.

## CLI → 실행 중 앱: Unix domain socket 우선 검토

| 경로 | 적합성·한계 | 결정 |
|---|---|---|
| per-user Unix domain socket | CLI와 main 사이 요청·응답, 타임아웃, 중복 요청 ID, 상태 코드가 명확하다. 앱 실행 중인 CLI의 cwd를 명시적으로 전달할 수 있다. 소켓 파일·부모 디렉터리 권한, 오래된 소켓, 경로 길이, 앱 재시작을 처리해야 한다. | **첫 PoC 후보.** main만 listener를 만들고 CLI는 client다. 소켓을 만들었다는 뜻의 구현 확정은 아니다. |
| Electron `second-instance` + argv | 배포 모드의 단일 인스턴스 잠금을 재사용할 수 있다. 그러나 개발 모드에는 잠금이 없고, 인자 전달과 응답/실패 상태 회수가 불편하다. `process.argv`를 신뢰 경계로 다뤄야 한다. 새 실행이 시작되는 비용·동작도 검증 필요. | 요청·응답 CLI의 주 경로로 채택하지 않음. 배포 앱의 중복 실행이 들어오면 기존 창으로 단순 전달할지 별도 검토. |
| CLI가 Terminal을 직접 열고 사후 등록 | CLI가 받은 AppleScript tab 참조를 앱에 직렬화해야 하고, 프로세스 시작/앱 미실행/등록 실패 사이에 미등록 세션이 남는다. 두 구현의 명령 인용·검증이 갈라진다. | 첫 구현에서 제외. CLI는 반드시 main에 요청. |

소켓 후보는 사용자별 임시 디렉터리 안에 앱 전용 `0700` 디렉터리를 만들고 소켓 접근 권한을 제한한다. macOS 소켓 경로 길이를 고려해 짧은 파일명을 쓴다. 소켓 파일이 존재해도 상대 main이 살아 있다는 뜻으로 보지 않고 연결 시도·타임아웃 후 오래된 파일을 검증해 정리한다. **경로/파일 권한만으로 같은 사용자 UID의 모든 프로세스를 적대자로부터 막을 수 있다고 주장하지 않는다.** CLI 요청은 로컬 비신뢰 입력으로 취급하고, 경로·터미널 enum·메시지 길이·요청 빈도·중복 ID를 main에서 검사한다. 비밀 토큰을 CLI 인자나 로그에 넣지 않는다. 동일 사용자 악성 프로세스까지 위협 모델에 넣을지는 배포 전 별도 보안 판단이 필요하다.

앱 미실행 시에는 패키징된 앱의 **검증된 설치 경로**로 앱을 기동하고 제한 시간 안에 소켓 ready를 기다린 뒤 원 요청을 한 번 보낸다. 설치 경로가 없거나 개발 실행이면 `app-unavailable`로 안전 실패하며 CLI가 임의로 `npm start`나 다른 Geurus 프로세스를 띄우지 않는다. 동시 CLI 두 개의 앱 기동 경합은 배포 모드 단일 인스턴스 잠금으로 수렴시키고, 각각 고유 `requestId`를 main에서 순서화한다. dev에서 여러 앱이 떠 있을 수 있으므로 **dev 소켓 경로는 빌드/프로세스 범위로 격리**하고 CLI가 임의 인스턴스에 붙지 않게 한다. 앱이 종료되면 listener와 메모리 연결을 폐기하고 재시작 때 과거 참조를 복구하지 않는다.

## Terminal 시작과 수명주기 검증 관문

1. main이 새 UUID와 단일 시작 요청을 만든다. Terminal `do script` 반환 **tab 후보**를 받아 window ID·TTY를 즉시 읽되, Terminal의 탭 순서나 제목을 고유 식별자로 쓰지 않는다.
2. 제한된 시간 동안 새 Claude 프로세스의 PID **및 시작 시각**, 실행 인자의 해당 UUID, TTY, 해당 프로젝트의 JSONL을 교차 대조한다. 반환 탭의 현재 TTY와 PID TTY가 일치하고 후보가 하나일 때만 `ready`로 만든다. 실제 AppleScript 결과 형식·권한·새 창/탭 생성 동작은 PoC 대상이다.
3. 그루 클릭 시 M2 부모 세션 ID와 registry의 ID, 살아 있는 PID/시작 시각, 현재 TTY와 동일 Terminal 탭, 현재 세션 ID 증거를 **다시** 대조한다. 하나라도 불명확하면 포커스하지 않는다. 클릭과 드래그 구분은 기존 [입력 명세](../plans/CLICK_DRAG_INTERACTION.md)를 따른다.
4. 탭/Claude 종료·PID 재사용·TTY 변경·Terminal 재실행·권한 거부는 연결을 무효화한다. 앱 재시작은 모든 연결을 폐기한다. `--resume`은 예전 연결을 재사용하지 않으며 Geurus 새 시작 흐름에서 다시 검증해야 한다.
5. **`/clear`가 go/no-go 핵심이다.** 훅·Terminal 출력·프롬프트를 읽지 않으면서 외부에서 현재 세션 ID 변경을 클릭 전에 입증하는 수단은 아직 없다. 과거 시작 UUID, 살아 있는 PID/TTY, 남은 JSONL은 `/clear` 뒤의 현재 ID를 증명하지 못한다. `TranscriptAdapter`가 현재 ID 전환을 즉시·유일하게 식별할 수 있는지 실기기 PoC로 확인한다. 실패하면 `ready` 클릭 이동을 출시할 수 없으며, 재시작 안내 또는 사용자가 명시적으로 재연결하는 별도 제품 결정을 받아야 한다. 단지 `/clear` 뒤 자동 갱신을 지원하지 않는다고 표시하는 것만으로 오이동 방지가 입증되지는 않는다.
6. 동일 부모 세션에 검증된 탭이 여럿이면 **복수 대상 정책(Q2) 미결**로 `ambiguous`를 반환한다. 최근 탭·맨 앞 탭을 고르지 않는다.

## 패키징·설치 전제

현재 저장소에는 사용자용 `.app` 패키징·서명·CLI 설치 경로가 없다. 따라서 `geurus start`를 배포 명령으로 약속할 수 없다. 패키징을 설계할 때는 `.app` 안의 별도 Node 실행 파일 또는 작은 런처를 CLI로 동봉할지, 명시적 사용자 설치로 PATH의 `geurus`를 만들지 결정해야 한다. 앱 위치가 바뀌거나 여러 Geurus 빌드가 있으면 CLI가 임의 앱을 고르지 않아야 한다. 개발 단계의 `node scripts/...` 클라이언트는 **로컬 IPC PoC 전용**으로만 취급한다. 코드 서명·notarization, Apple Events 사용 설명·권한, CLI 설치/제거는 별도 배포 검증이 필요하다.

## 단계별 PoC와 합격선

| 순서 | 실행 | 합격선 |
|---|---|---|
| 1. 순수 mock | 동일 서비스에 메뉴바와 CLI transport가 같은 `LaunchRequest`를 전달; 잘못된 경로/enum/메시지 길이, 중복 ID, 동시 요청, 앱 없음/소켓 지연, 0·2개 탭, PID 재사용, 권한 거부 | 실제 실행 없이 중복 탭 0, 검증 전 `ready` 0, 잘못된 포커스 호출 0. 결과·로그에 원문 세션 ID/절대 사용자 경로/프롬프트/명령줄 0. |
| 2. 로컬 IPC | 개발 main 한 인스턴스와 모의 launch service로 CLI 요청·응답·타임아웃·앱 종료/재시작을 확인 | CLI가 올바른 main만 찾고 앱 미실행/다중 dev 인스턴스는 안전 실패. 실제 Terminal·Claude 실행 없음. |
| 3. Apple Terminal 새 세션 | 사용자가 명시적으로 시험 폴더를 선택한 뒤 메뉴바와 CLI 각각 1회 실행. 반환 tab, PID/시작 시각, TTY, JSONL·UUID를 앱 내부에서 비교 | 두 진입점 모두 같은 검증 로직으로 단일 연결을 두 번 재현. 권한 거부/실패에서 임의 탭 이동 0. 기록은 건수·상태만. |
| 4. 수명주기·포커스 | 두 세션 동시 실행, `/clear`, 종료, 탭 닫기, Terminal·앱 재시작, 다른 Space/전체 화면/모니터, 권한 철회, 드래그 후 클릭 | 클릭한 그루의 검증된 **단일** 탭만 전면화, 오이동 0. `/clear` 뒤 구 연결은 이동 0; 현재 ID를 증명하지 못하면 출시 보류. |

실기기 PoC는 사용자의 명시적인 새 세션 시작 요청이 있을 때만 시행한다. QA 증거에는 UUID 원문, 절대 작업 경로, AppleScript/셸 명령, 터미널 내용·히스토리·프롬프트를 저장하지 않는다. 이 문서 작성 자체는 해당 PoC를 수행한 것으로 간주하지 않는다.

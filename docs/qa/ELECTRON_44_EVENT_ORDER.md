# Electron 44 탐색·크래시 이벤트 순서 재측정

> 2026-09-18 · macOS · Electron 44.4.1 · Node 24 · 숨김 `BrowserWindow` 단독 실행

## 방법

로컬 `file://` 문서를 연 최소 Electron 앱에서 `webContents` 이벤트를 등록하고, 각 시나리오를 순서대로 실행했다. 외부 탐색은 `will-navigate`에서 `preventDefault()`로 차단했다. 크래시는 `forcefullyCrashRenderer()`로 발생시키고 `render-process-gone` 후 `webContents.reload()`를 호출했다. 이 방법은 운영체제의 실제 마우스 클릭을 자동화하지 않는다.

## 관측 순서

| 시나리오 | Electron 44.4.1 관측 |
|---|---|
| 최초 `loadFile()` | `did-start-loading` → `did-start-navigation` → `did-frame-navigate` → **`did-navigate`** → `dom-ready` → `did-finish-load` → `did-stop-loading` |
| 차단된 외부 `location.href` | `did-start-loading` → `did-start-navigation` → `will-navigate`(차단) → `did-stop-loading`; **`did-navigate` 없음** |
| 렌더러 `location.reload()` | `did-start-loading` → `did-start-navigation` → `will-navigate` → `did-frame-navigate` → **`did-navigate`** → `dom-ready` → `did-finish-load` → `did-stop-loading` |
| 메인 `webContents.reload()` | `did-start-loading` → `did-start-navigation` → `did-frame-navigate` → **`did-navigate`** → `dom-ready` → `did-finish-load` → `did-stop-loading`; **`will-navigate` 없음** |
| `location.hash` | `did-start-loading` → `did-start-navigation`(`isInPlace: true`) → `did-navigate-in-page` → `did-stop-loading`; **`will-navigate`·`did-navigate` 없음** |
| `history.pushState()` | `did-start-loading` → `did-start-navigation`(`isInPlace: true`) → `did-navigate-in-page` → `did-stop-loading`; **`will-navigate`·`did-navigate` 없음** |
| `forcefullyCrashRenderer()` 후 메인 reload | `render-process-gone`(`reason: killed`, `exitCode: 2`) → `did-start-loading` → `did-start-navigation` → `did-frame-navigate` → **`did-navigate`** → `dom-ready` → `did-finish-load` → `did-stop-loading` |

`agent-log/architecture.md`의 Electron 30.5.1 실측 순서와 클릭 통과 복구에 영향을 주는 이벤트 관계가 같다. 특히 `did-start-loading`과 `did-start-navigation`은 차단 여부를 알 수 있는 `will-navigate`보다 먼저 발생한다. 따라서 `electron/overlayRecovery.ts`의 **문서 커밋 시 `did-navigate`에서 복귀, 프로세스 종료 시 `render-process-gone`에서 즉시 복귀** 설계를 유지한다. 강제 크래시의 `killed` 사유는 현재 재로드 허용 집합에 포함된다. 코드 변경은 필요하지 않았다.

## 검증과 남은 확인

- `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test -- --run electron/overlayRecovery.test.ts`: 18개 통과.
- 측정 앱은 종료 코드 0으로 끝났고, 이후 측정 앱 Electron 프로세스가 남지 않았다.
- 실제 그루 창의 클릭 통과, 렌더러 IPC 타이밍, Space 전환은 사람이 [`M1_MANUAL_CHECKLIST.md`](M1_MANUAL_CHECKLIST.md)에서 확인해야 한다. 숨김 창의 이벤트 측정은 이를 대신하지 않는다.

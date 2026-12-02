# Electron 44 업그레이드 환경 검증 (2026-09-18)

## 범위

- 개발 머신: macOS 26.5.1, arm64. 시스템 기본 Node는 v23.11.0으로 유지하고, Homebrew `node@24` v24.21.0을 작업 명령의 `PATH` 앞에 넣어 사용했다.
- 의존성: Electron 30.5.1 → 44.4.1, Vite 5.4.21 → 7.3.6, Vitest 2.1.9 → 4.1.11, `@types/node` 20 → 24.13.5. 애플리케이션 코드는 변경하지 않았다.
- Electron 44의 요구 macOS는 13 이상이며 이 머신은 충족한다. 지원 정책은 최신 3개 안정 메이저 버전이다.

## WindowServer 관측

Electron 30과 44를 각각 **단독 실행**하고 WindowServer PID 397의 `%CPU`와 RSS(KB)를 2초 간격으로 5회 읽었다. 두 앱 실행 사이에는 이전 앱 프로세스가 종료됐음을 확인했다.

| 버전 | 실행 전 CPU / RSS | 실행 중 CPU 5회(%) | 실행 중 RSS 범위(KB) |
|---|---:|---|---:|
| 30.5.1 | 29.5 / 127952 | 26.3, 28.8, 17.8, 25.4, 45.2 | 124784–148256 |
| 44.4.1 | 30.7 / 154512 | 29.0, 32.7, 39.9, 38.1, 25.9 | 147008–147328 |

WindowServer는 다른 화면 활동도 처리한다. 이 짧은 전체 프로세스 측정으로 Geurus의 GPU 부하 개선 또는 악화를 판정할 수 없다. 두 버전 모두 앱 시작과 종료는 성공했고, 종료 후 Geurus Electron 프로세스는 남지 않았다. 실제 클릭 통과·Space·픽셀 선명도는 `M1_MANUAL_CHECKLIST.md`로 별도 확인해야 한다.

## 자동 검증

| 명령 (Node 24) | 결과 |
|---|---|
| `npm test` | 14개 파일, 240개 테스트 통과 |
| `npm run typecheck` | 통과 |
| `npm run build` | 렌더러·main·preload 빌드 통과 |
| `npm run snapshot:check` | 원본 16 applyLeaf + 112 compose 일치 |
| `npm audit --audit-level=low` | 취약점 0건 |

## 롤백

업그레이드 커밋 전이라면 `package.json`과 `package-lock.json`의 이번 변경만 되돌린 뒤, 기존 Node 환경에서 `npm ci`를 실행한다. 커밋 후에는 해당 두 파일을 이전 리비전으로 되돌리는 커밋을 만들고 `npm ci`를 실행한다. 앱 데이터나 원격 인프라 변경은 없다.

## 근거

- [Electron 지원 정책](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)
- [Electron 44 릴리스 일정](https://releases.electronjs.org/schedule)
- [Electron 44 macOS 요구사항](https://releases.electronjs.org/release/v44.0.0)
- [Node 24 LTS 상태](https://nodejs.org/en/about/previous-releases)

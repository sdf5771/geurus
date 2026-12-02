# 제품 범위 · 마일스톤

> 최종 갱신: 2026-12-02 · 정본: `docs/GEURUS_PROJECT_CONTEXT.md` 1~2절

## 프로젝트

- **Geurus** — Claude Code 서브에이전트를 캐릭터 「그루」로 띄우는 macOS 데스크톱 오버레이. *"에이전트 하나, 그루 하나."*
- 저장소 `github.com/sdf5771/geurus` (기본 브랜치 `main`) · 형제 프로젝트 GitGrove(`sdf5771/gitgrove`)와 캐릭터·디자인 시스템 공유
- 형태: **정원 패널 우선**(360×240). 전체 화면 로밍 보류
- Claude Code를 **관찰만** 함(읽기 전용, 훅 미설치, `~/.claude/settings.json` 미수정). LLM 호출 없음

## 마일스톤

| # | 단계 | 담당 | 상태 |
|---|---|---|---|
| 0 | 사전 조사 | — | ✅ |
| 0.5 | 디자인 시안 ①~⑦ | Claude Design | ✅ |
| 1 | 오버레이 셸 | backend → frontend → qa → review → vision | ✅ **PR #1 머지** [2026-09-16] · 수동 검증 일부 대기 |
| 2 | 데이터 레이어 (JSONL 워처 → IPC) | backend → frontend → qa → review → vision | ✅ **로컬 구현·검증 완료** [2026-09-18], 커밋·PR 전 |
| 3 | 모션 시스템 | frontend | 🟡 **로컬 구현·단위 검증 완료** [2026-12-02], 브랜치 `feat/m3-motion`(base PR #5), qa/review 전 · push/PR 전 |
| 4 | 말풍선 · 정원 패널 | frontend (신규 화면은 web-design 선행) | ⬜ |
| 5 | 배포 | infra | ⬜ |

## 1단계 확정 범위 [결정일: 2026-09-15, 사용자]

> 목적은 **기술 리스크 제거**. 투명창·클릭통과·트레이가 macOS에서 의도대로 되는지 먼저 확인하고, 통과한 뒤 그 위에 얹는다.

| 포함 | 제외 (1단계 이후) |
|---|---|
| Electron 오버레이 셸 — 투명·프레임 없음·항상 위·클릭 통과 | `AGENT_TYPE` 매핑 |
| 트레이 — **`sprout` 글리프 1종 + `종료` 메뉴만** | 트레이 상태 3종(`sprout-tall`·`sprout-alert`·타이틀·깜빡임) |
| 스프라이트 데이터 이식 `PAL`·`POSE`·`LEAF`·`EXPR` + 배율별 래스터화 | 빈/에러 상태 컴포넌트 |
| 그루 1마리 정지 렌더(`stand` + `idle`) + 히트박스 클릭 판정 | **개발용 상태 토글 — 만들지 않음** (2단계에서 실제 데이터로 검증) |

- 최초 요청 「`Geurus 마감 세트.html` 구현」은 이 범위로 조정됨. 마감 세트 중 1단계 포함은 `LEAF`/`LEAF_OFFSET`과 `TRAY_GLYPH.sprout`뿐
- 창 위치 저장·멀티모니터 정책·드래그 그립은 4단계

## 2단계(데이터 레이어) 착수 메모

- 입력: `~/.claude/projects/<enc-cwd>/<sessionId>/subagents/*.meta.json`(목록·`agentType`·`description`·`toolUseId`·`spawnDepth`) · `subagents/agent-<id>.jsonl`(실행 중 툴) · 부모 `<sessionId>.jsonl`(비동기 완료 알림). 스키마는 `docs/transcript-schema.md`
- **판정 함정 3가지**: 툴명은 `Agent`(`Task` 아님) · 서브에이전트는 별도 파일(부모에 `isSidechain` 없음) · **대부분 비동기 spawn이라 `tool_result`로 완료를 판정하면 전부 오판** → 부모의 `<task-notification>` 문자열로 판정
- 프로젝트 식별은 **레코드의 `cwd` 필드**(디렉터리명 인코딩 역변환 금지). 감시는 **디렉터리 감시**(chokidar `add`) — 서브에이전트 파일은 작업 도중 생김
- 실시간 flush는 검증됨(훅 불필요). `~/.claude/`는 **읽기만**
- 실패·취소 시 `status` 실제 값은 표본에 없음 → **블랙리스트**(`completed` 아니면 비정상 종료)
- 이때 함께 정할 것: **그루 클릭 시 동작**과 그에 따른 `focusable` 정책 ([interfaces.md](interfaces.md))

## 3단계(모션 시스템) 구현 상태 [2026-12-02, frontend]

브랜치 `feat/m3-motion`(PR #6) 커밋 `e4a8dd1`·`fc16356`·`b6c0304`·`e7289ff`·`b29e457`, Blocker B1 수정 `ba3fc2f`(backend, IPC 완료 신호)·`a54fe47`(frontend, 기준선), N1 수정 `7ac6f9d`(backend, 종료 시각). test 259 → 490 → 500 → **508**, typecheck·build·`snapshot:check` 통과. (이전 기록의 `916df3a`·`7b3d08b`·`302cc07`·`7d0e9f1`은 오기 — 위가 실제 해시) 실제 화면 움직임·OS 클릭 통과는 **미확인(수동 필요)**.

| 파일 | 역할 |
|---|---|
| `src/sprite/motion.ts` | `MOTION` 7종(idle·working·tool·blocked·done·spawn·sleepy) 원본 그대로. `snapshot:check`가 `motion-system.html`의 `MOTION`을 fixture로 직렬화해 키 순서·프레임까지 대조 |
| `src/motion/player.ts` | 경과 시간으로 진행하는 순수 재생기(loop·next·프레임 한정 expr), `stillFrame`(동작 줄이기) |
| `src/motion/motionDriver.ts` | 프레임 경계에서만 깨어나는 setTimeout 재생(rAF 폴링 없음). idle·sleepy는 **초당 4프레임**(`IDLE_FRAME_INTERVAL_MS=250`). 동작 줄이기면 정지 포즈+표정 1장, 1회성 모션은 원래 길이 뒤 끝남만 알림 |
| `src/motion/displayState.ts` | 정본 3-6 우선순위, 미확인 추적, **미정 상수** |
| `src/motion/director.ts` | 스냅샷 → 최상위 상태 → 재생 대상, dev 강제 토글 파싱 |
| `src/overlay/motionRender.ts` | 프레임 배치(배율·dx/dy·flip·fx) — 그리기와 히트박스가 같은 값 사용 |
| `src/overlay/motionStage.ts` | 스토어→디렉터→드라이버→그리기→클릭 통과 배선(React 밖, 통합 테스트 대상) |

- 렌더 규칙: 프레임 배율의 아틀라스 1:1 blit, flip은 셀 가운데 축 정수 거울상(원본 `translate(16) scale(-1,1)` = 열 x→15−x), fx는 개별 `fillRect`(flip 따름). dx·dy는 **그 프레임 배율의 스프라이트 픽셀** 단위
- 앵커: 무대 기본 배율(×2)로 한 번 계산해 고정 → spawn 배율 변화에도 발밑 고정(architecture Nit-1 해소)
- 히트박스: 그려진 합성 그리드+fx bounding box. 프레임마다 **마지막 커서 위치로 재판정**(커서가 멈춰 있어도 그루가 움직이면 클릭 통과 갱신)
- 상태 매핑: `abnormal`→crashed, `completed`→done, `async_launched`·`unknown`→working(미결 툴 있으면 tool). **blocked는 M2 데이터에 근거가 없어 데이터로는 안 나온다**(dev 토글로만)
- 미확인: **첫 전체 스캔 완료 스냅샷(`initialScanComplete === true`)에서 이미 종료된 에이전트는 확인된 기록으로 제외**. 이후 종료된 done은 done 1회 재생 끝에 확인 처리
- 기준선 규칙(B1 수정, `director.ts` `isUsableSnapshot`): `revision >= 0 && initialScanComplete`인 스냅샷만 디렉터가 쓴다. false 스냅샷(rev 0 자리표시자·issue만 있는 중간·루트 없음/권한 없음 재시도)은 **통째로 무시** — 진행 중(working·tool) 표시도 보류하고 시작 spawn 뒤 idle. 루트를 끝내 못 읽으면 계속 idle. 기준선 뒤 false(재구독 시 스토어 초기화)도 무시해 직전 표시 유지 → main이 재전송하는 true로 이어감(tracker의 확인 기록 보존). 렌더러 reload는 디렉터가 새로 만들어져 재전송 true가 새 기준선 — reload 전 미확인이던 종료는 확인된 것으로 사라진다
- 종료 시각 규칙(N1 수정, backend `7ac6f9d`, `displayState.ts` `endedAfterStart`): 기준선 밖에서 처음 보거나 종료로 바뀐 에이전트도 **`endedAt >= monitorStartedAt`(앱 시작 뒤 종료)일 때만** 미확인 done·crashed. 첫 스캔에서 읽기 실패한 세션이 나중에 읽혀 과거 종료가 나타나도 idle 유지. `endedAt`을 모르면 이번 실행에서 진행 중으로 본 적이 있을 때만 센다. 표시 우선순위·상수 값은 그대로(IPC v2.2, interfaces.md)
- 시작 시 spawn 1회(`SHOULD_SPAWN_ON_START`), dev 강제: `VITE_GEURUS_FORCE_STATE=<blocked|crashed|done|working|tool|idle|sleepy> npm run dev` (빌드에서 제거 확인)

**미정 상수 (정본·원본에 값 없음 — 결정 필요)**

| 상수 | 현재 | 근거·영향 |
|---|---|---|
| `SLEEPY_AFTER_IDLE_MS` | `null`(자동 전환 없음) | 정본 3-6 「장시간 idle」에 시간 없음. 원본 HTML에도 없음 |
| `CRASHED_STILL` 모션 | 정지 `stand`+`conflict` | MOTION에 crashed 없음. 표정은 `screen-layout.html` PRIO(crashed→conflict) 근거 |
| `CRASHED_UNCONFIRMED_HOLD_MS` | `null`(앱 실행 중 계속 유지) | 확인 UI는 M4. null이면 실패 1건 뒤 working·idle이 계속 가려짐 |
| spawn 뒤 배율 | ×3 → 기본 ×2로 한 단계 줄어듦 | 원본은 spawn 마지막 ×3, idle은 배율 없음. 무대 기본 배율과의 관계 미정 |

**함정**

- 스냅샷에는 과거 세션 에이전트가 전부 들어 있다(최근성 필드 없음). 종료되지 않은 채 끊긴 옛 에이전트(`async_launched`·`unknown`)가 있으면 그루가 **계속 working**으로 보인다 — 프런트에서는 구분 불가, backend 최근성/생존 신호 필요
- 표시 우선순위상 done(미확인)·crashed가 working을 가린다. done은 1회 재생 뒤 확인 처리로 풀리지만 crashed는 hold 미정이라 안 풀린다
- idle 초당 4프레임 하향으로 idle bob 일부 프레임(100~120ms짜리·blink 160ms)이 건너뛰어질 수 있다(누적 시간은 보존)
- stretch 잎 겹침(design.md 이슈 1)이 working·done에서 실제로 재생된다 — 화면에서 어색한지 수동 확인 예약
- 테스트용 `src/overlay/__testing__/softCanvas.ts`는 정수 좌표·1:1 blit이 아니면 예외 — 픽셀 스냅 위반을 잡는 장치. 제품 코드에서 import 금지

## 사용자 결정 대기 (제품·정책)

- 그루 클릭 시 포커스 정책(`focusable`) — 체크리스트 6번 결과를 근거로
- 공개 배포 여부(코드사인·공증), 디자인 시스템 공유 방식(정본 8-1)
- 커밋·브랜치 규약(정본 7절)

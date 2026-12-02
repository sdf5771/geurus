# agent-log — Geurus (인덱스)

> PM 컨텍스트 캐시. 세션이 시작되면 **이 파일만 먼저** 읽고, 필요한 하위 파일만 연다.
> **정본은 `docs/GEURUS_PROJECT_CONTEXT.md`** — 로그는 요약·진행 상태이며, 충돌하면 정본을 따른다.

---

## 인계 브리핑 (이어받는 에이전트가 먼저 읽을 것)

**지금 상태 한 줄** — 마일스톤 1(오버레이 셸) 머지, Electron 44 전환·마일스톤 2(데이터 레이어)는 로컬 구현·검증 완료 [2026-09-18]. M1 OS 수동 검증은 대기. HQ 정지 픽셀 마스터·opt-in B 앱 비교는 제작·독립 QA/vision 완료, 제품 기본 채택은 비정수 DPR 크기·OS 실동작·추가색·8프레임 검증 전까지 보류.

| 확인할 것 | 값 |
|---|---|
| 저장소 | `github.com/sdf5771/geurus` · 기본 브랜치 `main` · 현재 main = PR #4까지 반영 |
| ⚠️ **미커밋 작업** | **Electron 44 전환·M2 데이터 레이어·HQ 실험·문서가 전부 워킹트리에만 있다** (수정 14개 + 미추적 다수, 커밋·브랜치 없음). 사용자 지시로 커밋/PR 보류 중 — 이어받으면 **먼저 `git status`로 범위를 확인**하고, 커밋 여부를 사용자에게 묻는다 |
| 실행 확인 | `npm install` → `npm test`(**259** 통과) → `npm run build` → `npm start` · 시스템 Node **v23.11**로 테스트·빌드 정상 동작 확인 [2026-09-23] |
| 앱 종료 | 메뉴바 새싹 아이콘 → `종료` (독 아이콘 없음) |
| 커밋 안 하는 파일 | `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.codex/` — 에이전트 정의는 `~/Documents/GitHub/my-agents`를 가리키는 **절대경로 심볼릭 링크** |
| 미실행 | **수동 체크리스트 `docs/qa/M1_MANUAL_CHECKLIST.md` 12항목** — OS 수준 클릭 통과·Space·메뉴바 반전은 사람만 확인 가능 |

**함정 (모르면 반드시 밟는 것)**

1. **`docs/design/`은 지우면 안 된다** — `npm run snapshot:check`가 이 HTML을 입력으로 스프라이트 데이터를 대조한다
2. **`EXPR`은 키별로 원본이 다르다** — `motion-system.html`의 `think`에는 옛 zzz가 남아 있다. zzz는 `sleepy` 전용 ([design.md](agent-log/design.md))
3. **dev는 단일 인스턴스 잠금이 없다** — 빌드와 동시에 띄우면 그루가 2마리. DevTools는 `GEURUS_DEVTOOLS=1 npm run dev`
4. **`~/.claude/`는 읽기만** — 훅 설치·`settings.json` 수정 금지 (2단계에서도 워처 방식 유지)
5. **클릭 통과 복구 설계는 이벤트 순서 실측에 의존** — Electron 30 기준 설계이며 **44 재측정에서 동일 확인** [2026-09-18]([실측 기록](docs/qa/ELECTRON_44_EVENT_ORDER.md)). 이후 버전을 또 올리면 다시 재측정 ([architecture.md](agent-log/architecture.md))
6. **앱을 띄우거나 파일을 만지는 에이전트를 동시에 돌리지 않는다** — 실제로 충돌할 뻔했다 ([stack.md](agent-log/stack.md))

**에이전트 배치** [확인 2026-09-17]

| 툴 | 경로 | 배치 |
|---|---|---|
| Claude Code | `.claude/agents/*.md` | backend · frontend · infra · product-planner · qa · researcher · review · vision · web-design (9) |
| Codex | `.codex/agents/*.toml` | backend · frontend · infra · product-planner · qa · researcher · review · vision · web-design (9) |

- 각 PM은 자기 도구의 배치 행만 갱신한다. 위임 직전에는 해당 디렉터리의 실제 파일·심볼릭 링크 대상을 다시 확인하며, 다른 도구의 목록으로 추정하지 않는다

**도구별 역할 분담** [사용자 결정 2026-10-16] — 배치 목록과 별개로, 어느 도구가 어떤 일을 맡는지

| 도구 | 담당 | 비고 |
|---|---|---|
| **Claude Code** | **코딩 전반** — backend·frontend·infra 구현, 코드 qa·review, Codex 산출 에셋을 앱 런타임에 연결하는 코드 | 에셋 파일 자체는 만들지 않는다 |
| **Codex** | **시각·에셋 제작** — web-design(화면 비주얼·시안·목업), 그루 스프라이트·HQ 프레임, README 등 그래픽·이미지 생성 | 앱 코드는 수정하지 않는다. 9/18 Codex에서 `web-design` 역할 호출이 거부된 기록이 있으니 첫 위임 전 실행 가능 여부 재확인 |

- 인계 지점: Codex가 에셋과 명세(크기·셀·앵커·팔레트·파일 경로)를 `experiments/` 또는 `assets/`에 남기고 agent-log에 기록 → Claude가 그 명세대로 연결·테스트
- 각 PM은 상대 도구 담당 영역을 위임하지 않고, 필요하면 "다음에 할 일"에 **담당 도구를 표시해** 남긴다
- **product-planner·researcher**: 그 작업을 시작한 도구에서 처리한다 [사용자 2026-10-16]
- **에셋 검수는 교차 검수**: Codex 산출 에셋의 픽셀 QA(알파·점유율·팔레트·셀/앵커)와 vision 시각 검수는 **Claude가 독립 수행**한다. 만든 쪽이 자기 산출물을 최종 승인하지 않는다 [사용자 2026-10-16]
- **Codex 에이전트 폴더 링크 전환** [2026-10-18, my-agents 기록]: `.codex/agents` → `my-agents/codex/agents` 폴더 링크로 바뀌어 아래 symlink 오류는 해소됐을 가능성. 폴더 링크라 모든 역할이 보이므로 **배치 9종에만 위임**
- **Codex `web-design` 호출 재확인 실패** [2026-10-16]: 정의 파일·심볼릭 링크 대상은 유효하지만, `collaboration.spawn_agent(agent_type="web-design")`가 `agent type is currently not available`로 거부됨. 에셋 위임은 실행 환경에서 해당 역할 사용 가능해질 때까지 보류. 일반 역할 대체 호출·제작은 하지 않음

---

## PM 인계 확인 [2026-10-16]

- 인계 브리핑·PM 지시서·정본 v2.17·관련 로그 확인 완료. 역할 분담은 코딩 Claude / 시각·에셋 Codex / 에셋 독립 최종 QA·vision Claude를 적용한다.
- 실조회: `git fetch origin` 후 main·origin/main 모두 `0aab284`, ahead/behind 0/0, worktree 1개, 열린 PR 0개. 기존 추적 파일 수정 14개와 미추적 파일·디렉터리 다수 보존. 커밋·PR 보류 유지.
- Codex 배치 9종 모두 링크 대상 파일 존재 확인. `web-design` 실제 호출은 위 역할 분담 항목에 기록한 실행 환경 오류로 실패. 서브에이전트는 시작되지 않았으며 앱·테스트·에셋 제작은 실행하지 않았다.
- 테스트 259 통과 등 기존 검증은 과거 기록이며 이번에 재실행하지 않음. OS 수동 QA·HQ 비정수 DPR·8프레임/추가색 승인·신규 세션 매핑 실증은 기존 미해결 상태 유지.
- **호출 실패 원인 확인** [2026-10-16]: `~/.codex/logs_2.sqlite`의 본 스레드 `codex_core::agent::role` 경고 2건(02:58:08·03:00:54 UTC)은 `failed to apply role to config: Too many levels of symbolic links (os error 62)`. 기본 상속/`fork_turns="none"` 둘 다 재현. `.codex/agents/web-design.toml`은 중앙 my-agents 원본의 symlink이며 일반 읽기 성공, `O_NOFOLLOW`로 열 때 같은 오류 62, 해석된 원본 경로는 `O_NOFOLLOW`도 성공. 원본은 일반 파일이라 순환 링크 아님. 역할 적용 중 symlink 열기 실패가 직접 원인이고, O_NOFOLLOW 계열 처리와의 충돌로 판단. `[agents]` 미등록 원인설은 철회: 최신 공식 문서는 standalone TOML 자동 탐색 지원. 앱/데몬 코드 자체는 수정·추적하지 않아 정확한 내부 open 플래그는 미확인. 설정·링크 변경이나 재시작 없음.
- 다음: 심볼릭 링크 배치와 역할 설정 로더의 충돌 해결 검토. 프로젝트에 일반 파일 사본 배치가 우회 후보이나 중앙 동기화 계약 검토와 적용 후 호출 검증 필요. 앱 구현 후속은 Claude 담당. 이번 요청은 인계·호출 확인까지 완료.

## 현재 진행 상태 (최종 갱신: 2026-09-18)

| 항목 | 상태 |
|---|---|
| README 그래픽 | **완료·QA/vision 지적 반영** [2026-09-18]: product-planner 콘셉트 → web-design 히어로·그루 초상·읽기 전용 흐름 3종을 `assets/readme/`에 제작 → frontend README 배치. PNG는 실제 앱 화면 아닌 브랜드 일러스트. M1 main 반영/M2 로컬·OS QA 대기로 현황 정정. 도식은 목표 동작으로 명시하고 모바일 가독성용 텍스트 흐름 병기. 이미지 경로·파일 형식·SVG XML/안전성·`git diff --check` 통과. PR/커밋 없음 |
| 단계 | **Electron 44 전환·M2 데이터 레이어 구현/검증 완료** [2026-09-18]. M1 OS 수동 체크리스트는 대부분 미검증으로 별도 대기. HQ 정지 마스터·opt-in B 비교 구현/QA 완료, 실기기·비정수 DPR 검증 및 제품 채택은 대기 |
| main | `0aab284 docs: Codex 에이전트 배치(4종) 반영 (#4)` · PR #1~#4 머지. 로컬은 `origin/main`과 일치 [2026-09-18 확인] |
| 검증 | 현재 로컬: HQ 앱 비교까지 test **259**·typecheck·build·`snapshot:check` 통과; Electron 업그레이드 시 audit 0. M2 review **Ready**·vision 이탈 0. HQ review는 비정수 DPR Major 1. M1 OS 수동 체크리스트는 미완료 |
| 환경 | 시스템 기본 Node **v23.11.0** 유지 · Homebrew Node **v24.21.0** 설치, 업그레이드 검증 명령에만 PATH 적용 |
| Electron 44 업그레이드 | **infra 완료** [사용자 승인 2026-09-18]: Electron 44.4.1, Vite 7.3.6, Vitest 4.1.11, Node 타입 24.13.5. test 240·typecheck·build·snapshot 통과, audit 0. 30/44 WindowServer 관측은 비교 결론 불가. [검증 기록](docs/qa/ELECTRON_44_UPGRADE_EVIDENCE.md) |
| Electron 44 이벤트 순서 | **backend 완료** [2026-09-18]: 외부 탐색 차단·렌더러/main reload·hash/pushState·크래시 후 reload의 복구 관련 순서가 Electron 30 실측과 동일. 코드 수정 불필요, 복구 테스트 18개 통과. [실측 기록](docs/qa/ELECTRON_44_EVENT_ORDER.md) |
| M1 Electron 44 QA | **qa 실행** [2026-09-18]: 12항목 전체 PASS 0, 7·12번 부분 확인, 1~6·8~11번 미검증. 확정 결함 없음. CUA가 데스크톱 합성·OS 클릭·Space·메뉴바를 입증하지 못함. [QA 결과](docs/qa/M1_ELECTRON_44_QA.md) |
| M2 backend | **backend 완료** [2026-09-18]: `chokidar`(운영 의존성) 감시, meta·부모·자식 JSONL 결합, 상태·미결 툴 판정, IPC 전체 스냅샷·구독/해제 구현. 일시적 파일 누락 상태 보존 보완 후 전체 테스트 **248**·typecheck·build 통과, 앱 단독 실행/종료 확인. frontend 연결·독립 QA/review 전이라 최종 승인 아님 |
| M2 frontend | **frontend 완료** [2026-09-18]: Zustand 5 구독 store, revision 역전 무시·재구독 초기화·브리지 부재 안전 처리, React StrictMode 연결. UI/클릭 변경 없음. 전체 테스트 **251**·typecheck·build 통과. 독립 QA/review 전이라 최종 승인 아님 |
| M2 QA | **qa 재검증 완료** [2026-09-18]: 전체 **254**·typecheck·build 통과, 격리 fixture로 실제 Electron main→preload→renderer Zustand store에서 revision 1→4의 시작·완료·에이전트 추가·삭제 확인. 확정 결함·M2 QA blocker 없음. 별도 `webContents` 요청 거부의 실측은 미검증(코드 조건 확인). [QA 보고서](docs/qa/M2_DATA_LAYER_QA.md) |
| M2 review | **재리뷰 Ready** [2026-09-18]: 최초 Blocker/Major 해소, 현재 Blocker 0·Major 0·Minor 1. Minor는 캐시 파일 수 상한만 있어 `parsed.records` 메모리 크기 상한은 없다는 것. 최초 스캔 845MB·약 2.6초 관측, 후속 성능 관측 필요. 별도 `webContents` IPC 거부 실측은 미검증 |
| M2 vision | **궤도 유지·이탈 0건** [2026-09-18]: JSONL 감시·IPC·렌더러 데이터 구독만 추가. 새 UI·카피·클릭·브랜드 자산 변경 없음. HQ 시안은 런타임 미연결 |
| 스프라이트 교체 조사 | **완료** — Codex Pet 고정 8×11 이식 대신 Geurus 7상태를 유지하는 하이브리드 권장. 전체는 본체 52프레임 + 대체 잎 12 + FX 3 = **67 원본 단위** 예상. HQ PoC는 `experiments/hq-sprite-poc/`에 격리. canonical reference 확정, idle v1은 identity·alpha QA 실패로 미승격 |
| HQ idle 방향 미리보기 | `neutral → inhale → neutral → blink` 4프레임 생성. vision: 방향 확인용 **표시 가능**, 단 blink 전체 실루엣 축소 pop으로 제품 승격 금지. 다음은 neutral 눈 영역만 결정적으로 교체한 blink |
| HQ idle v2 미리보기 | `experiments/hq-sprite-poc/preview/v2/`에 결정적 호흡 6프레임 + 독립 blink 제작. 접합부 Major 수정 후 QA·vision **PASS** [2026-09-18]. WebP는 PNG와 표시 픽셀 일치, GIF는 참고용. 기준 이미지 방향은 사용자 확인, 실제 앱 크기 검증 전이라 런타임 미연결 |
| Codex 이미지 생성 실험 | `experiments/hq-sprite-poc/codex-imagegen/`에 정지 idle 시안 A/B 생성 [2026-09-18]. 형태 비교용이며 두 파일 모두 부분 투명 픽셀이 보이는 영역의 99% 이상이라 픽셀 자산 QA 실패. 런타임 미연결, 사용자 방향 선택 대기 |
| Codex 이미지 생성 2차 | **web-design 완료** [2026-09-18]: 이전 거부 사유를 실제 생성 프롬프트에 명시해 A/B를 재생성했으나 부분 알파 99.552%/99.532%로 개선 실패. [2차 보고서](experiments/hq-sprite-poc/codex-imagegen/iteration-2/README.md). 기존 HQ 정본 유지 권장, 앱 미연결 |
| HQ 제작 명세 | **셀·점유율·첫 검증 크기 사용자 선택 완료** [2026-09-18]: 48×52 논리 원본, 192×208은 4× 시트; 캐릭터 점유율은 [identity-spec](experiments/hq-sprite-poc/reference/identity-spec.md)의 가로 78~83%·세로 84~87%에 맞춰 재제작; 첫 앱 비교는 B 96×104 셀. [HQ 디자인 명세](experiments/hq-sprite-poc/hq-design-spec.md)의 추가 4색 HEX·20% 면적 가드레일은 아직 디자인 후보. opt-in 앱 실험 구현됨 |
| HQ 정지 픽셀 마스터 | **web-design 제작·qa/vision 독립 검증 완료** [2026-09-18]: [48×52 마스터](experiments/hq-sprite-poc/master/neutral-48x52.png)·192×208 시트·B 미리보기·[검증 보고](experiments/hq-sprite-poc/master/qa-report.md). bbox 39×45(81.25%×86.54%), alpha 0/255, 가시 14색, 4×4 블록 일치, 추가색 점유 골드 14.52%·그린 15.12%. 앱 opt-in 비교에 연결, 8프레임 미제작 |
| HQ 마스터 독립 QA | **재검증 PASS·Medium 해결** [2026-09-18]: [독립 결과](experiments/hq-sprite-poc/master/independent-qa.md)에서 RGBA·점유율·14색·4×/B 2× 일치·build 재현성, 양발 공통 최하단 행 픽셀 검사 통과. 앵커는 두 발 사이 투명한 지면 중심. OS 클릭 통과·DPR·앱 표시는 미검증 |
| HQ 마스터 vision | **정지 자산 방향성 PASS·심각 이탈 0건** [2026-09-18]: [검토 결과](experiments/hq-sprite-poc/master/vision-review.md)에서 원본·4× 시트·B 미리보기 육안 대조. 잎맥·눈 반짝임·볼·발 판독 가능. 추가색 HEX의 제품 승인, 앱 실표시/클릭 QA, 8프레임 일관성은 별도 단계 |
| HQ 앱 비교 모드 | **frontend 구현·qa/review/vision 완료, 실기기 검증 대기** [2026-09-18]: `VITE_GEURUS_HQ_PREVIEW=1 npm run dev`에서 48×52 마스터를 B 크기로 렌더. 기본 모드는 기존 자산 유지, 실제 alpha bbox 기반 클릭 사각형·정수 기기 픽셀 그림. [실행/QA 안내](experiments/hq-sprite-poc/app-preview.md). test 259·typecheck·build·snapshot 통과. 비정수 DPR 크기 Major 1, OS 실클릭·Space 육안 미검증 |
| HQ 앱 비교 QA | **qa 독립 검증 완료·확정 결함 0** [2026-09-18]: [결과](docs/qa/HQ_APP_PREVIEW_QA.md) — 격리 Electron DPR 2에서 HQ 가시 bbox 156×180 기기 px=78×90 CSS px, 부분 알파 0; 기본 모드 가시 48×60=24×30 CSS px 보존. 브리지 계약 노출, test 259·typecheck·build·snapshot 통과. main IPC 클릭 전환·OS 뒤 창 클릭·DPR 1/비정수 육안·Spaces는 미검증 |
| HQ 앱 코드 리뷰 | **실험 가능·제품 기본 채택 보류** [2026-09-18]: [review](docs/qa/HQ_APP_PREVIEW_REVIEW.md) Blocker 0·Major 1·Minor 2. 비정수 DPR 1.25/1.75에서 B 셀이 96×104 CSS px와 달라짐(예: 115.2×124.8). 이미지 실패 시 클릭 통과·M2 연결·기본 표시 보존은 코드상 확인. OS 실클릭 미검증 |
| HQ 앱 vision | **실험 방향 유지·심각 이탈 0건** [2026-09-18]: [vision](docs/qa/HQ_APP_PREVIEW_VISION.md) opt-in B 비교 진행 가능. 제품 기본 채택은 비정수 DPR 크기, OS 실제 클릭/가림·배경 경험, 추가색 HEX, 8프레임 검증 전까지 보류. 앱 전체 데스크톱 스크린샷은 없어 크기감 육안 판정 미실시 |
| 다음 작업 기획 | **product-planner 검토 완료** [2026-09-18]: 클릭 무반응·드래그 부재는 현재 범위에 따른 상태. 사용자 후속 선택은 **그루 클릭→연결된 Claude 세션으로 이동, 몸통 드래그→정원 패널 이동**. 클릭/드래그 구분·대상 세션 식별·이동 수단·실패 처리 명세 대기. M1 OS 실조작 QA → Electron44/M2 로컬 변경 정리 → M3 기존 자산 모션 → M4 정원 패널 권장. HQ는 opt-in 별도 트랙, 제품 기본 채택 보류 |
| 세션 이동 기술 조사 | **backend 읽기 전용 완료** [2026-09-18]: 현재 포커스 IPC 없음. M2 `sessionId`는 JSONL ID, Herdr `pane_id`와 별개. Herdr protocol19 snapshot의 agent_session ID와 `pane.focus(pane_id)` 계약 확인, 현재 일부 세션만 매칭(Claude subagent 세션 디렉터리 24개 중 5개 교집합; ID 값 기록 안 함). Herdr 부재 시 특정 Terminal pane을 정확히 찾을 근거 없음. Herdr 포커스가 macOS 앱 전면 활성화까지 하는지는 미검증 |
| Terminal 직접 연결 조사 | **researcher 완료·핵심 연결 미입증** [2026-09-18]: [보고서](docs/research/CLAUDE_TERMINAL_DIRECT_LINK.md). Apple Terminal 탭 TTY·창 ID와 Claude PID→TTY는 로컬 확인. 일반 Claude 실행의 JSONL `sessionId`→PID를 외부 앱이 보장받는 공식 계약은 확인 못함. `--session-id`/`--resume` 명시 인자·열린 JSONL 파일은 조건부 후보. 읽기 전용 매핑 PoC에서 오이동 0건 확인 전 자동 점프 금지; Herdr는 전제 아님 |
| Terminal 매핑 PoC | **backend 읽기 전용 완료·제품 이동 근거 불합격** [2026-09-18]: [보고서](docs/qa/TERMINAL_SESSION_MAPPING_POC.md), [진단 스크립트](scripts/qa/terminal-session-map.mjs). 로컬 JSONL 세션 36·Claude 프로세스 8·Apple Terminal 탭 1 중 명시 ID 인자 후보 3, 열린 JSONL 핸들 0, Terminal TTY까지 완전한 일대일 연결 **0건**. 탭 선택/포커스·설정/훅 변경 없음. 일반 실행 ID→PID 미입증; 현재 클릭 이동 구현 불가. 실제 Terminal 시험 세션 또는 별도 독립 매핑 계약 조사 필요 |
| 직접 연결 범위 선택지 | **사용자 A·신규 세션만 확정** [2026-09-18]: 앞으로 Geurus 실행 경로로 시작한 Claude 세션부터 연결. 기존 열린 세션 소급 연결은 필수 아님. Herdr·Claude 훅 없이 명시 ID·프로세스/TTY·Terminal 탭의 정확한 연결을 PoC로 실증한 뒤 구현; `/clear`·종료·복수 탭 검증 전 자동 점프 금지 |
| 새 Claude 세션 시작 제품 명세 | **product-planner 사용자 선택 반영 완료** [2026-09-18]: [명세](docs/plans/GEURUS_SESSION_LAUNCH.md)에 **메뉴바+터미널 명령 양쪽 진입점**, **Apple Terminal 우선**, 공통 세션 ID·PID·TTY·탭 검증/등록 계약, CLI 설치·앱 미실행·중복 시작·권한 거부 UX 및 수용 기준 10건 반영. 기술 실증 전, 앱 코드 없음 |
| 새 세션 연결 사전 기술 검증 | **backend 완료·실기기 결합 미입증** [2026-09-18]: [보고서](docs/qa/NEW_SESSION_LAUNCH_PREFLIGHT.md). 로컬 Claude CLI 2.1.275 `--session-id UUID`, Apple Terminal `do script` 반환 tab/TTY 사전 확인. UUID·셸 인용·반환 탭/PID/TTY/JSONL 이중 검증 계약 후보 및 단계별 합격선. 실제 Claude 실행·Terminal 탭 생성·포커스는 하지 않음. `/clear` 후 시작 인자의 옛 ID만으로 현재 세션 보장 불가가 핵심 미결 |
| 메뉴바·CLI 공통 시작 구조 | **backend 설계 완료·미구현** [2026-09-18]: [아키텍처 검토](docs/qa/DUAL_ENTRY_SESSION_ARCHITECTURE.md). 두 진입점이 Electron main의 단일 시작·검증·등록 서비스를 사용하고, CLI는 실행 중인 앱에 사용자별 로컬 소켓으로 요청하는 안. 현재 메뉴·CLI·소켓·패키징 없음. 실제 세션/탭 실행 전이며 `/clear` 뒤 현재 세션 ID 증명이 출시 관문 |
| 클릭·몸통 드래그 제품 명세 | **product-planner 사용자 정정 반영 완료** [2026-09-18]: [명세](docs/plans/CLICK_DRAG_INTERACTION.md)는 Geurus의 Herdr 독립·터미널 Claude 세션 이동을 제품 목표로, 직접 연결은 조사·실증 전 구현 미확정으로 구분. 클릭/드래그 분리, 실행 중 위치 유지·재시작 주 화면 우하단, 몸통+상단 26px 그립, 접근성·QA 수용 기준 반영. 복수 창/탭 대상 정책만 사용자 미결 |
| 에셋 인벤토리 점검 | **PM 조회 완료** [2026-11-03]: 기본 트랙(M3 모션·M4 말풍선/정원 패널·트레이 3종)은 `docs/design/` HTML의 그리드·패치·토큰 데이터를 코드로 이식하는 방식이라 **새 이미지 에셋 불필요**(Claude 구현). 새 에셋이 필요한 곳은 HQ 트랙(본체 52프레임 + 대체 잎 12 + FX 3 = 67단위, 추가 4색 HEX 확정 포함)과 배포 단계 앱 아이콘(.icns, 5단계)뿐. Codex `web-design`은 symlink 로딩 오류로 여전히 호출 불가 — 에셋 위임 전 해소 필요 |
| Codex 에셋 요청 12-02-HQ-IDLE8 | **Codex 제작 완료 → Claude 독립 검수 진행 중** [2026-12-02]: `experiments/hq-sprite-poc/idle-8f/`(48×52 ×8·4× 시트·B 미리보기·GIF/WebP·palette.json·README). 자체 검사상 전 항목 통과, 추가 4색 채택 여부는 사용자 질문. **qa PASS** [2026-12-02]: Blocker 0·Major 0·Minor 1(컨택트 시트가 RGB·안티앨리어싱 라벨 — 검수용 보조 이미지라 재제작 불필요, README 한 줄 보강 권장), README 수치 불일치 0 → `idle-8f/claude-qa.md`. 육안 확인 필요: 06→07 구별, 1px 호흡 체감, blink 판독, WebP 브라우저 재생. **vision 부분 이탈** [2026-12-02] → `idle-8f/claude-vision.md`: 심각 0, 중간 4건은 모두 **정지 마스터에서 물려받음**(몸통 윗면 연두 띠·외곽 필로 셰이딩 테·잎 주색이 짙은 `l` 61%·추가색 위치가 역할과 다름). 9/18 `master/vision-review.md` 판정 정정 필요. 권고: 4색 HEX는 후보 유지·팔레트 확정 보류, 위치 규칙 보완 후 마스터·idle 02~06 재제작. **사용자 결정 4건 완료** [2026-12-02]: ① 잎 주색 = 밝은 `L #6FCF7C`(짙은 `l`은 그늘만) ② 몸통 윗면 연두 띠 **제거** ③ idle = **제자리 호흡, 폭 1px→2px** ④ blink = **호흡 루프에서 분리해 랜덤 간격 재생**(M3 구현과도 맞출 것, 간격 값 미정). → Codex 마스터·idle 재제작 요청 예정. 교훈: 면적 가드레일만으로는 색 위치 이탈을 못 잡음 |
| ⚠️ PR #5 오염 | PM 실수 [2026-12-02]: 커밋 `b413399`의 `git add experiments`가 **작업 중이던 Codex idle-8f 이미지 27개·palette.json**을 함께 담아 PR #5로 push됨(README는 이후 작성돼 미포함). frontend 작업이 끝난 뒤 #5 브랜치에서 `idle-8f` 제거 커밋 → M3 브랜치 rebase 시 작업 파일이 지워지지 않게 백업 후 진행. 교훈: 공유 체크아웃에서 `git add <폴더>` 전 다른 도구의 진행 중 산출물 확인 |
| Codex→Claude 보고 채널 | [2026-12-02] Codex는 Claude 세션에 직접 메시지 불가 → 로컬 수신함 `.agent-inbox/claude.md`(`.git/info/exclude` 등록, 미추적)에 `## [Codex -> Claude · 완료/질문/막힘] <ID>` 형식으로 추가. Claude PM은 Monitor로 감시(30분마다 재무장 필요, 세션 끊기면 시작 시 파일부터 확인). Codex에 지시 전달 완료(큐 `01a234f0…`) |
| PR #5 머지 | **스쿼시 머지 완료** [2026-12-02 PM 판단, main `fdb71da`]. 머지 전 #6 base를 main으로 변경(`gh pr edit`가 Projects classic GraphQL 오류로 실패 → `gh api -X PATCH repos/sdf5771/geurus/pulls/6 -f base=main`). 원격 브랜치는 #6 rebase 전까지 유지 |
| 로컬 변경 정리 → PR #5 | **완료** [2026-12-02]: 워킹트리 변경을 `feat/electron44-m2-data-layer` 6커밋(Electron 44 · M2 · HQ opt-in · 세션 조사 문서 · README · 정본/로그)으로 정리, PR #5(base main) 생성. 커밋 전 test 259·build·snapshot 통과(Node 24.22). **머지 대기** — 사용자 확인 후 |
| M3 모션 시스템 | **frontend 완료 → PR #6** [2026-12-02]: `feat/m3-motion` 5커밋, test 259→490·build·snapshot(7 motion) 통과. **스택 PR**(base = #5 브랜치) — #5 머지 전 `gh pr edit 6 --base main`. **review 보류** [2026-12-02, `docs/qa/M3_MOTION_REVIEW.md`]: Blocker 1 = 앱 시작 시 main이 스캔 전 빈 스냅샷(rev 0, 또는 issue 시 빈 rev 1)을 보내 디렉터 기준선이 비고 과거 비정상 종료가 crashed로 고정 → backend「첫 전체 스캔 완료」신호 + frontend 디렉터 기준선 수정, IPC 계약 변경(interfaces.md). Major 2 = crashed 유지 null(판정 4)·오래된 에이전트 working(판정 8). Minor 10·Nit 5. 히트박스·누수·픽셀 스냅·dev 토글 제거는 통과. **qa 보류** [2026-12-02, `docs/qa/M3_MOTION_QA.md`]: 모션 엔진은 실제 Electron 창에서 전 항목 PASS(7상태 픽셀 대조·클릭 통과 추종·복구·동작 줄이기·유휴 하향·HQ 회귀 없음). D1 Blocker = review B1과 같음, **실데이터 재현**(첫 스캔 19.7초·에이전트 1,482개 중 abnormal 49 → crashed 고정). D2 Major = 미종료 1,179개로 working 영구(판정 8 필요). D3~D6 Minor(dev done 토글 무한 반복·done이 spawn 끊음·idle/blink 정본 불일치=판정 7·spawn 축소=판정 6). 관찰: 첫 스캔 19.7초(M2 때 2.6초) — backend 성능 확인 필요. **D1 수정**: backend 완료 `ba3fc2f`(IPC v2.1 `initialScanComplete`, test 495, interfaces.md 기록) → frontend 완료 `a54fe47`·`abbe69a`(완료 신호 전 스냅샷은 통째로 무시·idle, 기준선 뒤 false도 무시, test 500) → PR #6에 push → **qa 재검증: D1 해소**(3/3, 실데이터 1,485개·abnormal 49 → crashed 0, 회귀 0, 첫 스캔 18.6~22.2초 동안 idle). 새 결함 **N1 Major**: 첫 스캔에서 읽기 실패한 세션이 나중에 읽히면 과거 종료가 「새로 끝남」→ crashed 고정(chmod 재현, 실데이터 미발생) → PM 결정: 종료 시각이 앱(모니터) 시작 이후인 것만 「새로 끝남」으로 세는 방향을 backend에 우선 검토시킴(근거 부족하면 실패 세션 「이미 지난 기록」 표시안). **N1 수정 완료** `7ac6f9d`·`9f48353`(IPC v2.2: `AgentSnapshot.endedAt`·`monitorStartedAt`, 「새로 끝남」 = endedAt ≥ 모니터 시작; 실측 종료 레코드 1,273건 timestamp 100% 유효; test 508) → push → **재리뷰: 추가 커밋 Ready**(B1·N1 코드상 해소, 계약 일관성 OK, Blocker·Major 0, Minor R1~R6·Nit 4 — R1 첫 20초 종료 묻힘은 판정 4와 묶음, R4 seenRunning 누적, R5 root 환경에서 chmod 테스트가 통과로 집계·R6 5분 가드 경계값 → qa 뒤 backend 소규모 수정 예정). PR 전체는 판정 4·8 대기로 보류. **qa 재검증 2: N1 해소**(4/4·D1 회귀 3/3·실데이터 종료 303개 endedAt null 0·abnormal 49 → crashed 0·새 결함 0, `docs/qa/M3_MOTION_QA.md`). 관찰 O1: 세션 5,000개면 첫 스캔 약 5분(discoverAll 단계, 비선형) — backend 후속. **main 위로 rebase 완료**(test 508·build·snapshot 통과) → force-push. **N2 Minor**(M2부터): 시작 시 권한 없던 루트·폴더는 권한이 돌아와도 재스캔 안 함 — 후속. 수동: H11 실제 HMR 재구독, H12 시작 후 약 20초 idle 체감. backend 메모: 첫 스캔 19.7초 추정 원인 = chokidar 초기 순회·JSONL 전체 읽기·직렬 realpath/stat(측정 미실시, 별도 과제). 미정 상수 6건(sleepy 전환·crashed 유지·crashed 모션·spawn 배율·blink 간격·오래된 에이전트 최근성)은 product-planner가 선택지 작성 중 → 판정함 |
| PR #5 오염 정리 | **완료** [2026-12-02]: #5 브랜치에 `bd6c071`(idle-8f 제외) push, M3 브랜치 rebase. idle-8f는 미추적 파일로 복원 |
| Codex 요청 12-02-HQ-MASTER-R2 | **Codex 완료(수신함 보고) → Claude qa·vision 독립 검수 진행 중** [2026-12-02]: `idle-r2/`(수정 마스터 + 호흡 02~04 + 별도 감은 눈 셀, 1,360ms 4프레임 제안). **vision 궤도 유지** [2026-12-02, `idle-r2/claude-vision.md`]: 지난 이탈 4건·움직임 지적 모두 해소. 확인 필요 3: 호흡이 「어깨 으쓱·줄기 짧아짐」으로 보일 수 있음 · blink 셀을 통째로 바꾸면 몸이 튐(눈 영역 패치 방식 권고 → frontend 합의) · 몸통이 canonical보다 납작(9/18 점유율 목표 탓, HQ 제품 후보 때 재검토). 권고: ① 1,360ms 총 길이 채택 가능하나 560/160/480/160 비교안과 나란히 보고 결정 ② 4색은 HQ 격리 네임스페이스 한정 채택 가능(위치 규칙 1차·20% 보조, 하드 룰·정본 4-1에 HQ 예외 문구 필요). **qa PASS** [2026-12-02, `idle-r2/claude-qa.md`]: Blocker 0·Major 0·Minor 1(goldDeep 2칸이 중심선 왼쪽), README 수치 불일치 0. 주의: palette.json `sourceSha256`은 R1 마스터 해시(R2는 `a1a3b1d7…`) — 앱 연결 시 검증 해시로 쓰지 말 것. 02=04 동일 그림. → 판정함 9(호흡 박자)·10(4색 HQ 한정 채택) 게시. 드리프트 경향: 점유율 목표가 canonical 비율을 왜곡, 면적 가드레일 단독으론 위치 이탈 못 잡음. 원 요청: 사용자 결정 4건 + vision 색 위치 규칙으로 정지 마스터 수정·호흡 루프 2px·blink 분리 재제작 → `experiments/hq-sprite-poc/idle-r2/`, 완료 보고는 `.agent-inbox/claude.md` |
| 판정 대기함 | [2026-12-02 사용자 지시] 사용자 결정이 필요한 사항은 **판정 대기함 아티팩트**에 최신화하고 거기서 묻는다(형식 참고: claude.ai/artifact/DDV3nv4mEJ5Vd5whGe3Ws6 — 「지금 판정할 것」 목록·번호 카드·권고안 첫째·답은 「번호 + 고른 안」). **Geurus 판정함: https://claude.ai/artifact/FVP2F7moo1pZqPAFiv9oHc** (slug `75565686-b6f6-4f2f-ae4c-a6595019806b`, 원본 파일 세션 scratchpad `judgebox/` — 다음 세션은 `read_artifact`로 받아 갱신). 판정 1·2는 사용자 「머지는 PM 판단」으로 종결(2026-12-02). 현재 대기: 3~8 M3 미정 값(sleepy 5분 · crashed 60초 · crashed 정지 · spawn ×3→×2 · blink 3~6초+원본 수정 · 최근성 15분 — 각 권고안, product-planner 12-02) · 9 HQ 호흡 박자(권고: 비교안 나란히) · 10 HQ 4색 HQ 한정 채택(권고) | 판정함 버전 `1796189811-9534` |
| 남은 일 | M1 OS 수동 체크리스트 실행 · HQ opt-in B 비교의 OS 실클릭/Space/DPR·배경 육안 QA · 비정수 DPR 크기 정책 검토 · 추가색 HEX·8프레임·제품 자산 채택 별도 결정 · M2 커밋/PR 여부는 별도 요청 전까지 보류 |

### 다음에 할 일

1. **[사람] M1/Electron 44 OS 수동 QA** — [12항목 체크리스트](docs/qa/M1_MANUAL_CHECKLIST.md)의 실제 사람 조작 결과 수신. 특히 그루 몸통 클릭 수신과 바깥 클릭 통과·키보드 포커스·Space·메뉴바를 확인. 클릭 시 시각 반응과 드래그는 아직 구현되지 않은 별도 제품 결정
2. **[Claude] Electron 44 + M2 로컬 변경 정리** — 이미 구현·자동 QA/review 완료. 변경 단위·커밋 여부를 정리하고 장기 메모리/초기 스캔·별도 `webContents` IPC 거부를 후속 측정. PR 요청 시 현재 AGENTS 지시에 따라 base를 먼저 묻고 설명만 작성
3. **[Claude] M3 모션 시스템** — 기존 `docs/design`의 7상태·프레임 테이블을 제품 기본 자산에 연결. HQ 정지 PoC의 8프레임/추가색/제품 교체는 별도 트랙으로 유지
4. **[Codex→Claude] M4 말풍선·정원 패널** (web-design 해석·시안은 Codex, 구현은 Claude) — M2 데이터와 M3 모션을 화면에 결합. 클릭 목적·포커스 정책과 창 이동/드래그 방식을 먼저 확정하고 기존 디자인 HTML을 web-design이 해석한 뒤 frontend 구현
5. **[Claude] 새 세션 시작 실증** — [공통 시작 구조](docs/qa/DUAL_ENTRY_SESSION_ARCHITECTURE.md)에 따라 mock·로컬 IPC를 먼저 검증하고, Apple Terminal 실기기에서 메뉴바/CLI 각각 새 세션의 UUID↔PID↔TTY↔탭과 `/clear` 이후 무효화를 확인. 클릭 이동은 정확한 단일 대상 검증 전 보류
6. **[Codex→Claude] HQ 실험 후속** (8프레임·추가색은 Codex, 비정수 DPR 크기·앱 연결은 Claude) — opt-in B의 OS 클릭 통과·DPR 1/비정수·배경/가림을 실기기 확인. 비정수 DPR 크기 Major 및 추가색 HEX·8프레임을 검토한 뒤에만 제품 기본 채택 판단

## 머지 대기 PR

- **#6** M3 모션 시스템 (`feat/m3-motion`, base = main으로 변경 2026-12-02) — 추가 커밋 재리뷰 Ready, qa N1 재검증 중, 판정 4·8 대기로 보류. main 위로 rebase·force-push 완료(2026-12-02), 원격 `feat/electron44-m2-data-layer`는 삭제 가능

## 미해결 · 사용자 결정 대기

- [x] **머지 권한·방식** — PM 위임 [2026-09-16], 스쿼시 머지로 진행 중(PR #1·#2 적용)
- [ ] **그루 클릭 시 포커스 정책**(`focusable`) — **보류 확정** [2026-09-16]. 1단계엔 클릭 동작이 없어 지금 정할 필요 없음. **2단계에서 "클릭하면 무엇을 할지"가 정해질 때 함께 결정**하고, 그때 qa가 두 설정을 실측해 근거를 만든다. 그 전까지는 현 상태(포커스를 받음) 유지 → [interfaces](agent-log/interfaces.md)
- [x] **그루 클릭 목적** — 사용자 [2026-09-18] **연결된 Claude 세션으로 이동** 선택. 기존 5단계 Herdr pane 점프와 관계가 있으나 이동 수단·세션 매핑·Herdr 부재 시 동작은 product-planner 명세 전까지 미확정. `focusable` 정책도 실측 후 결정
- [x] **패널 이동 방식** — 사용자 [2026-09-18] **그루 몸통을 드래그해 정원 패널 이동** 선택. 클릭의 세션 점프와 구분하고 창 위치 저장·멀티모니터 정책은 별도 명세가 필요. 기존 1단계에는 드래그 없음, 4단계와 연계
- [x] **터미널 직접 연결(Q1)·Herdr 독립성** — 사용자 [2026-09-18] 정확한 Claude 세션↔터미널 탭 연결을 별도 조사. **Geurus는 Herdr와 별개이며 Herdr 없이 터미널 Claude 세션으로 이동 가능해야 함**을 재확인. Herdr 의존 설계로 진행하지 않음. Apple Terminal 우선 조사 진행 중
- [ ] **복수 창/pane 정책(Q2)** — 사용자 답변은 Herdr 독립성 정정이며, 하나의 Claude 세션에 정확히 매칭되는 터미널 창·탭이 여러 개일 때 선택 방식은 아직 미확정. 직접 연결 조사의 실제 중복 가능성 확인 후 재질문
- [x] **직접 터미널 연결 범위** — 사용자 [2026-09-18] A **앞으로 Geurus에서 시작하는 세션부터 연결**, **기존 열린 세션 소급 지원 불필요** 선택. Herdr·훅 비의존. 시작 UX와 정확한 세션 ID↔PID↔TTY↔탭 등록·갱신은 설계·실증 전
- [x] **새 세션 시작 UX·첫 지원 터미널** — 사용자 [2026-09-18] 메뉴바와 터미널 명령 **둘 다**, **Apple Terminal 먼저** 선택. CLI가 시작한 세션도 앱에 등록하는 동일한 검증 계약이 필요; 실기기 PoC 전 구현 가능성 확정 아님
- [x] **위치 유지(Q3)** — 사용자 [2026-09-18] 앱 실행 중에만 드래그 위치 유지, 재시작하면 주 화면 우하단. 모니터 분리 시 보이는 작업 영역으로 이동하는 추천안 선택
- [x] **이동 손잡이(Q4)** — 사용자 [2026-09-18] 몸통과 기존 상단 26px 그립 모두 허용
- [x] **stretch 잎 겹침 → C 확정** [사용자 2026-09-16]: 그대로 두고 정본 3-8에 "키 삽입 순서·나중 키 우선" 계약 명시. 3단계에서 모션이 재생될 때 어색하면 그때 디자인 원본을 손본다
- [x] **정본·브리프 정정** [사용자 허가 2026-09-16, PM이 직접 수정] — 정본 v2.6
- [x] **Electron 업그레이드 결정·의존성 교체** — 사용자 진행 승인 [2026-09-18], infra가 44.4.1 등 반영·자동 검증 완료. **OS 실동작·이벤트 순서는 아직 미검증** → [stack](agent-log/stack.md)
- [ ] **고퀄리티 스프라이트 세부 명세** — 기존 HQ 기준 이미지·골드/그린 명암 제한적 허용·48×52 논리 셀과 192×208 4× 시트·identity-spec 점유율 78~83%×84~87%·첫 비교 B 96×104 **사용자 선택 완료** [2026-09-18]. web-design의 추가 4색 HEX·20% 면적 제한은 후보, 제작·QA를 통해 검토. Codex Pet v2의 QA 방식만 차용하고 8×11 상태표·16방향 look·`pet.json`은 이식하지 않는 안 권장
- [x] **Codex 이미지 생성 시안 방향** — 사용자 결정: **기존 HQ 기준 이미지 유지** [2026-09-18]. A/B는 명암·잎 형태 참고만, 생성 PNG는 부분 투명 픽셀이 많아 제품 사용 불가
- [x] **2차 이미지 생성 결과** — web-design이 이전 거부 사유를 prompt에 넣었지만 A/B 부분 알파가 99.552%/99.532%라 제품 승격 불가. 프롬프트 반복만으로는 해결되지 않아 결정적 픽셀 셀 제작·앱 크기 QA 필요 [2026-09-18]
- [x] **HQ canonical reference·격리 위치** [사용자 2026-09-17] — 두 번째 생성본을 기준 이미지로 확정. 다단계 골드·그린 픽셀 명암 허용, 연속 그라데이션·안티앨리어싱 금지. 기존 자산과 섞지 않고 `experiments/hq-sprite-poc/`에만 보관
- [ ] `docs/WRITING_GUIDE.md` 미생성 (원본 `docs/design/writing-guide.html`)
- [ ] 후속 백로그 Nit-A~D · Nit-1(3단계 전) → [history](agent-log/history/2026-09.md)
- [ ] 멀티모니터 창 위치 정책 · 창 위치 저장 — 4단계
- [ ] 공개 배포 여부 · 디자인 시스템 공유 방식 · 커밋/브랜치 규약 (정본 7·8절)

## 최근 중요한 결정

| 결정 | 기록 |
|---|---|
| 도구 역할 분담 — 코딩은 Claude Code, 시각·에셋 제작은 Codex (사용자 2026-10-16) | 이 파일 「도구별 역할 분담」 |
| 1단계 범위 축소 — 셸·sprout 트레이·데이터 이식·정지 그루만, 상태 토글 없음 (사용자) | [product](agent-log/product.md) |
| EXPR 키별 원본 지정 — think·sleepy는 finishing-set (zzz는 sleepy 전용) | [design](agent-log/design.md) |
| 클릭 통과 복귀는 `did-navigate`·크래시에서만 + 렌더러 `sync()` 이중 복구 (이벤트 순서 실측 근거) | [architecture](agent-log/architecture.md) |
| dev 서버 모드는 단일 인스턴스 잠금 생략 (잠금 true인데 ready 안 오는 경합) | [architecture](agent-log/architecture.md) |
| 창 위치: `workArea` 기준 계산, 저장·복원 금지 (사용자) | [interfaces](agent-log/interfaces.md) |

## 분할 로그 인덱스

| 파일 | 내용 | 최종 갱신 |
|---|---|---|
| [stack.md](agent-log/stack.md) | 스택·설치 버전·명령·빌드 구성·실행 환경·에이전트 배치·**Electron 44 업그레이드 검토** | 2026-09-18 |
| [interfaces.md](agent-log/interfaces.md) | 역할 경계·IPC 계약 v1/v2·창 조건(위치·포커스 보류 결정) | 2026-09-18 |
| [architecture.md](agent-log/architecture.md) | main 창·복구·탐색 차단·크래시·단일 인스턴스·CSP 결정과 이유, **이벤트 순서 실측표(Electron 30 기준)**, 렌더러 래스터·히트박스 | 2026-09-16 |
| [design.md](agent-log/design.md) | `docs/design` 5종 매핑·EXPR 원본·브랜드 하드 룰·HQ 실험 방향·라이팅 | 2026-09-18 |
| [product.md](agent-log/product.md) | 마일스톤·1단계 확정 범위·**2단계 구현 상태·입력/판정 함정**·제품 결정 대기 | 2026-09-18 |
| [history/2026-09.md](agent-log/history/2026-09.md) | M1 머지·Electron 44 전환·M2 구현/검증·HQ 이미지 2차 실험·후속 백로그 | 2026-09-18 |

## 문서 위치

| 경로 | 내용 |
|---|---|
| `docs/GEURUS_PROJECT_CONTEXT.md` | **정본 v2.17** — 메뉴바+CLI 신규 세션 시작·Apple Terminal 우선 선택 반영. 무결성 검증 40개 섹션 유지·이력 17→18행 |
| `docs/GEURUS_PM_BRIEF.md` | PM 지시서 — 역할 경계·하드 룰·마일스톤 위임 순서 |
| `docs/GEURUS_DESIGN_BRIEF.md` | Claude Design 발주서 |
| `docs/transcript-schema.md` | JSONL 실측 스키마 |
| `docs/design/` | 디자인 원본 5종 (라이팅 가이드 포함) |
| `docs/qa/M1_MANUAL_CHECKLIST.md` | 1단계 수동 테스트 체크리스트 (12항목) |

## PR · 머지 규칙

- **Claude Code 머지 권한: PM 위임** [사용자 2026-12-02 「PR 머지는 PM 판단하에 진행」]: Claude가 브랜치·PR 생성 → 리뷰 → 머지까지 진행. 단 미해결 blocker(QA 실패·review Blocker·vision 이탈·인터페이스 불일치)·사용자 판정 대기 Major·파괴적 변경·충돌 해결이 필요하면 판정함에 올린다. 스쿼시 머지. 아래 Codex 쪽 규칙은 Codex에만 적용
- **(Codex) 사용자 제공 AGENTS 지시** [2026-09-18]: PR 요청 시 대상/base 브랜치를 먼저 묻고, 템플릿·브랜치 diff·커밋 메시지를 확인해 복사 가능한 코드 블록의 PR 설명만 제공한다. `gh pr create` 자동 실행 금지. 이전 세션의 PM 머지 위임 기록과 충돌하므로 현재는 이 지시를 적용한다
- 로그·문서는 해당 작업 변경과 함께 관리한다. `CLAUDE.md`·`.claude/`·`AGENTS.md`·`.codex/`는 절대경로 심볼릭 링크이므로 커밋하지 않는다

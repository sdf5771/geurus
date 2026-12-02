# HQ 앱 비교 모드 독립 QA

- 확인일: 2026-09-18 (Asia/Seoul)
- 환경: macOS, Node 24.21.0, Electron 44.4.1, Vite 7.3.6, Vitest 4.1.11, 주 디스플레이 DPR 2
- 범위: 사용자 선택 B 셀(96×104 CSS px) opt-in 비교, 기본 실행 보존, 화면 픽셀·클릭 사각형의 코드 및 렌더러 경로
- Figma URL: 제공되지 않음. 이번 비교는 `experiments/hq-sprite-poc/hq-design-spec.md`와 48×52 마스터를 기준으로 했다.

## 독립 실행 결과

| 항목 | 결과 | 실측·근거 |
|---|---|---|
| HQ 옵션 실행 | PASS | `VITE_GEURUS_HQ_PREVIEW=1`을 둔 Vite와 별도 Electron 개발 인스턴스를 실행했다. 앱 렌더러 URL `http://127.0.0.1:5199/`, `window.geurus`에는 계약된 `setIgnoreMouseEvents`·`subscribeAgentSnapshot` 두 함수가 있었다. 실제 Claude 기록 대신 빈 격리 프로젝트 루트를 지정했다. |
| HQ 화면 크기·픽셀 | PASS (DPR 2) | 실제 Electron 캔버스 CSS 360×240, backing 720×480. 가시 알파 bbox는 기기 픽셀 x=284..439, y=284..463로 **156×180**, CSS **78×90**. 48×52 논리 셀을 2배 표시하는 B 셀 96×104 안에 들어간다. 불투명 기기 픽셀 18,848개, 부분 알파 **0개**. |
| 기존 기본 표시 | PASS (DPR 2) | 환경변수 없이 `npm run build`한 파일 URL로 Electron 실행. 캔버스 CSS 360×240, backing 720×480, 가시 bbox x=336..383, y=384..443로 **48×60** 기기 픽셀(기존 CSS 24×30). 부분 알파 0개. HQ가 기본 자산을 바꾸지 않았다. |
| alpha bbox 기반 클릭 사각형 | 부분 확인 | `hqOpaqueBounds`·`hqPlacement`·`isInsideRect`·`createHitTracker`의 연결을 코드와 Vitest에서 확인했다. 실측 HQ 가시 bbox의 CSS 변환은 x=142..220 미만, y=142..232 미만이다. 이 사각형의 내부와 외부에서 실제 Electron `setIgnoreMouseEvents` 호출을 main 프로세스에서 계측하지 못했으므로 IPC 전달·OS 클릭 결과의 PASS는 보류한다. |
| 기기 픽셀 정수 렌더 | 부분 확인 | 실제 DPR 2 화면에 부분 알파가 없고, `paintHqPixels`는 정수 기기 픽셀 `fillRect`를 사용한다. 기존 Vitest는 DPR 1·1.5·2의 정수 배율·좌표를 확인한다. DPR 1·비정수 실제 디스플레이의 시각 결과는 미검증이다. |
| M2 연결 보존 | 부분 확인 | HQ 렌더러에서 `window.geurus.subscribeAgentSnapshot`가 노출되고 `AgentSnapshotConnection`이 두 화면 분기 밖에 유지된다. 별도 실제 revision 전달은 이번 HQ 실행에서 반복 계측하지 않았다. M2 격리 통합 검증은 `docs/qa/M2_DATA_LAYER_QA.md` 참조. |

CDP `Input.dispatchMouseEvent`로 렌더러의 안팎 좌표에 마우스 이동 이벤트를 보내고 캔버스 hit test를 확인했다. 이 방식은 OS 데스크톱 합성 및 창 뒤 앱의 클릭 수신을 증명하지 않는다. preload 브리지 메서드는 contextBridge에 의해 읽기 전용으로 노출되어 렌더러에서 호출을 가로채 계측할 수 없었다. 따라서 실제 IPC 상태 전환과 OS 클릭 통과는 PASS로 기재하지 않았다.

## 회귀 명령

- `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test`: **19개 파일, 259개 테스트 통과**
- `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run build`: **typecheck·renderer/main/preload 빌드 통과**
- `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run snapshot:check`: **원본 스프라이트 스냅샷 일치**

## 결함과 남은 검증

- **확정 결함: 없음.** 이번 독립 검증에서 Critical/High/Medium/Low 재현 결함은 발견되지 않았다.
- **미검증:** 실제 OS에서 몸통 안 클릭 수신, 잎 사이 투명 틈 클릭 수신, bbox 직후 바깥 클릭 통과, 마우스 진입·이탈, 재로드/크래시 후 복귀, Spaces/전체 화면, DPR 1·비정수 디스플레이 육안, 밝고 어두운 배경의 계단 경계. B 크기 제품 채택 전에 실기기 체크가 필요하다.
- 새 사용자 노출 카피는 없다. `docs/design/writing-guide.html`의 문구 검수 대상은 발생하지 않았다.

검증용 Electron·Vite 프로세스를 종료하고 임시 QA 스크립트를 저장소 밖 `/tmp`에 두었다. 저장소의 앱 구현 코드는 수정하지 않았다.

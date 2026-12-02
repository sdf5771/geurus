# M2 데이터 레이어 독립 QA

- 확인일: 2026-09-18 (Asia/Seoul)
- 환경: macOS, Node 24.21.0, Electron 44.4.1, Vitest 4.1.11
- 범위: `electron/agentMonitor.ts`, `electron/transcript.ts`, `electron/preload.ts`, `electron/main.ts`, `shared/ipc.ts`, `src/agents/`
- 개인정보 보호: 실제 Claude 프로젝트 원문을 열거나 보고서에 경로·프롬프트를 기록하지 않았다. 파일 감시 검증은 임시 디렉터리의 가상 데이터 fixture만 사용했다.

## 결과

| 검증 항목 | 결과 | 근거·한계 |
|---|---|---|
| meta ↔ 부모 Agent 호출 join | PASS | `electron/agentMonitor.test.ts`가 임시 프로젝트의 meta `toolUseId`·agent ID·부모 `cwd`를 결합하고 에이전트 1개, 프로젝트 키·유형을 확인한다. |
| `async_launched` 이후 완료 알림, 명시적 abnormal | PASS | `electron/transcript.test.ts`가 비동기 시작은 완료로 보지 않고 해당 task-notification 완료로 바뀌는 동작, 명시적 실패만 abnormal인 동작을 확인한다. |
| 도구 시작·결과 | PASS | 복수 미결 툴 중 최신 툴을 표시하고 결과가 기록되면 이전 미결 툴로 돌아가는 동작을 검증한다. |
| 신규 파일 add/change/unlink | PASS | 임시 meta 생성으로 에이전트 추가, 부모 JSONL 변경으로 상태·revision 갱신, meta 삭제 후 에이전트 제거를 watcher 테스트에서 확인한다. |
| 임시 rename·부분 줄 | PASS | meta의 짧은 rename 동안 기존 스냅샷 유지·복구 후 중복 없음, flush 전 불완전 JSONL 줄 무시를 검증한다. |
| symlink root 탈출 | PASS | 감시 루트 안의 외부 디렉터리 symlink에서 에이전트를 읽지 않는 fixture 테스트가 통과한다. |
| preload IPC 경계·구독/해제 | PASS | 신규 `electron/preload.qa.test.ts`에서 `window.geurus`에 계약된 함수 2개만 노출, 구독당 snapshot 요청, 이벤트 객체 비노출, 구독별 리스너 해제를 확인했다. |
| main IPC 송신자 경계 | 부분 확인 | `electron/main.ts`는 `event.sender === overlay.webContents` 조건을 둔다. 별도 창에서 실제 요청을 보내 거부를 관찰하는 통합 실행은 하지 못했으므로 동작 PASS는 보류한다. |
| StrictMode 재구독·revision 역전 | PASS | `src/agents/agentSnapshotStore.test.ts`가 mount→cleanup→mount에서 이전 콜백 차단·새 구독, 낮거나 같은 revision 무시를 확인한다. |
| 앱 단독 실행의 실제 스냅샷 전달 | PASS | 비패키징 전용 `GEURUS_DEV_PROJECTS_ROOT`로 임시 fixture를 지정하고 Electron 앱을 단독 실행했다. 로컬 DevTools 프로토콜에서 실제 렌더러 Zustand store를 읽어 초기 revision 1·`async_launched`·`Read`, 도구 결과+완료 알림 뒤 revision 2·`completed`·툴 없음, 새 meta 뒤 revision 3·에이전트 2개, meta 삭제 유예 뒤 revision 4·에이전트 1개를 확인했다. 실제 사용자 Claude 기록은 입력하지 않았다. |

## 실행 기록

- `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test`: **18개 파일, 254개 테스트 통과** (backend 회귀 2건 및 QA 테스트 포함)
- `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run build`: **typecheck·renderer/main/preload 빌드 통과**
- `PATH=/opt/homebrew/opt/node@24/bin:$PATH npx vitest run electron/preload.qa.test.ts`: **1개 테스트 통과**
- `PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run typecheck`: **통과** (새 QA 테스트 추가 후)

## 결함·출시 판단

- **확정 결함: 없음.**
- **M2 QA blocker: 없음.** 시작 루트 부재 후 생성 감지, append 추가 바이트만 읽기·부분 줄·파일 축소·rename 교체는 임시 fixture를 쓰는 `electron/agentMonitor.test.ts` 회귀 테스트로 확인했다. `bytesRead` 계측은 누적 추가 길이와 일치한다. 이 항목들은 독립 앱 UI가 아닌 모니터 통합 테스트의 증거다.
- main IPC에서 다른 `webContents`의 스냅샷 요청 거부는 코드의 송신자 조건만 확인했다. 별도 창을 만들어 거부를 실측하는 보안 통합 테스트는 미검증이다.
- 다른 사용자 노출 문구를 M2에서 추가하지 않아 라이팅 가이드 검수 대상은 없다.

## 격리 앱 스모크 실행·정리

- Node 24로 빌드한 뒤 임시 fixture만 담은 절대경로를 `GEURUS_DEV_PROJECTS_ROOT`에 지정했다. Vite 개발 서버를 따로 띄우고 `VITE_DEV_SERVER_URL`과 로컬 디버깅 포트로 Electron을 단독 실행했다.
- 로컬 프로토콜의 `Runtime.evaluate`에서 앱과 같은 개발 모듈 인스턴스의 `agentSnapshotStore.getState()`를 읽었다. 보고한 값은 fixture ID·상태·툴·revision만이며 프롬프트 원문은 읽거나 출력하지 않았다.
- Electron과 Vite를 종료했고 Geurus Electron 잔여 프로세스가 없음을 확인했다. 임시 fixture와 QA 하네스 파일은 제거했다.

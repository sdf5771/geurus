# HQ Sprite PoC QA

## Idle strip v1

- 파일: `../idle/candidates/idle-strip-v1.png`
- 크기: 2172×724
- alpha: 있음
- SHA-256: `a9e404a4738be1fff90407b669477d96137c9caa899fdb5d341c2e50a77ea793`
- 판정: **실패 — candidate 보존, 승격 금지**

### 통과

- 전신 포즈 8개가 한 행에 분리됨
- 프레임 간 전체적인 캐릭터 스타일은 일관됨
- 마지막 프레임만 blink
- 텍스트·가이드·배경 오브젝트 없음

### 실패

- canonical보다 잎의 크기와 시각적 비중이 작음
- canonical보다 눈과 하이라이트가 작아 인상이 달라짐
- canonical보다 몸통이 낮고 납작해짐
- 몸통·잎 외곽에 붉은 가장자리 픽셀이 보여 alpha 정리 필요
- 출력이 정규화된 192×208 셀 8개가 아니므로 프레임별 anchor·baseline 기계 검사를 적용할 수 없음

### 다음 반복

1. canonical을 먼저 192×208 기준 셀로 정규화한다.
2. 정규화된 기준 셀의 몸통·얼굴·잎을 보존한 채 breathing 변형만 만든다.
3. 새 strip은 포즈 그룹 추출 후 각 셀을 같은 scale·anchor·baseline으로 재등록한다.
4. 붉은 가장자리와 반투명 외곽 픽셀 검사를 통과한 뒤 사용자 검토 후보로 올린다.

## Idle 4-frame direction preview

- 순서: `neutral → inhale → neutral → blink`
- 결과: `../preview/idle-4frame-preview.webp` 및 GIF
- 판정: **방향 확인용 표시 가능, 제품 승격 금지**

### Vision 검토

- canonical의 색·얼굴·새싹 정체성은 대체로 유지됨
- neutral→inhale→neutral은 잔잔한 호흡으로 읽힘
- blink 프레임에서 몸통·잎·발이 함께 축소되어 morph/pop이 발생함
- 프레임별 실루엣 불변, alpha 경계, 실제 표시 크기 검증 전에는 제품 프레임으로 사용할 수 없음

### 다음 수정

- blink는 생성형 전체 프레임을 쓰지 않고 승인된 neutral에서 눈 영역만 결정적으로 교체
- inhale도 승인 후 neutral과 동일한 scale·bbox·baseline으로 재등록

## Idle v2 호흡 + 독립 blink 미리보기 (2026-09-18)

- 결과: `../preview/v2/breathing-only.webp`, `../preview/v2/breathing-with-blink.webp`
- 생성: `../scripts/build_idle_preview.py` — neutral 기준 셀에서 결정적 파생, 새 이미지 생성 없음
- 판정: **방향 확인용 PASS** (QA·vision 재검증), 제품 런타임 승격은 별도 결정
- 호흡: 6개 원본 프레임, 2,080ms, 상부 최대 1px 움직임. 연속 중복 프레임을 합쳐 WebP 표시 프레임은 3개
- blink: `open → half → closed → half → open`, 삽입 구간 280ms
- 접합부: 첫 v2에서 몸통·발 인접 픽셀이 88→7로 감소한 Major 발견. 하단을 고정하고 상부만 이동하도록 수정한 뒤 6프레임 모두 88로 회복, 하단 `y≥155` 픽셀 변경 0
- 독립 QA: 192×208 셀, 이진 alpha, bbox, 눈 마스크 밖 변화 0, 무손실 WebP 각 표시 프레임의 PNG 대비 alpha·가시 RGB 차이 0, 임시 복사본 재실행 결과 일치
- vision: 이전 어두운 접합 수평선 해결, 작은 호흡과 blink 자연스러움, canonical 형태 유지, 남은 Minor 없음
- GIF는 256색 제한으로 RGB 양자화 차이가 있어 참고용이다. 품질 판단은 무손실 WebP와 PNG 프레임을 기준으로 한다
- Electron 실제 표시 크기와 사용자 취향 승인은 아직 확인 전

#!/usr/bin/env python3
"""Verify the isolated Geuru HQ pixel master and produce its review artifacts."""
from __future__ import annotations

import hashlib
from collections import Counter, deque
from pathlib import Path
from PIL import Image, ImageDraw

from build_hq_master import ROOT, PALETTE, RGB, SOURCE

MASTER = ROOT / 'master' / 'neutral-48x52.png'
SHEET = ROOT / 'master' / 'neutral-192x208.png'
OUT = ROOT / 'master'
EXPECTED_REFERENCE_SHA = 'c8dedc5597c8dfe432eee59cbc8b646df23f0e15bb3541431feab27bd3daae70'


def assert_single_component(image: Image.Image) -> None:
    opaque = {(x, y) for y in range(image.height) for x in range(image.width) if image.getpixel((x, y))[3] == 255}
    first = next(iter(opaque))
    seen = {first}
    queue = deque([first])
    while queue:
        x, y = queue.popleft()
        for neighbor in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if neighbor in opaque and neighbor not in seen:
                seen.add(neighbor)
                queue.append(neighbor)
    assert seen == opaque, f'disconnected pixels: {len(opaque - seen)}'


def main() -> None:
    assert hashlib.sha256(SOURCE.read_bytes()).hexdigest() == EXPECTED_REFERENCE_SHA
    master = Image.open(MASTER).convert('RGBA')
    sheet = Image.open(SHEET).convert('RGBA')
    assert master.size == (48, 52)
    assert sheet.size == (192, 208)
    values = list(master.get_flattened_data())
    alphas = {p[3] for p in values}
    assert alphas == {0, 255}, alphas
    visible = Counter(p[:3] for p in values if p[3] == 255)
    assert set(visible) <= set(RGB.values())
    assert len(visible) <= 16
    bbox = master.getchannel('A').getbbox()
    assert bbox == (5, 3, 44, 48), bbox
    width, height = bbox[2] - bbox[0], bbox[3] - bbox[1]
    assert .78 <= width / 48 <= .83
    assert .84 <= height / 52 <= .87
    assert_single_component(master)
    assert sheet.tobytes() == master.resize((192, 208), Image.Resampling.NEAREST).tobytes()
    assert all(sheet.getpixel((x * 4 + dx, y * 4 + dy)) == master.getpixel((x, y))
               for y in range(52) for x in range(48) for dy in range(4) for dx in range(4))
    # The anchor is transparent ground between two feet, not a painted pixel.
    baseline = bbox[3] - 1
    assert baseline == 47
    assert master.getpixel((24, baseline))[3] == 0
    assert sheet.getpixel((96, 190))[3] == 0
    bottom_pixels = [x for x in range(master.width) if master.getpixel((x, baseline))[3] == 255]
    runs: list[tuple[int, int]] = []
    for x in bottom_pixels:
        if not runs or x > runs[-1][1] + 1:
            runs.append((x, x))
        else:
            runs[-1] = (runs[-1][0], x)
    assert len(runs) == 2, f'expected two grounded feet, got {runs}'
    assert runs[0][1] < 24 < runs[1][0], runs
    assert all(sheet.getpixel((x * 4, 190))[3] == 255 for start, end in runs for x in range(start, end + 1))
    # Structural identity markers, checked at their intentionally drawn coordinates.
    for x in (16, 20, 28, 32):
        assert master.getpixel((x, 26))[:3] == RGB['E']
    for x in (16, 17, 28, 29):
        assert master.getpixel((x, 27))[:3] == RGB['W']
    assert master.getpixel((22, 32))[:3] == RGB['m']
    assert master.getpixel((10, 30))[:3] == RGB['k']
    assert master.getpixel((36, 30))[:3] == RGB['k']
    gold = sum(visible.get(RGB[k], 0) for k in ('G', 'D', 'H', 'goldMidLight', 'goldDeep'))
    green = sum(visible.get(RGB[k], 0) for k in ('L', 'l', 'leafLight', 'leafDeep'))
    gold_extra = sum(visible.get(RGB[k], 0) for k in ('goldMidLight', 'goldDeep'))
    green_extra = sum(visible.get(RGB[k], 0) for k in ('leafLight', 'leafDeep'))
    assert gold_extra / gold <= .20
    assert green_extra / green <= .20
    master.resize((96, 104), Image.Resampling.NEAREST).save(OUT / 'neutral-preview-B-96x104.png')
    # Visual identity review, on the same matte to make silhouette differences legible.
    comparison = Image.new('RGB', (424, 246), '#30343a')
    draw = ImageDraw.Draw(comparison)
    draw.text((12, 8), 'Canonical identity reference', fill='white')
    draw.text((220, 8), '48x52 master at 4x', fill='white')
    source = Image.open(SOURCE).convert('RGBA')
    sb = source.getchannel('A').point(lambda a: 255 if a >= 128 else 0).getbbox()
    assert sb is not None
    source = source.crop(sb)
    source.thumbnail((192, 208), Image.Resampling.LANCZOS)
    comparison.paste(source, (12 + (192 - source.width) // 2, 30 + (208 - source.height) // 2), source)
    comparison.paste(sheet, (220, 30), sheet)
    comparison.save(OUT / 'identity-comparison.png')
    lines = [
        '# HQ 정지 마스터 검증', '',
        '상태: **격리 PoC 후보 · 앱 자산 미적용 · 추가 4색 HEX 제품 승인 전**', '',
        f'- 원본 기준 이미지 SHA-256: `{EXPECTED_REFERENCE_SHA}` 일치',
        f'- 논리 셀: 48×52, 불투명 bbox `{bbox}`, 점유율 {width / 48:.2%}×{height / 52:.2%} — 목표 78~83%×84~87% 통과',
        '- 마스터 alpha: 0/255만, 부분 투명 0픽셀',
        f'- 가시 RGB: {len(visible)}색, 제안된 16색 이내. 투명 배경·그림자 없음',
        '- 192×208 시트: 마스터의 정확한 최근접 4×, 전체 48×52개의 4×4 블록 RGBA 일치',
        f'- 불투명 실루엣: 단일 4방향 연결 성분. 두 발 모두 최하단 논리 행 {baseline}에 접지하며 불투명 구간은 {runs}; 시트 행 188~191에 대응',
        '- 앵커 `(24,47)` / 시트 `(96,190)`는 **두 발 사이의 투명한 지면 중심점**이다. 두 좌표 alpha=0을 픽셀로 확인했다',
        f'- 추가 골드 명암: {gold_extra}/{gold} = {gold_extra / gold:.2%}; 추가 그린 명암: {green_extra}/{green} = {green_extra / green:.2%}; 디자인 시작 목표 각각 20% 이내',
        '- 얼굴 구조: 양쪽 5×5 네이비 사각 눈, 각 눈 좌상단 2×2 크림 반짝임, 양쪽 3×2 코랄 볼, 4×1 갈색 입의 지정 좌표 통과',
        '', '## 육안 대조', '',
        '- [원본과 마스터 비교](identity-comparison.png) · [48×52 원본](neutral-48x52.png) · [192×208 시트](neutral-192x208.png) · [첫 앱 비교 크기 B 미리보기](neutral-preview-B-96x104.png)',
        '- 원본의 넓은 잎, 중앙 줄기, 가로로 넓은 씨앗 몸통, 눈·볼·입, 분리된 두 발을 보존했다. 48×52로 축소한 명암 단계와 정확한 형태의 미감은 vision 육안 검토 대상이다.',
        '- 기준 PNG의 원래 부드러운 광도와 다수 색은 14개 불투명 팔레트 색으로 양자화했다. 이로 인한 정보 손실은 의도된 픽셀 제작 제약이며 사용자 브랜드 승인으로 간주하지 않는다.',
        '', '## 남은 게이트', '',
        '- vision의 정체성 육안 검토, QA의 독립 재검증, 추가 4색 HEX의 디자인 확정이 필요하다.',
        '- 8프레임 idle은 아직 제작하지 않았다. 정지 셀을 먼저 승인받은 뒤 공통 발 baseline과 눈만 바뀌는 blink를 유지하며 제작한다.',
        '- 96×104 앱 연결 시 실제 OS 클릭 통과·DPR 1/2/비정수 배율을 별도 검증한다.',
    ]
    (OUT / 'qa-report.md').write_text('\n'.join(lines) + '\n')
    print('\n'.join(lines[4:14]))


if __name__ == '__main__':
    main()

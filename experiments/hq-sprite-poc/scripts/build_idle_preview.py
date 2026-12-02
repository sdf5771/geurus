#!/usr/bin/env python3
"""Build deterministic Geuru idle/breathing previews from the approved neutral cell."""

from __future__ import annotations

import json
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "preview" / "neutral-192x208.png"
OUT = ROOT / "preview" / "v2"
SIZE = (192, 208)
BASELINE = 190
BREATH_DY = [0, 0, -1, -1, 0, 0]
BREATH_ANCHOR_Y = 155
BREATH_MS = [360, 340, 340, 340, 340, 360]  # 2.08 seconds
BLINK_MS = [70, 70, 70, 70]  # half, closed, half, open = 280ms


def alpha_bbox(image: Image.Image) -> list[int]:
    bbox = image.getchannel("A").getbbox()
    assert bbox is not None
    assert 0 <= bbox[0] < bbox[2] <= SIZE[0]
    assert 0 <= bbox[1] < bbox[3] <= SIZE[1]
    return list(bbox)


def binary_alpha(image: Image.Image) -> Image.Image:
    image = image.convert("RGBA")
    assert image.size == SIZE, f"expected {SIZE}, got {image.size}"
    pixels = image.load()
    for y in range(image.height):
        for x in range(image.width):
            r, g, b, a = pixels[x, y]
            pixels[x, y] = (r, g, b, 255) if a >= 128 else (0, 0, 0, 0)
    return image


def is_boundary(image: Image.Image, x: int, y: int) -> bool:
    pixels = image.load()
    for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
        if not (0 <= nx < image.width and 0 <= ny < image.height):
            return True
        if pixels[nx, ny][3] == 0:
            return True
    return False


def is_fringe(rgb: tuple[int, int, int]) -> bool:
    """Match only saturated red/orange contamination, excluding gold and coral.

    The green ceiling rejects the gold body (G≈156), while the red dominance and
    blue ceiling target the accidental hot-red/orange outline. Internal coral
    cheeks are preserved because replacement is additionally restricted to the
    alpha boundary.
    """
    r, g, b = rgb
    return r >= 190 and g <= 120 and b <= 75 and r - g >= 80 and g - b >= 15


def nearest_non_fringe_color(image: Image.Image, sx: int, sy: int) -> tuple[int, int, int, int]:
    pixels = image.load()
    queue = deque([(sx, sy)])
    seen = {(sx, sy)}
    while queue:
        x, y = queue.popleft()
        rgba = pixels[x, y]
        if rgba[3] == 255 and not is_fringe(rgba[:3]):
            return rgba
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < image.width and 0 <= ny < image.height and (nx, ny) not in seen:
                seen.add((nx, ny))
                queue.append((nx, ny))
    raise AssertionError("no non-fringe opaque replacement color found")


def clean_fringe(image: Image.Image) -> tuple[Image.Image, int]:
    result = image.copy()
    source = image.copy()
    pixels = source.load()
    targets = [
        (x, y)
        for y in range(source.height)
        for x in range(source.width)
        if pixels[x, y][3] == 255 and is_boundary(source, x, y) and is_fringe(pixels[x, y][:3])
    ]
    out = result.load()
    for x, y in targets:
        out[x, y] = nearest_non_fringe_color(source, x, y)
    return result, len(targets)


def foot_mask(image: Image.Image) -> set[tuple[int, int]]:
    """Select the two dark-brown lower foot lobes even when alpha-touches body."""
    pixels = image.load()
    candidates = {
        (x, y)
        for y in range(163, image.height)
        for x in range(image.width)
        if pixels[x, y][3] == 255
        and pixels[x, y][0] <= 175
        and pixels[x, y][1] <= 115
        and pixels[x, y][2] <= 65
    }
    assert candidates, "foot mask is empty"
    return candidates


def breathing_frame(neutral: Image.Image, feet: set[tuple[int, int]], dy: int) -> Image.Image:
    """Raise the upper body 1px while preserving the entire lower attachment.

    Destination rows above y=155 sample the source row immediately below;
    rows y>=155 stay unchanged. The source row 155 is therefore duplicated at
    the transition, a one-pixel squash/stretch rather than a detached sprite.
    Every face row is translated rigidly and the canonical lower silhouette,
    feet, and foot-to-body contacts remain byte-identical.
    """
    assert dy in (0, -1)
    if dy == 0:
        return neutral.copy()
    frame = neutral.copy()
    src, dst = neutral.load(), frame.load()
    for y in range(BREATH_ANCHOR_Y):
        for x in range(SIZE[0]):
            dst[x, y] = src[x, y + 1]
    for y in range(BREATH_ANCHOR_Y, SIZE[1]):
        for x in range(SIZE[0]):
            assert dst[x, y] == src[x, y]
    for x, y in feet:
        assert dst[x, y] == src[x, y]
    return frame


def foot_body_contact_sites(image: Image.Image, feet: set[tuple[int, int]]) -> int:
    """QA metric: unique fixed-foot pixels 4-neighboring opaque non-foot body.

    A foot pixel contributes exactly once even if multiple of its up/down/
    left/right neighbors are body pixels. This reproduces the QA 88→7 metric.
    """
    alpha = image.getchannel("A").load()
    sites = 0
    for x, y in feet:
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < SIZE[0] and 0 <= ny < SIZE[1] and (nx, ny) not in feet and alpha[nx, ny] == 255:
                sites += 1
                break
    return sites


def dark_components(image: Image.Image) -> list[set[tuple[int, int]]]:
    pixels = image.load()
    candidates = {
        (x, y)
        for y in range(92, 139)
        for x in range(55, 143)
        if pixels[x, y][3] == 255 and max(pixels[x, y][:3]) < 100
    }
    components: list[set[tuple[int, int]]] = []
    while candidates:
        seed = candidates.pop()
        component = {seed}
        queue = [seed]
        while queue:
            x, y = queue.pop()
            for point in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if point in candidates:
                    candidates.remove(point)
                    component.add(point)
                    queue.append(point)
        components.append(component)
    return components


def eye_boxes(image: Image.Image) -> list[tuple[int, int, int, int]]:
    eyes = []
    for component in dark_components(image):
        xs = [point[0] for point in component]
        ys = [point[1] for point in component]
        box = (min(xs), min(ys), max(xs) + 1, max(ys) + 1)
        width, height = box[2] - box[0], box[3] - box[1]
        if len(component) >= 100 and width >= 10 and height >= 10:
            eyes.append(box)
    eyes.sort()
    assert len(eyes) == 2, f"expected two eye components, got {eyes}"
    return eyes


def representative_gold(image: Image.Image, box: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    pixels = image.load()
    samples = []
    x0, y0, x1, y1 = box
    for y in range(max(0, y0 - 4), min(SIZE[1], y1 + 4)):
        for x in range(max(0, x0 - 4), min(SIZE[0], x1 + 4)):
            r, g, b, a = pixels[x, y]
            if a == 255 and r >= 170 and 105 <= g <= 195 and b <= 100:
                samples.append((r, g, b))
    assert samples
    samples.sort(key=lambda color: sum(color))
    r, g, b = samples[len(samples) // 2]
    return r, g, b, 255


def make_blink(neutral: Image.Image, boxes: list[tuple[int, int, int, int]], state: str) -> tuple[Image.Image, set[tuple[int, int]]]:
    assert state in {"half", "closed"}
    frame = neutral.copy()
    draw = ImageDraw.Draw(frame)
    eye_mask: set[tuple[int, int]] = set()
    navy = (20, 29, 39, 255)
    for box in boxes:
        x0, y0, x1, y1 = box
        # Include a one-pixel halo so cream highlights belonging to the eye are removed.
        mask_box = (x0 - 1, y0 - 1, x1, y1)
        gold = representative_gold(neutral, mask_box)
        draw.rectangle(mask_box, fill=gold)
        eye_mask.update(
            (x, y)
            for y in range(mask_box[1], mask_box[3] + 1)
            for x in range(mask_box[0], mask_box[2] + 1)
        )
        cx = (x0 + x1 - 1) // 2
        if state == "half":
            top = y0 + (y1 - y0) // 2
            draw.rectangle((cx - 5, top, cx + 5, top + 4), fill=navy)
        else:
            cy = y0 + (y1 - y0) * 2 // 3
            draw.rectangle((cx - 5, cy, cx + 5, cy + 2), fill=navy)
    return frame, eye_mask


def assert_binary_alpha(image: Image.Image) -> None:
    assert image.size == SIZE
    assert set(image.getchannel("A").tobytes()).issubset({0, 255})


def assert_unchanged_outside_mask(reference: Image.Image, candidate: Image.Image, mask: set[tuple[int, int]]) -> int:
    ref, got = reference.load(), candidate.load()
    diff = 0
    for y in range(SIZE[1]):
        for x in range(SIZE[0]):
            if (x, y) not in mask and ref[x, y] != got[x, y]:
                diff += 1
    assert diff == 0, f"blink changed {diff} pixels outside eye mask"
    return diff


def save_animation(frames: list[Image.Image], durations: list[int], stem: Path) -> dict:
    assert len(frames) == len(durations)
    # Pillow coalesces adjacent identical frames. Record that as one displayed
    # full-canvas frame with the sum of the intended timeline durations.
    displayed: list[Image.Image] = []
    displayed_ms: list[int] = []
    for frame, duration in zip(frames, durations):
        if displayed and frame.tobytes() == displayed[-1].tobytes():
            displayed_ms[-1] += duration
        else:
            displayed.append(frame.copy())
            displayed_ms.append(duration)

    # WebP lossless preserves the full RGBA canvas. Force a keyframe for every
    # displayed frame so no previous-frame blending/disposal is required.
    displayed[0].save(
        stem.with_suffix(".webp"),
        save_all=True,
        append_images=displayed[1:],
        duration=displayed_ms,
        loop=0,
        lossless=True,
        exact=True,
        minimize_size=False,
        kmin=1,
        kmax=1,
        method=6,
        background=(0, 0, 0, 0),
    )

    # GIF has a 256-colour limit. Reserve palette index 0 for transparency and
    # quantize every full canvas against one shared 255-colour palette.
    palette_source = Image.new("RGB", (SIZE[0], SIZE[1] * len(displayed)))
    for index, frame in enumerate(displayed):
        palette_source.paste(frame.convert("RGB"), (0, index * SIZE[1]))
    palette = palette_source.quantize(colors=255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    rgb_palette = palette.getpalette()[: 255 * 3]
    full_palette = [0, 0, 0] + rgb_palette
    full_palette += [0] * (768 - len(full_palette))
    indexed = []
    for frame in displayed:
        quantized = frame.convert("RGB").quantize(palette=palette, dither=Image.Dither.NONE)
        source_bytes = quantized.tobytes()
        alpha_bytes = frame.getchannel("A").tobytes()
        mapped = bytes((value + 1) if alpha else 0 for value, alpha in zip(source_bytes, alpha_bytes))
        gif_frame = Image.frombytes("P", SIZE, mapped)
        gif_frame.putpalette(full_palette)
        gif_frame.info["transparency"] = 0
        indexed.append(gif_frame)
    indexed[0].save(
        stem.with_suffix(".gif"),
        save_all=True,
        append_images=indexed[1:],
        duration=displayed_ms,
        loop=0,
        disposal=2,
        transparency=0,
        optimize=False,
    )

    report = {"sourceFrames": len(frames), "displayedFrames": len(displayed), "durationMs": sum(displayed_ms)}
    for extension in ("webp", "gif"):
        encoded = Image.open(stem.with_suffix(f".{extension}"))
        assert encoded.n_frames == len(displayed), (extension, encoded.n_frames, len(displayed))
        alpha_diff = visible_rgb_diff = max_channel_diff = channel_error_sum = 0
        total_visible_channels = 0
        actual_ms = []
        for index, expected in enumerate(displayed):
            # seek + convert yields the independently composited display canvas.
            encoded.seek(index)
            actual = encoded.convert("RGBA")
            assert actual.size == SIZE
            assert_binary_alpha(actual)
            actual_ms.append(encoded.info["duration"])
            source_bytes, decoded_bytes = expected.tobytes(), actual.tobytes()
            for offset in range(0, len(source_bytes), 4):
                source_alpha = source_bytes[offset + 3]
                decoded_alpha = decoded_bytes[offset + 3]
                if source_alpha != decoded_alpha:
                    alpha_diff += 1
                if source_alpha:
                    rgb_errors = [abs(source_bytes[offset + channel] - decoded_bytes[offset + channel]) for channel in range(3)]
                    if any(rgb_errors):
                        visible_rgb_diff += 1
                    max_channel_diff = max(max_channel_diff, *rgb_errors)
                    channel_error_sum += sum(rgb_errors)
                    total_visible_channels += 3
        assert actual_ms == displayed_ms, (extension, actual_ms, displayed_ms)
        assert alpha_diff == 0, (extension, alpha_diff)
        if extension == "webp":
            assert visible_rgb_diff == 0, visible_rgb_diff
        report[extension] = {
            "decodedFrames": encoded.n_frames,
            "decodedDurationMs": sum(actual_ms),
            "alphaMismatchPixels": alpha_diff,
            "visibleRgbMismatchPixels": visible_rgb_diff,
            "meanAbsoluteRgbChannelError": round(channel_error_sum / max(total_visible_channels, 1), 4),
            "maxRgbChannelError": max_channel_diff,
            "pixelExactVisible": alpha_diff == 0 and visible_rgb_diff == 0,
        }
    return report


def contact_sheet(neutral: Image.Image, breathing: list[Image.Image], blink: list[Image.Image]) -> Image.Image:
    margin, label_h = 12, 22
    cols = max(len(breathing), len(blink))
    sheet = Image.new("RGBA", (margin * 2 + cols * SIZE[0], margin * 3 + 2 * (SIZE[1] + label_h)), (28, 31, 38, 255))
    draw = ImageDraw.Draw(sheet)
    for row, (title, frames) in enumerate((('breathing', breathing), ('blink', blink))):
        y = margin + row * (SIZE[1] + label_h + margin)
        draw.text((margin, y), title, fill=(255, 255, 255, 255))
        for col, frame in enumerate(frames):
            sheet.alpha_composite(frame, (margin + col * SIZE[0], y + label_h))
    return sheet


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    breathing_dir = OUT / "breathing"
    blink_dir = OUT / "blink"
    breathing_dir.mkdir(exist_ok=True)
    blink_dir.mkdir(exist_ok=True)

    neutral, fringe_count = clean_fringe(binary_alpha(Image.open(INPUT)))
    neutral.save(OUT / "neutral-clean.png")
    feet = foot_mask(neutral)
    breathing = [breathing_frame(neutral, feet, dy) for dy in BREATH_DY]
    baseline_contacts = foot_body_contact_sites(neutral, feet)
    frame_contacts = [foot_body_contact_sites(frame, feet) for frame in breathing]
    minimum_contacts = (baseline_contacts * 9 + 9) // 10  # at least 90% of neutral
    maximum_contacts = (baseline_contacts * 11) // 10  # at most 110% of neutral
    assert baseline_contacts == 88, f"neutral foot-contact definition drifted: {baseline_contacts}"
    assert all(minimum_contacts <= count <= maximum_contacts for count in frame_contacts), (
        baseline_contacts, frame_contacts, minimum_contacts, maximum_contacts
    )
    for index, frame in enumerate(breathing, 1):
        assert_binary_alpha(frame)
        frame.save(breathing_dir / f"{index:02d}.png")

    boxes = eye_boxes(neutral)
    half, half_mask = make_blink(neutral, boxes, "half")
    closed, closed_mask = make_blink(neutral, boxes, "closed")
    eye_mask = half_mask | closed_mask
    half_diff = assert_unchanged_outside_mask(neutral, half, eye_mask)
    closed_diff = assert_unchanged_outside_mask(neutral, closed, eye_mask)
    for image in (neutral, half, closed):
        assert_binary_alpha(image)
    neutral.save(blink_dir / "open.png")
    half.save(blink_dir / "half.png")
    closed.save(blink_dir / "closed.png")

    breathing_encoding = save_animation(breathing, BREATH_MS, OUT / "breathing-only")
    blink_sequence = [half, closed, half, neutral]
    combined = breathing + breathing + blink_sequence
    combined_ms = BREATH_MS + BREATH_MS + BLINK_MS
    combined_encoding = save_animation(combined, combined_ms, OUT / "breathing-with-blink")
    contact_sheet(neutral, breathing, [neutral, half, closed, half, neutral]).save(OUT / "contact-sheet.png")

    manifest = {
        "source": str(INPUT.relative_to(ROOT)),
        "cell": {"width": SIZE[0], "height": SIZE[1]},
        "baseline": BASELINE,
        "fringe": {"replacedPixels": fringe_count},
        "feet": {"fixedPixels": len(feet)},
        "eyes": {"boxes": [list(box) for box in boxes], "outsideMaskDiff": {"half": half_diff, "closed": closed_diff}},
        "breathing": {
            "order": [f"breathing/{index:02d}.png" for index in range(1, 7)],
            "dy": BREATH_DY,
            "durationMs": BREATH_MS,
            "totalDurationMs": sum(BREATH_MS),
            "bbox": [alpha_bbox(frame) for frame in breathing],
            "footPixelsUnchanged": True,
            "upperBodyAnchorY": BREATH_ANCHOR_Y,
            "footBodyContact": {
                "definition": "unique fixed foot pixels with at least one opaque non-foot 4-neighbor",
                "baseline": baseline_contacts,
                "perFrame": frame_contacts,
                "allowedInclusive": [minimum_contacts, maximum_contacts],
                "passed": True,
            },
        },
        "blink": {
            "order": ["blink/open.png", "blink/half.png", "blink/closed.png", "blink/half.png", "blink/open.png"],
            "insertedDurationMs": sum(BLINK_MS),
            "bbox": [alpha_bbox(frame) for frame in (neutral, half, closed, half, neutral)],
            "outsideEyeMaskUnchanged": True,
        },
        "validation": {
            "allCells192x208": True,
            "binaryAlpha": True,
            "usedBboxesInsideCanvas": True,
            "encodedAnimation": {
                "breathingOnly": breathing_encoding,
                "breathingWithBlink": combined_encoding,
            },
            "qualityGate": "lossless WebP and PNG; GIF is reference-only because its 256-colour palette cannot preserve the source RGB exactly",
        },
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest["validation"] | {"fringeReplaced": fringe_count, "fixedFootPixels": len(feet)}, ensure_ascii=False))


if __name__ == "__main__":
    main()

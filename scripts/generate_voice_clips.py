#!/usr/bin/env python3
"""Generate pre-rendered MP3 coach voice clips from src/voiceCatalog.json using edge-tts."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

try:
    import edge_tts
except ImportError:
    print(
        "ERROR: edge-tts is not installed in this Python environment.\n"
        "Install it in a virtualenv, e.g.:\n"
        "  python3 -m venv /tmp/edge-tts-venv && /tmp/edge-tts-venv/bin/pip install edge-tts\n"
        "  /tmp/edge-tts-venv/bin/python scripts/generate_voice_clips.py",
        file=sys.stderr,
    )
    sys.exit(1)

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CATALOG = REPO_ROOT / "src" / "voiceCatalog.json"
DEFAULT_OUT_DIR = REPO_ROOT / "public" / "audio" / "voice"
MAX_RETRIES = 4


async def generate_one(
    entry: dict,
    out_dir: Path,
    voice: str,
    rate: str,
    pitch: str,
    force: bool,
    sem: asyncio.Semaphore,
) -> tuple[str, str]:
    clip_id = entry["id"]
    tts_text = entry.get("ttsText") or entry["text"]
    dest = out_dir / f"{clip_id}.mp3"

    if not force and dest.exists() and dest.stat().st_size > 0:
        return ("skipped", clip_id)

    tmp_path = out_dir / f".{clip_id}.mp3.tmp"
    async with sem:
        for attempt in range(1, MAX_RETRIES + 1):
            try:
                communicate = edge_tts.Communicate(
                    text=tts_text,
                    voice=voice,
                    rate=rate,
                    pitch=pitch,
                )
                await communicate.save(str(tmp_path))
                if not tmp_path.exists() or tmp_path.stat().st_size == 0:
                    raise RuntimeError("edge-tts wrote empty output file")
                tmp_path.replace(dest)
                return ("generated", clip_id)
            except Exception as exc:
                if tmp_path.exists():
                    try:
                        tmp_path.unlink()
                    except OSError:
                        pass
                if attempt == MAX_RETRIES:
                    print(f"FAILED {clip_id} ({tts_text!r}): {exc}", file=sys.stderr)
                    return ("failed", clip_id)
                await asyncio.sleep(0.8 * (2 ** (attempt - 1)))

    return ("failed", clip_id)


async def run(args: argparse.Namespace) -> int:
    catalog_path = Path(args.catalog)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    with catalog_path.open("r", encoding="utf-8") as fh:
        entries = json.load(fh)

    sem = asyncio.Semaphore(max(1, args.concurrency))
    tasks = [
        generate_one(
            entry=entry,
            out_dir=out_dir,
            voice=args.voice,
            rate=args.rate,
            pitch=args.pitch,
            force=args.force,
            sem=sem,
        )
        for entry in entries
    ]
    results = await asyncio.gather(*tasks)

    generated = [cid for status, cid in results if status == "generated"]
    skipped = [cid for status, cid in results if status == "skipped"]
    failed = [cid for status, cid in results if status == "failed"]

    total_bytes = sum(
        (out_dir / f"{entry['id']}.mp3").stat().st_size
        for entry in entries
        if (out_dir / f"{entry['id']}.mp3").exists()
    )

    print(
        f"Voice clips summary ({args.voice}, rate={args.rate}, pitch={args.pitch}): "
        f"{len(generated)} generated, {len(skipped)} skipped, {len(failed)} failed "
        f"| total size: {total_bytes / 1024:.1f} KB"
    )
    if failed:
        print(f"Failed clip IDs: {', '.join(failed)}", file=sys.stderr)
        return 1
    return 0


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", default=str(DEFAULT_CATALOG), help="Path to voiceCatalog.json")
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR), help="Output directory for MP3 files")
    parser.add_argument("--voice", default="en-US-GuyNeural", help="edge-tts neural voice name")
    parser.add_argument("--rate", default="+12%", help="Speech rate offset (e.g. +12%%)")
    parser.add_argument("--pitch", default="+2Hz", help="Speech pitch offset (e.g. +2Hz)")
    parser.add_argument("--concurrency", type=int, default=4, help="Concurrent TTS requests")
    parser.add_argument("--force", action="store_true", help="Overwrite existing non-empty MP3 files")
    return parser.parse_args()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run(parse_args())))

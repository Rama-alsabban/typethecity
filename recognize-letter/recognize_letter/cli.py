"""Command line interface: python -m recognize_letter [options]."""

from __future__ import annotations

import argparse
import multiprocessing as mp
import os
import sys
import time
import traceback
from pathlib import Path

from .loader import list_images
from .pipeline import process_image, unique_slugs, write_aggregates, write_upload_files

PKG_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INPUT = PKG_ROOT.parent / "data" / "images"
DEFAULT_OUTPUT = PKG_ROOT / "output"

_THREADS = None


def _init_worker(threads):
    global _THREADS
    _THREADS = threads


def _job(args):
    path, out_dir, slug, min_conf, min_h = args
    try:
        return process_image(Path(path), Path(out_dir), slug, min_conf, threads=_THREADS, min_height=min_h), None
    except Exception:  # keep going on a broken file
        return None, f"{Path(path).name}: {traceback.format_exc(limit=3)}"


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="recognize_letter",
                                description="Find, recognize and trace letters in street photos (candidates for review).")
    p.add_argument("--input", type=Path, default=DEFAULT_INPUT, help="folder of photos (read-only)")
    p.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="output folder")
    p.add_argument("--limit", type=int, default=None, help="process only the first N images")
    p.add_argument("--min-confidence", type=float, default=0.7, help="drop characters below this confidence")
    p.add_argument("--min-height", type=float, default=24.0,
                   help="drop glyphs shorter than this many px in the downscaled photo (fine print traces badly)")
    p.add_argument("--only", action="append", default=None,
                   help="process only this file name (repeatable)")
    p.add_argument("--workers", type=int, default=max(1, min(6, (os.cpu_count() or 2) // 2)),
                   help="parallel worker processes")
    return p


def main(argv: list[str] | None = None) -> int:
    a = build_parser().parse_args(argv)
    inp, out = a.input.resolve(), a.output.resolve()
    if not inp.is_dir():
        print(f"input folder not found: {inp}", file=sys.stderr)
        return 2
    if out == inp or inp in out.parents:
        print("refusing to write output inside the input folder", file=sys.stderr)
        return 2
    images = list_images(inp)
    slugs = unique_slugs([p.stem for p in images])  # slugs from the whole folder stay stable
    if a.only:
        wanted = {s.lower() for s in a.only}
        images = [p for p in images if p.name.lower() in wanted or p.stem.lower() in wanted]
    if a.limit is not None:
        images = images[: a.limit]
    if not images:
        print("no images to process", file=sys.stderr)
        return 1
    out.mkdir(parents=True, exist_ok=True)
    workers = max(1, min(a.workers, len(images)))
    threads = max(1, (os.cpu_count() or 2) // workers)
    jobs = [(str(p), str(out), slugs[p.stem], a.min_confidence, a.min_height) for p in images]
    t0 = time.time()
    errors = []
    done = 0

    def handle(res):
        nonlocal done
        r, err = res
        done += 1
        if err:
            errors.append(err)
            print(f"[{done}/{len(jobs)}] ERROR {err.splitlines()[0]}", flush=True)
            return
        write_upload_files(out, r)
        chars = "".join(c["ch"].lower() if c["lc"] else c["ch"] for c in r["candidates"])
        print(f"[{done}/{len(jobs)}] {r['source']}: {len(r['candidates'])} letters {chars[:60]} ({r['seconds']}s)",
              flush=True)

    if workers == 1:
        _init_worker(threads)
        for j in jobs:
            handle(_job(j))
    else:
        ctx = mp.get_context("spawn")
        with ctx.Pool(workers, initializer=_init_worker, initargs=(threads,)) as pool:
            for res in pool.imap_unordered(_job, jobs):
                handle(res)

    summary = write_aggregates(out)
    print(f"done in {time.time() - t0:.1f}s: {summary['total_letters']} letters from {summary['images']} images "
          f"in {out}")
    print("found A-Z:", "".join(summary["found_AZ"]) or "-")
    print("missing A-Z:", "".join(summary["missing_AZ"]) or "-")
    if errors:
        print(f"{len(errors)} image(s) failed:", file=sys.stderr)
        for e in errors:
            print(e, file=sys.stderr)
    return 0 if not errors else 1

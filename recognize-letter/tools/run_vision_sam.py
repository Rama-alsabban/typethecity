"""Run the Apple Vision + RapidOCR cross-check with SAM 2 masks on chosen photos.
Usage: PYTHONPATH=. python tools/run_vision_sam.py IMG_0944.HEIC ...  (output: output-vision-sam/)"""
import sys, time, traceback
from pathlib import Path
from recognize_letter.loader import list_images
from recognize_letter.pipeline import process_image, unique_slugs
from recognize_letter.sam import SamRefiner

ROOT = Path(__file__).resolve().parent.parent
IMAGES = ROOT.parent / "data" / "images"
OUT = ROOT / "output-vision-sam"

t = time.time(); ref = SamRefiner(); print(f"SAM 2 loaded on {ref.device} in {time.time() - t:.1f}s", flush=True)
slugs = unique_slugs([p.stem for p in list_images(IMAGES)])
OUT.mkdir(exist_ok=True)
for f in sys.argv[1:]:
    p = IMAGES / f
    t = time.time()
    try:
        r = process_image(p, OUT, slugs[p.stem], 0.3, engine="both", refiner=ref)
    except Exception:
        traceback.print_exc(); continue
    c = r["candidates"]
    print(f"{f}: {time.time() - t:.1f}s  {len(c)} letters, {sum('+sam' in x['method'] for x in c)} cut by SAM 2, "
          f"{sum(not x['low_confidence'] for x in c)} trusted: {''.join(x['raw'] for x in c if not x['low_confidence'])[:60]}"
          f" | review: {''.join(x['raw'] for x in c if x['low_confidence'])[:40]}", flush=True)
print("DONE", flush=True)

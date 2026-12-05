"""Try the page-reading models on real field log photos, side by side.

    WILDICE_DEVICE_KEY=... python tools/try_read_page.py page-photos

Sends each JPEG in the folder to the worker's /api/read-page once per model in
worker/src/readpage.js MODELS (the owner's device key may pick the model), and
prints every field the models read, one column per model. Compare against the
paper and count wrong fields per model. Each photo uses one read per model from
the 20-a-day limit. The photos stay on this computer (page-photos/ is gitignored);
the key is read from the environment and never printed.
"""
from __future__ import annotations

import base64
import io
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def worker_url(config_js: str) -> str:
    m = re.search(r'WORKER_URL\s*=\s*"([^"]+)"', config_js)
    if not m:
        raise SystemExit("No WORKER_URL in site/config.js")
    return m.group(1)


def models(readpage_js: str) -> list[str]:
    m = re.search(r"export const MODELS = \[([^\]]*)\]", readpage_js)
    return re.findall(r'"([^"]+)"', m.group(1)) if m else []


def flatten(read: dict, prefix: str = "") -> dict[str, str]:
    """Field name -> printable value; nested names match the reader's unsure list (sites.0.clear_in)."""
    out: dict[str, str] = {}
    for key, value in read.items():
        name = f"{prefix}{key}"
        if isinstance(value, dict):
            out.update(flatten(value, f"{name}."))
        elif isinstance(value, list) and value and all(isinstance(v, dict) for v in value):
            for i, v in enumerate(value):
                out.update(flatten(v, f"{name}.{i}."))
        elif isinstance(value, list):
            out[name] = ", ".join(str(v) for v in value)
        else:
            out[name] = "" if value is None else str(value)
    return out


def side_by_side(reads: dict[str, dict | None]) -> list[tuple[str, list[str]]]:
    """Every field any model read, sorted, with each model's value ("(failed)" if its read failed)."""
    flat = {m: flatten(r) if r is not None else None for m, r in reads.items()}
    fields = sorted({k for f in flat.values() if f for k in f})
    return [(k, [("(failed)" if f is None else f.get(k, "")) for f in flat.values()]) for k in fields]


def shrink(path: Path) -> str:
    """Like the phone: at most 1600 px on the long side, JPEG, no metadata. Base64."""
    from PIL import Image, ImageOps

    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        im.thumbnail((1600, 1600))
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=82)
    return base64.b64encode(buf.getvalue()).decode()


def read_page(url: str, key: str, photo: str, model: str) -> dict | None:
    body = json.dumps({"photo": photo, "model": model}).encode()
    req = urllib.request.Request(f"{url}/api/read-page", data=body, method="POST", headers={
        "Content-Type": "application/json", "Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.load(r)["read"]
    except urllib.error.HTTPError as e:
        try:
            msg = json.load(e).get("error", "")
        except ValueError:
            msg = ""
        print(f"  {model}: HTTP {e.code} {msg}", file=sys.stderr)
    except (urllib.error.URLError, TimeoutError) as e:
        print(f"  {model}: {e}", file=sys.stderr)
    return None


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__)
        return 2
    key = os.environ.get("WILDICE_DEVICE_KEY", "")
    if not key:
        print("Set WILDICE_DEVICE_KEY to the owner's device key (it is not printed).", file=sys.stderr)
        return 2
    url = worker_url((ROOT / "site/config.js").read_text())
    names = models((ROOT / "worker/src/readpage.js").read_text())
    photos = sorted(p for p in Path(argv[1]).iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png"))
    if not photos:
        print(f"No photos in {argv[1]}", file=sys.stderr)
        return 1
    short = [n.split("/")[-1] for n in names]
    for path in photos:
        print(f"\n== {path.name}")
        photo = shrink(path)
        reads = {n: read_page(url, key, photo, n) for n in names}
        width = max([5] + [len(k) for k, _ in side_by_side(reads)])
        print(f"{'field':<{width}}  " + "  ".join(f"{s[:28]:<28}" for s in short))
        for field, values in side_by_side(reads):
            print(f"{field:<{width}}  " + "  ".join(f"{v[:28]:<28}" for v in values))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

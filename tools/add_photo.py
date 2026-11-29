"""Add a photo to a lake page as a featured photo, credited to the owner.

    python tools/add_photo.py <lake id> <capture time ISO> <photo.jpg> [<photo.jpg> ...]

Uploads each JPEG to the worker's photo store (KV) and records it in D1 with
wrangler (CLOUDFLARE_API_TOKEN must be set). The capture time becomes the photo's
date on the lake page. Photos over 1.5 MB are shrunk to 2048 px first.
"""
from __future__ import annotations

import base64
import io
import json
import os
import secrets
import subprocess
import sys
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

WORKER = Path(__file__).resolve().parent.parent / "worker"
MAX_BYTES = 1_500_000


def wrangler(*args: str) -> str:
    out = subprocess.run(["npx", "wrangler", *args], cwd=WORKER, capture_output=True, text=True, env=os.environ)
    if out.returncode:
        sys.exit(f"wrangler {' '.join(args[:3])} failed:\n{out.stderr[-800:]}")
    return out.stdout


def sql(command: str) -> list[dict]:
    return json.loads(wrangler("d1", "execute", "wild-ice", "--remote", "--json", "--command", command))[0]["results"]


def jpeg(path: Path) -> bytes:
    data = path.read_bytes()
    if len(data) <= MAX_BYTES and data[:3] == b"\xff\xd8\xff":
        return data
    im = Image.open(path).convert("RGB")
    im.thumbnail((2048, 2048))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=85)
    return buf.getvalue()


def main() -> None:
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    lake_id, when, files = sys.argv[1], sys.argv[2], [Path(p) for p in sys.argv[3:]]
    created = datetime.fromisoformat(when).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    owner = sql("SELECT id FROM friends WHERE role = 'owner' AND revoked_at IS NULL")[0]["id"]
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    for f in files:
        public_id = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")
        with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
            tmp.write(jpeg(f))
        wrangler("kv", "key", "put", f"photo:{public_id}", "--path", tmp.name, "--binding", "PHOTOS", "--remote")
        os.unlink(tmp.name)
        sql(f"INSERT INTO photos (id, public_id, lake_id, friend_id, created_at, status, decided_at) "
            f"VALUES ('{uuid.uuid4()}', '{public_id}', '{lake_id}', '{owner}', '{created}', 'featured', '{now}')")
        print(f"{f.name}: featured on {lake_id}")


if __name__ == "__main__":
    main()

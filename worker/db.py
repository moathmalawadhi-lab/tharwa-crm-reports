"""Tiny Supabase (PostgREST) client using the service-role key. Runs only inside GitHub Actions."""
import os
from datetime import datetime, timezone

try:  # on the office computer, trust the certificates Windows trusts (company network inspection)
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

import httpx


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()

URL = (os.environ.get("SUPABASE_URL") or "http://missing").rstrip("/")
KEY = os.environ.get("SUPABASE_SERVICE_KEY") or ""
# New-style secret keys (sb_secret_…) go in `apikey` only; legacy service_role JWTs also as Bearer.
_H = {"apikey": KEY, "Content-Type": "application/json"}
if not KEY.startswith("sb_"):
    _H["Authorization"] = f"Bearer {KEY}"
_c = httpx.Client(base_url=f"{URL}/rest/v1", headers=_H, timeout=60)


def key_kind() -> str:
    """Which kind of key is configured (never the key itself)."""
    if not KEY:
        return "missing"
    for p in ("sb_secret_", "sb_publishable_"):
        if KEY.startswith(p):
            return p.rstrip("_")
    return "jwt" if KEY.startswith("eyJ") else "unknown"


def has_admin_access() -> bool:
    """The service key bypasses row security; the public key sees no profiles at all."""
    r = _c.get("/profiles", params={"select": "id", "limit": "1"})
    return r.status_code == 200 and bool(r.json())


def select(table: str, params: dict) -> list[dict]:
    r = _c.get(f"/{table}", params=params)
    r.raise_for_status()
    return r.json()


def insert(table: str, row: dict) -> dict:
    r = _c.post(f"/{table}", json=row, headers={"Prefer": "return=representation"})
    r.raise_for_status()
    return r.json()[0]


def update(table: str, match: dict, values: dict) -> list[dict]:
    params = {k: f"eq.{v}" for k, v in match.items()}
    r = _c.patch(f"/{table}", params=params, json=values, headers={"Prefer": "return=representation"})
    r.raise_for_status()
    return r.json()


def upsert(table: str, row: dict) -> None:
    r = _c.post(f"/{table}", json=row, headers={"Prefer": "resolution=merge-duplicates,return=minimal"})
    r.raise_for_status()


def claim(report_id: str) -> dict | None:
    """Move a pending report to running. Returns the row, or None if someone else took it."""
    rows = update("reports", {"id": report_id, "status": "pending"},
                  {"status": "running", "started_at": now_iso(), "error": None})
    return rows[0] if rows else None

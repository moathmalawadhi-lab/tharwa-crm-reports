"""Tharwa CRM Reports worker (runs in GitHub Actions).

  python main.py run <report_id>   run one requested report
  python main.py tick              create due scheduled reports, then run every pending one
  python main.py check             print work=true/false (is anything pending or due?)
"""
import logging
import os
import sys
import traceback
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import db
from sections import KINDS

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("worker")
KW = ZoneInfo("Asia/Kuwait")


def fmt(d: date) -> str:
    return f"{d.day}/{d.month}/{d.year}"


def scheduled_period(kind: str, today: date) -> tuple[date, date]:
    if kind == "deaths":                       # the 7 days before the run day (Sun→Sat when run on Sunday)
        return today - timedelta(days=7), today - timedelta(days=1)
    return today, today                        # snapshot lists


def run_report(report_id: str) -> None:
    row = db.claim(report_id)
    if not row:
        log.info("report %s is not pending (already taken)", report_id)
        return
    sec = (db.select("sections", {"key": f"eq.{row['section_key']}", "select": "*"}) or [None])[0]
    if not sec or sec["kind"] not in KINDS:
        db.update("reports", {"id": report_id}, {"status": "failed", "finished_at": db.now_iso(),
                                                 "error": "نوع القسم غير مدعوم في محرك البحث"})
        return
    log.info("running %s: %s (%s → %s)", sec["kind"], row["title"], row["period_start"], row["period_end"])
    try:
        data, count = KINDS[sec["kind"]](row["period_start"], row["period_end"], row, sec)
        db.update("reports", {"id": report_id}, {"status": "done", "data": data, "item_count": count,
                                                 "finished_at": db.now_iso(), "error": None})
        log.info("done: %d items", count)
    except Exception as e:
        traceback.print_exc()
        db.update("reports", {"id": report_id}, {"status": "failed", "finished_at": db.now_iso(),
                                                 "error": str(e)[:500] or "خطأ غير معروف"})


def due_sections() -> list[dict]:
    """Sections whose weekly report is due now and not yet created today."""
    now = datetime.now(KW)
    today = now.date()
    dow = (today.weekday() + 1) % 7            # Python Mon=0 → Sunday=0 like the site
    due = []
    for sec in db.select("sections", {"select": "*", "enabled": "eq.true", "schedule_enabled": "eq.true"}):
        if sec["kind"] not in KINDS or sec["schedule_dow"] != dow or now.hour < sec["schedule_hour"]:
            continue
        exists = db.select("reports", {"select": "id", "section_key": f"eq.{sec['key']}", "kind": "eq.scheduled",
                                       "created_at": f"gte.{datetime.combine(today, datetime.min.time(), KW).isoformat()}",
                                       "limit": "1"})
        if not exists:
            due.append(sec)
    return due


def check() -> bool:
    """Cheap test run every few minutes: is there anything to do?"""
    if not db.KEY:
        log.warning("SUPABASE_SERVICE_KEY secret is not set yet; nothing to do")
        return False
    pending = db.select("reports", {"select": "id", "status": "eq.pending", "limit": "1"})
    return bool(pending or due_sections())


def tick() -> None:
    today = datetime.now(KW).date()
    for sec in due_sections():
        title = f"{sec['name']} {fmt(today)}"
        start, end = scheduled_period(sec["kind"], today)
        db.insert("reports", {"section_key": sec["key"], "title": title, "period_start": start.isoformat(),
                              "period_end": end.isoformat(), "kind": "scheduled"})
        log.info("scheduled report created: %s", title)

    pending = db.select("reports", {"select": "id", "status": "eq.pending", "order": "created_at.asc", "limit": "20"})
    for r in pending:
        run_report(r["id"])

    # Reports stuck in "running" for over 3 hours (runner crashed) are marked failed.
    stale = (datetime.now(KW) - timedelta(hours=3)).isoformat()
    for r in db.select("reports", {"select": "id", "status": "eq.running", "started_at": f"lt.{stale}"}):
        db.update("reports", {"id": r["id"]}, {"status": "failed", "finished_at": db.now_iso(),
                                               "error": "توقف التشغيل قبل اكتماله — أعد التشغيل"})


def last_market_close(now: datetime) -> datetime:
    """Most recent trading-day close (Sun–Thu, 13:00 Kuwait) at or before now."""
    d = now
    while True:
        close = datetime.combine(d.date(), datetime.min.time(), KW).replace(hour=13)
        if d.weekday() in (6, 0, 1, 2, 3) and close <= now:   # Sun..Thu
            return close
        d -= timedelta(days=1)


def fetch_insiders(force: bool = False) -> None:
    """Runs on the computer in Kuwait: refresh the saved insiders list once after each market close."""
    from sections import insiders
    snap = (db.select("snapshots", {"key": "eq.insiders", "select": "fetched_at"}) or [None])[0]
    now = datetime.now(KW)
    if snap and not force and datetime.fromisoformat(snap["fetched_at"]) >= last_market_close(now):
        log.info("insiders list is already fresh (%s)", snap["fetched_at"])
        return
    data, count = insiders.fetch()
    db.upsert("snapshots", {"key": "insiders", "data": data, "item_count": count, "fetched_at": db.now_iso()})
    log.info("insiders list saved: %d people", count)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "tick"
    if db.KEY and not db.has_admin_access():
        log.error("SUPABASE_SERVICE_KEY (%s) has no admin access: paste the Secret key (sb_secret_...), "
                  "not the publishable/anon key", db.key_kind())
        sys.exit(1)
    if cmd == "check":
        work = check()
        print(f"work={'true' if work else 'false'}")
        out = os.environ.get("GITHUB_OUTPUT")
        if out:
            with open(out, "a") as f:
                f.write(f"work={'true' if work else 'false'}\n")
    elif cmd == "fetch-insiders":
        fetch_insiders(force="--force" in sys.argv)
    elif cmd == "run" and len(sys.argv) > 2 and sys.argv[2]:
        run_report(sys.argv[2])
    else:
        tick()

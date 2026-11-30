"""Deaths in Kuwait for a date range, read fresh from the daily newspapers' obituary pages.

Each source returns, per day, the page text; fixed rules (obits.py) read the notices out of it; then
rows from all papers are merged so each person appears once with every paper that published them.
"""
import logging
import re
from dataclasses import dataclass
from datetime import date, timedelta

import obits
from browser import goto, open_browser, text_of

log = logging.getLogger("deaths")

AR_MONTHS = {"يناير": 1, "فبراير": 2, "مارس": 3, "أبريل": 4, "ابريل": 4, "إبريل": 4, "مايو": 5, "يونيو": 6,
             "يوليو": 7, "أغسطس": 8, "اغسطس": 8, "سبتمبر": 9, "أكتوبر": 10, "اكتوبر": 10, "نوفمبر": 11, "ديسمبر": 12}
MAX_TEXT = 60_000


@dataclass
class DayPage:
    source: str
    day: str              # ISO date
    url: str
    text: str


def _days(start: str, end: str) -> list[str]:
    a, b = date.fromisoformat(start), date.fromisoformat(end)
    return [(a + timedelta(n)).isoformat() for n in range((b - a).days + 1)]


def _date_in(text: str) -> str | None:
    """Find a date in an obituary headline: 29-11-2026 · 2026-11-29 · 29 نوفمبر 2026 · 29/11/2026."""
    t = text.replace("‏", " ")
    m = re.search(r"(\d{4})-(\d{1,2})-(\d{1,2})", t)
    if m:
        y, mo, d = map(int, m.groups())
    else:
        m = re.search(r"(\d{1,2})[-/](\d{1,2})[-/](\d{4})", t)
        if m:
            d, mo, y = map(int, m.groups())
        else:
            m = re.search(r"(\d{1,2})\s+(" + "|".join(AR_MONTHS) + r")\s+(\d{4})", t)
            if not m:
                return None
            d, mo, y = int(m.group(1)), AR_MONTHS[m.group(2)], int(m.group(3))
    try:
        return date(y, mo, d).isoformat()
    except ValueError:
        return None


def _trim(text: str, anchor: str | None = None) -> str:
    if anchor and anchor in text:
        text = text[text.index(anchor):]
    return text[:MAX_TEXT]


# ───────────────────────── Sources ─────────────────────────

def src_anba(page, days: list[str]) -> list[DayPage]:
    """Al-Anba: /alwafiyat/ shows the latest days as tabs; older days via its date picker."""
    name, url = "الأنباء", "https://www.alanba.com.kw/alwafiyat/"
    out: list[DayPage] = []
    if not goto(page, url):
        return out
    done: set[str] = set()

    def take_tabs():
        # each tab label is a date (d/m/yyyy); its href points at that day's block on the page
        for label, href in page.eval_on_selector_all("#alwafiyat_tabs a", "as => as.map(a => [a.innerText.trim(), a.getAttribute('href')])"):
            d = _date_in(label)
            if d in days and d not in done and href and href.startswith("#"):
                txt = page.eval_on_selector(href, "el => { el.style.display = 'block'; return el.innerText; }") if page.query_selector(href) else ""
                if txt and txt.strip():
                    out.append(DayPage(name, d, url, _trim(txt)))
                    done.add(d)

    take_tabs()
    # Older days: the page's date picker writes m/d/yyyy into #hfDate and posts the form;
    # the result shows that day and the few days before it.
    for d in sorted(set(days) - done, reverse=True):
        if d in done:
            continue
        y, m, dd = d.split("-")
        try:
            goto(page, url)
            page.evaluate("v => { document.getElementById('hfDate').value = v; }", f"{int(m)}/{int(dd)}/{y}")
            with page.expect_navigation(timeout=40_000):
                page.evaluate("() => document.getElementById('btnGetData').click()")
            take_tabs()
        except Exception as e:
            log.warning("anba %s: %s", d, e)
    return out


def src_qabas(page, days: list[str]) -> list[DayPage]:
    """Al-Qabas: one page per day, rendered with JavaScript."""
    name = "القبس"
    out = []
    for d in days:
        url = f"https://www.alqabas.com/obituaries/{d}/"
        if not goto(page, url, wait="networkidle", settle_ms=1500):
            continue
        txt = text_of(page, "main") or text_of(page, "body")
        if "لم يتم العثور على بيانات" not in txt and re.search(r"عام[اًا]?|\(\d{1,3}", txt):
            out.append(DayPage(name, d, url, _trim(txt, "وفيات")))
    return out


WEEKDAYS = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"]   # Python weekday order
MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]


def _rai_title(d: str) -> str:
    x = date.fromisoformat(d)
    return f"وفيات {WEEKDAYS[x.weekday()]} {x.day} {MONTHS[x.month - 1]} {x.year}"


def _links(page) -> list[tuple[str, str]]:
    return page.eval_on_selector_all("a", "as => as.map(a => [(a.getAttribute('title') || a.innerText || '').trim().replace(/\\s+/g, ' '), a.href])")


def _listing_source(name: str, list_url: str, page_url: str | None, link_pat: str, search=None):
    """Papers that publish one article per day titled "وفيات <date>" under a listing page.
    page_url pages back through older articles; `search(day) -> url` finds a day the listing no longer shows."""
    rx = re.compile(link_pat)

    def run(page, days: list[str]) -> list[DayPage]:
        want = set(days)
        found: dict[str, str] = {}
        oldest = min(days)
        for n in range(1, 60 if page_url else 2):
            url = list_url if n == 1 else page_url.format(n=n)
            if not goto(page, url):
                break
            dates_here = []
            for title, href in _links(page):
                if not rx.search(title):
                    continue
                d = _date_in(title)
                if not d:
                    continue
                dates_here.append(d)
                if d in want and d not in found:
                    found[d] = href
            if want <= set(found) or (dates_here and min(dates_here) < oldest) or not dates_here:
                break
        if search:
            for d in sorted(want - set(found)):
                if not goto(page, search(d)):
                    continue
                for title, href in _links(page):
                    if rx.search(title) and _date_in(title) == d and "/article/" in href:
                        found[d] = href
                        break
        out = []
        for d, href in sorted(found.items()):
            if not goto(page, href, settle_ms=800):
                continue
            # the whole page text; the rules only pick lines that look like a notice
            txt = text_of(page, "body")
            out.append(DayPage(name, d, href, _trim(txt, "وفيات")))
        return out
    return run


src_jarida = _listing_source("الجريدة", "https://www.aljarida.com/وفيات", "https://www.aljarida.com/وفيات?page={n}", r"^وفيات")
src_rai = _listing_source("الراي", "https://www.alraimedia.com/وفيات", None, r"^وفيات",
                          search=lambda d: "https://www.alraimedia.com/search?query=" + _rai_title(d))
src_seyassah = _listing_source("السياسة", "https://alseyassah.com/الوفيات/", "https://alseyassah.com/الوفيات/?page={n}", r"^وفيات")

SOURCES = [
    ("الأنباء", src_anba),
    ("القبس", src_qabas),
    ("الراي", src_rai),
    ("الجريدة", src_jarida),
    ("السياسة", src_seyassah),
]


# ───────────────────────── Run ─────────────────────────

def run(start: str, end: str, report: dict, section: dict) -> tuple[dict, int]:
    days = _days(start, end)
    pages: list[DayPage] = []
    coverage = []
    with open_browser() as page:
        for name, fn in SOURCES:
            try:
                got = fn(page, days)
            except Exception as e:
                log.exception("source %s failed", name)
                got = []
            got_days = sorted({p.day for p in got})
            coverage.append({"source": name, "ok_days": got_days, "missing_days": [d for d in days if d not in got_days]})
            pages.extend(got)
            log.info("%s: %d/%d days", name, len(got_days), len(days))

    if not pages:
        raise RuntimeError("ما قدرنا نقرأ أي صفحة وفيات من الصحف لهذه الفترة")

    # read the notices out of every page, then merge the same person across papers
    rows, empty = [], []
    for p in pages:
        entries = obits.parse(p.text)
        if not entries:
            empty.append(f"{p.source} {p.day}")
        for e in entries:
            rows.append({**e, "date": p.day, "source": {"name": p.source, "url": p.url}})
    items = obits.merge(rows)
    items.sort(key=lambda it: (it["date"], it["name"]))

    notes = ["التاريخ هو تاريخ نشر خبر الوفاة في الصحيفة."]
    if empty:
        notes.append("صفحات وفيات وُجدت لكن بدون أسماء مقروءة (قد تكون منشورة كصورة): " + "، ".join(empty))
    return {"items": items, "coverage": coverage, "notes": notes}, len(items)

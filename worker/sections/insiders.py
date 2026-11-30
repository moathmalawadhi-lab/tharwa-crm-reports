"""Full list of insiders for every listed company on Boursa Kuwait.

Source: each company's profile page → "قائمة الأشخاص المطلعين" tab, which the site loads from
/data-api/client-services?RT=3583&L=A&SYMC=<stock code>. We open the site in a real browser and
read the same data the page reads, one company at a time.
"""
import logging
import re
import time

from browser import goto, open_browser
from normalize import norm_ar

log = logging.getLogger("insiders")
BASE = "https://www.boursakuwait.com.kw"
LIST_PAGES = [
    ("السوق الأول", f"{BASE}/ar/securities/premier-market/list-of-participants/"),
    ("السوق الرئيسي", f"{BASE}/ar/securities/main-market/list-of-participants/"),
    ("", f"{BASE}/ar/participants/participants/listed-companies/"),   # all listed; catches any missed above
]

_FETCH = """async (code) => {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch('/data-api/client-services?RT=3583&L=A&SYMC=' + code, {headers: {'Accept': 'application/json'}});
      if (r.ok) return await r.json();
    } catch (e) {}
    await new Promise(res => setTimeout(res, 1500 * (i + 1)));
  }
  return null;
}"""


def _companies(page) -> list[dict]:
    seen: dict[str, dict] = {}
    for market, url in LIST_PAGES:
        if not goto(page, url):
            log.warning("could not open %s", url)
            continue
        try:
            page.wait_for_selector("table tbody tr td a[href*='profile']", timeout=45_000)
        except Exception:
            log.warning("no company table on %s", url)
            continue
        rows = page.eval_on_selector_all(
            "table tbody tr",
            "rs => rs.map(r => { const a = r.querySelector('a[href*=\"profile\"]');"
            " return a ? {code: (a.getAttribute('href').split('#')[1] || '').trim(), name: a.innerText.trim(),"
            " text: r.innerText} : null }).filter(Boolean)")
        for r in rows:
            if re.fullmatch(r"\d+", r["code"]) and r["code"] not in seen:
                m = market or ("السوق الأول" if re.search(r"السوق ال[أا]ول", r["text"]) else
                               "السوق الرئيسي" if "الرئيسي" in r["text"] else "")
                seen[r["code"]] = {"code": r["code"], "company": r["name"], "market": m}
        log.info("%s: %d companies (total %d)", market or "كل الشركات المدرجة", len(rows), len(seen))
    return list(seen.values())


def _short_list(header: str) -> str:
    if "الشركة الأم" in header:
        return "لدى الشركة الأم والتابعة"
    if "المؤسسات" in header:
        return "مؤسسات وجهات أخرى"
    return "مجلس الإدارة والجهاز الإداري"


def _add(people: dict, co: dict, data: list) -> None:
    for block in data:
        list_name = _short_list(block.get("HeaderAr") or "")
        for row in block.get("CompaniesInsiders") or []:
            name = (row.get("InvestorNameAr") or row.get("InstitutionNameAr") or "").strip()
            name_en = (row.get("InvestorNameEng") or row.get("InstitutionNameEng") or "").strip()
            if not name and not name_en:
                continue
            position = (row.get("TitleAr") or row.get("RelationshipAr") or "").strip()
            # Outside firms (auditors, advisers) list each person as "Name - role" under the firm's name.
            inst = (row.get("InstitutionNameAr") or "").strip()
            if inst and not (row.get("InvestorNameAr") or "").strip() and re.search(r"\s[-–]\s", position):
                person, role = re.split(r"\s+[-–]\s+", position, maxsplit=1)
                if len(person.split()) >= 2:
                    name, name_en = person.strip(), ""
                    position = f"{role.strip(' ()')} — {inst}".strip(" —")
            key = norm_ar(name) or name_en.lower()
            p = people.setdefault(key, {"name": name or name_en, "name_en": name_en, "companies": []})
            if name_en and not p["name_en"]:
                p["name_en"] = name_en
            if not any(c["code"] == co["code"] and c["position"] == position for c in p["companies"]):
                p["companies"].append({"code": co["code"], "company": co["company"], "market": co["market"],
                                       "position": position, "list": list_name})


def _read_all(page, companies: list[dict], people: dict, pause: float) -> list[dict]:
    failed = []
    for i, co in enumerate(companies, 1):
        data = page.evaluate(_FETCH, co["code"])
        if isinstance(data, list):
            _add(people, co, data)
        else:
            failed.append(co)
        if i % 25 == 0:
            log.info("read %d/%d companies", i, len(companies))
        time.sleep(pause)  # be gentle with the site
    return failed


def run(start: str, end: str, report: dict, section: dict) -> tuple[dict, int]:
    """Boursa Kuwait refuses servers outside Kuwait, so a computer in Kuwait reads the site
    (fetch() below, via `main.py fetch-insiders`) and saves the list; the report uses that copy."""
    import db
    snap = (db.select("snapshots", {"key": "eq.insiders", "select": "*"}) or [None])[0]
    if not snap:
        raise RuntimeError("لم تُسحب قائمة المطلعين من بورصة الكويت بعد — يلزم تشغيل جهاز السحب داخل الكويت")
    data = dict(snap["data"])
    data["as_of"] = snap["fetched_at"]
    return data, snap["item_count"]


def fetch() -> tuple[dict, int]:
    people: dict[str, dict] = {}
    # One browser for the whole run (opening a second one in the same process can hang on Windows).
    with open_browser() as page:
        companies = _companies(page)
        if not companies:
            raise RuntimeError("تعذّر قراءة قائمة الشركات من موقع بورصة الكويت")
        goto(page, f"{BASE}/ar/stock/profile")  # requests go out from the site's own page
        failed = _read_all(page, companies, people, 0.4)
        if failed and len(failed) < len(companies):
            log.info("retrying %d companies", len(failed))
            goto(page, f"{BASE}/ar/stock/profile")
            failed = _read_all(page, failed, people, 1.0)
    if len(failed) == len(companies):
        raise RuntimeError("تعذّر قراءة بيانات المطلعين من موقع بورصة الكويت")

    out = sorted(people.values(), key=lambda p: (-len(p["companies"]), p["name"]))
    for p in out:
        p["companies"].sort(key=lambda c: int(c["code"]))
    return {"people": out, "companies_total": len(companies), "companies_failed": failed}, len(out)

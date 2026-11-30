"""Read obituary notices from newspaper page text with fixed rules (no AI).

Kuwaiti papers print each notice as the name, an optional relation (زوجة / أرملة …), the age
("98 عاما"), then funeral details. Examples the rules cover:
  الأنباء   محمود عبدالله علي شير: 98 عاما
            شعاع حمد عيد العنزي ـ زوجة محمد سعد الشعلان: 67 عاما
  الجريدة   محمود عبدالله علي شير 98 عاماً، شيع، الرجال: …
  الراي     منيره عبدالله اليحيوي، أرملة/ مبارك عبدالله الكويران، 92 عاماً، (شيعت)، …
  القبس     ناهدة عبداللطيف جاسم، زوجة جابر علي الجوير، (75 عاما)، …
  السياسة   عزيزة عيسى الصالح ⏎ ارملة/ علي عبدالرزاق الصالح ⏎ 90 عاما – شيعت
"""
import difflib
import re
from datetime import date

from normalize import norm_ar

AGE = re.compile(r"\(?\s*([0-9٠-٩]{1,3})\s*(?:عاماً|عاما|عامًا|عام|سنة|سنوات|سنه)\s*\)?")
RELATION = re.compile(r"^(?:زوجة|زوجه|أرملة|ارملة|ارمله|أرمله|ابنة|إبنة|كريمة|والدة|طليقة|زوج|أرمل|ارمل)\b\s*/?\s*")
NOT_NAME = re.compile(r"^(?:الرجال|النساء|رجال|نساء|للرجال|للنساء|ت\b|ت-|ت:|هاتف|العزاء|عزاء|وفيات|نشر|الدفن|شيع|شيعت|المصدر|حسينية|ديوان|ق\s?\d)")
ARABIC_WORD = re.compile(r"^[ء-ي٠-٩ٱ-ۓـ]+$")
_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")


REL_WORDS = "زوجة|زوجه|أرملة|ارملة|ارمله|أرمله|ابنة|إبنة|كريمة|والدة|طليقة"
MID_RELATION = re.compile(r"[\s(،,ـ\-–]+(?:" + REL_WORDS + r")(?=[\s:/])\s*[:/]?\s*")


def _clean(s: str) -> str:
    s = re.sub(r"[\u200e\u200f\u202a-\u202e]", "", s)
    s = re.sub(r"^[\s•·*▪●◦■□►\-–]+", "", s)          # list bullets
    return re.sub(r"\s+", " ", s).strip(" \t،,:;.-–—()/•")


def _is_name(s: str) -> bool:
    s = _clean(s)
    if not s or NOT_NAME.match(s) or RELATION.match(s) or re.search(r"\d", s):
        return False
    words = s.split()
    if not 2 <= len(words) <= 10:
        return False
    return sum(bool(ARABIC_WORD.match(w)) for w in words) >= len(words) - 1


def _split_head(head: str) -> tuple[str, str]:
    """'Name ـ زوجة X' / 'Name، أرملة/ X' / 'Name (زوجة X' / 'Name أرملة: X' → (name, relation)."""
    head = _clean(head)
    m = MID_RELATION.search(head)
    if m and len(head[:m.start()].split()) >= 2:
        word = re.match(REL_WORDS, head[m.start():].lstrip(" (،,ـ-–")).group(0)
        rest = _clean(head[m.end():])
        return _clean(head[:m.start()]), (word + " " + rest).strip()
    parts = [_clean(p) for p in re.split(r"\s+ـ+\s+|\s*ـ\s+|،|,|\s+-\s+|\s+–\s+", head) if _clean(p)]
    if not parts:
        return "", ""
    name, relation = parts[0], ""
    for p in parts[1:]:
        if RELATION.match(p):
            relation = RELATION.sub(lambda m: m.group(0).strip(" /") + " ", p).strip()
            break
    return name, relation


def _gender(relation: str, tail: str) -> str:
    if re.match(r"(زوجة|زوجه|أرملة|ارملة|ارمله|أرمله|ابنة|إبنة|كريمة|والدة|طليقة)", relation):
        return "أنثى"
    if re.search(r"شيعت|ستشيع|تشيع", tail):
        return "أنثى"
    if re.match(r"(زوج|أرمل|ارمل)\b", relation) or re.search(r"\bشيع\b|سيشيع|يشيع", tail):
        return "ذكر"
    return "غير معروف"


def parse(text: str) -> list[dict]:
    lines = [_clean(l) for l in text.replace("\r", "\n").split("\n")]
    lines = [l for l in lines if l]
    out: list[dict] = []
    seen: set[str] = set()
    for i, line in enumerate(lines):
        m = AGE.search(line)
        if not m:
            continue
        age = int(m.group(1).translate(_DIGITS))
        if not 0 < age < 125:
            continue
        head = line[:m.start()]
        tail = line[m.end():] + " " + (lines[i + 1] if i + 1 < len(lines) else "")
        name, relation = _split_head(head)
        if not _is_name(name):
            # age on its own line: the name (and maybe a relation line) come just before it
            name, relation = "", ""
            j = i - 1
            if j >= 0 and RELATION.match(lines[j]):
                relation = RELATION.sub(lambda mm: mm.group(0).strip(" /") + " ", lines[j]).strip()
                j -= 1
            if j >= 0:
                cand, rel2 = _split_head(lines[j])
                if _is_name(cand):
                    name, relation = cand, relation or rel2
        if not _is_name(name):
            continue
        key = norm_ar(name)
        if key in seen:
            continue
        seen.add(key)
        out.append({"name": _clean(name), "age": age, "relation": relation,
                    "gender": _gender(relation, tail)})
    return out


# ───────────────────────── merging across papers ─────────────────────────

def _close(a: dict, b: dict) -> bool:
    if a["age"] and b["age"] and abs(a["age"] - b["age"]) > 1:
        return False
    if abs((date.fromisoformat(a["date"]) - date.fromisoformat(b["date"])).days) > 3:
        return False
    na, nb = norm_ar(a["name"]), norm_ar(b["name"])
    ta, tb = na.split(), nb.split()
    # same person printed with/without the grandfather's name
    short, long_ = (ta, tb) if len(ta) <= len(tb) else (tb, ta)
    if len(short) >= 3 and short[0] == long_[0] and short[-1] == long_[-1] and all(w in long_ for w in short):
        return True
    return difflib.SequenceMatcher(None, na.replace(" ", ""), nb.replace(" ", "")).ratio() >= 0.9


def merge(rows: list[dict]) -> list[dict]:
    """rows: [{name, age, relation, gender, date, source:{name,url}}] → one item per person."""
    items: list[dict] = []
    for r in sorted(rows, key=lambda r: (r["date"], -len(r["name"]))):
        hit = next((it for it in items if _close(it, r)), None)
        if not hit:
            items.append({"name": r["name"], "age": r["age"], "relation": r["relation"], "gender": r["gender"],
                          "date": r["date"], "sources": [r["source"]]})
            continue
        if r["source"]["name"] not in {s["name"] for s in hit["sources"]}:
            hit["sources"].append(r["source"])
        if len(r["name"]) > len(hit["name"]):
            hit["name"] = r["name"]
        hit["age"] = hit["age"] or r["age"]
        hit["relation"] = hit["relation"] or r["relation"]
        if hit["gender"] == "غير معروف":
            hit["gender"] = r["gender"]
    return items

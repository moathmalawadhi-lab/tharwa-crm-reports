import re
import unicodedata

_DIACRITICS = re.compile(r"[ً-ٰٟـ]")


def norm_ar(s: str) -> str:
    """Loose key for matching Arabic names across sources."""
    s = unicodedata.normalize("NFKC", s or "")
    s = _DIACRITICS.sub("", s)
    s = re.sub("[أإآٱ]", "ا", s).replace("ة", "ه").replace("ى", "ي").replace("ؤ", "و").replace("ئ", "ي")
    s = re.sub(r"[^\w\s]", " ", s)
    s = re.sub(r"\b(الشيخه|الشيخ|المرحوم|المرحومه|السيد|السيده|الحاج|الحاجه)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip().lower()

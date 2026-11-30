"""Shared headless Chromium used to read the public sites (some only render with JavaScript)."""
import contextlib
import logging
import os
import time

from playwright.sync_api import sync_playwright, Page, TimeoutError as PWTimeout

log = logging.getLogger("browser")
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36")


@contextlib.contextmanager
def open_browser():
    with sync_playwright() as p:
        # BROWSER_CHANNEL=msedge lets you test locally with an installed Edge/Chrome
        b = p.chromium.launch(headless=True, channel=os.environ.get("BROWSER_CHANNEL") or None)
        ctx = b.new_context(user_agent=UA, locale="ar-KW", timezone_id="Asia/Kuwait",
                            viewport={"width": 1366, "height": 900})
        ctx.set_default_timeout(45_000)
        page = ctx.new_page()
        try:
            yield page
        finally:
            ctx.close()
            b.close()


def goto(page: Page, url: str, wait: str = "domcontentloaded", tries: int = 3, settle_ms: int = 0) -> bool:
    for i in range(tries):
        try:
            r = page.goto(url, wait_until=wait)
            if settle_ms:
                page.wait_for_timeout(settle_ms)
            if r is None or r.status < 400:
                return True
            log.warning("GET %s -> %s", url, r.status)
            if r.status == 404:
                return False
        except PWTimeout:
            log.warning("timeout %s (try %d)", url, i + 1)
        except Exception as e:  # network errors
            log.warning("error %s: %s (try %d)", url, e, i + 1)
        time.sleep(3 * (i + 1))
    return False


def text_of(page: Page, selector: str) -> str:
    try:
        return page.locator(selector).first.inner_text(timeout=8_000)
    except Exception:
        return ""

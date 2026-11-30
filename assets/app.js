/* Tharwa CRM Reports — single-page app (no build step). */
(() => {
"use strict";

const CFG = window.THARWA_CONFIG || {};
const app = document.getElementById("app");
const configured = CFG.supabaseUrl && !CFG.supabaseUrl.includes("YOUR-PROJECT");
const sb = configured ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;

const S = { session: null, profile: null, sections: [], channel: null, recovery: false };
const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const KINDS = { deaths: "وفيات (الصحف الكويتية)", insiders: "الأشخاص المطلعين (بورصة الكويت)" };

/* ───────── tiny DOM helper: strings always go in as text, never markup ───────── */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;            // only ever used with static icon strings
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const I = {
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  xls: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 21h14"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 9V3h10v6M7 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7z"/></svg>',
  out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l-5-5 5-5M5 12h12"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 15 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>',
};
const icon = (name, cls) => h("span", { class: cls || "", html: I[name], "aria-hidden": "true", style: "display:inline-flex" });

/* Brand pattern (the ث/T icon) as a repeating strip */
const PATTERN = (() => {
  const t = (x, r) => `<g transform="translate(${x} 10) rotate(${r} 40 40)" fill="#96ACB7"><rect x="0" y="0" width="16" height="12"/><rect x="20" y="0" width="16" height="12"/><rect x="40" y="0" width="40" height="12"/><path d="M42 18h12v12a40 40 0 0 1-40 40H6V58h8a28 28 0 0 0 28-28z"/></g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100" viewBox="0 0 400 100">${t(0, 0)}${t(100, 180)}${t(200, 90)}${t(300, 270)}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();

/* ───────── dates (Kuwait time) ───────── */
const kwToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuwait" }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fmt = iso => { if (!iso) return ""; const [y, m, d] = iso.slice(0, 10).split("-"); return `${+d}/${+m}/${y}`; };
const fmtTime = ts => ts ? new Intl.DateTimeFormat("ar-KW-u-nu-latn", { timeZone: "Asia/Kuwait", dateStyle: "medium", timeStyle: "short" }).format(new Date(ts)) : "";
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);

function scheduledPeriod(section, today = kwToday()) {
  if (section.kind === "deaths") return { start: addDays(today, -7), end: addDays(today, -1) };
  return { start: today, end: today };
}

/* ───────── ui bits ───────── */
let toastT;
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 3200);
}
function confirmDlg({ title, body, ok = "تأكيد", danger = false, input = null }) {
  const dlg = document.getElementById("dlg"), form = document.getElementById("dlgForm");
  form.replaceChildren(
    h("div", { class: "dlg-body" }, h("h2", {}, title), body ? h("p", { class: "muted" }, body) : null, input),
    h("div", { class: "dlg-actions" },
      h("button", { class: "btn " + (danger ? "danger" : ""), value: "ok" }, ok),
      h("button", { class: "btn ghost", value: "cancel", formnovalidate: true }, "إلغاء")));
  dlg.returnValue = "";
  dlg.showModal();
  return new Promise(res => dlg.addEventListener("close", () => res(dlg.returnValue === "ok"), { once: true }));
}
const statusBadge = st => ({
  pending: h("span", { class: "badge warn run" }, h("i", { class: "dot" }), "بالانتظار"),
  running: h("span", { class: "badge warn run" }, h("i", { class: "dot" }), "جاري البحث"),
  done: null,
  failed: h("span", { class: "badge bad" }, "تعذّر"),
})[st];
const spinner = () => h("div", { class: "center" }, h("div", { class: "spinner", role: "progressbar", "aria-label": "جاري التحميل" }));
function errText(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/Invalid login/i.test(m)) return "البريد أو كلمة السر غير صحيحة";
  if (/already registered|already exists/i.test(m)) return "هذا البريد مسجّل مسبقاً";
  if (/Password should be/i.test(m)) return "كلمة السر قصيرة (٨ أحرف على الأقل)";
  if (/Email not confirmed/i.test(m)) return "البريد لم يُؤكَّد بعد — افتح رسالة التأكيد في بريدك";
  if (/rate limit/i.test(m)) return "محاولات كثيرة، حاول بعد قليل";
  return m;
}
function busy(btn, on) { btn.disabled = on; if (on) { btn.dataset.t = btn.textContent; btn.replaceChildren(h("span", { class: "spinner", style: "width:18px;height:18px;border-width:2px;border-top-color:currentColor" })); } else if (btn.dataset.t) btn.textContent = btn.dataset.t; }

/* ───────── shell ───────── */
function topbar(active) {
  const p = S.profile;
  const first = S.sections.find(s => s.enabled);
  const initials = (p.full_name || p.email).trim().slice(0, 1);
  return h("header", { class: "topbar no-print" },
    h("div", { class: "topbar-in" },
      h("a", { class: "brand", href: first ? `#/s/${first.key}` : "#/" },
        h("img", { src: "assets/img/logo.png", alt: "ثروة" }),
        h("span", { class: "brand-sub" }, h("b", {}, "CRM Reports"), "تقارير")),
      h("nav", { class: "nav", "aria-label": "القائمة" },
        h("a", { href: first ? `#/s/${first.key}` : "#/", "aria-current": active === "reports" ? "page" : null }, "التقارير"),
        p.role === "admin" ? h("a", { href: "#/admin/users", "aria-current": active === "admin" ? "page" : null }, "الإدارة") : null,
        h("span", { class: "avatar", title: p.full_name || p.email }, initials),
        h("button", { class: "icon-btn", title: "تسجيل الخروج", "aria-label": "تسجيل الخروج", onclick: logout, html: I.out }))));
}
function shell(active, ...content) {
  app.replaceChildren(topbar(active), h("main", { class: "wrap fade-in" }, ...content));
}
async function logout() { await sb.auth.signOut(); location.hash = "#/login"; }

/* ───────── auth screens ───────── */
function authFrame(title, eyebrow, ...content) {
  app.replaceChildren(h("div", { class: "auth" },
    h("div", { class: "pattern top", style: `background-image:${PATTERN}` }),
    h("div", { class: "pattern bottom", style: `background-image:${PATTERN}` }),
    h("div", { class: "auth-card fade-in" },
      h("div", { class: "card" },
        h("div", { class: "auth-logo" }, h("img", { src: "assets/img/logo.png", alt: "ثروة Tharwa" })),
        h("div", { class: "auth-title" }, h("div", { class: "eyebrow" }, eyebrow || "CRM Reports"), h("h1", { style: "font-size:1.4rem;margin-top:4px" }, title)),
        ...content))));
}

function viewLogin() {
  const err = h("div", { class: "form-err", role: "alert" });
  const btn = h("button", { class: "btn block", type: "submit" }, "دخول");
  const form = h("form", { onsubmit: async e => {
      e.preventDefault(); err.textContent = ""; busy(btn, true);
      const fd = new FormData(form);
      const { error } = await sb.auth.signInWithPassword({ email: fd.get("email").trim(), password: fd.get("password") });
      busy(btn, false);
      if (error) err.textContent = errText(error);
    } },
    h("label", { class: "field" }, h("span", {}, "البريد الإلكتروني"), h("input", { class: "input", name: "email", type: "email", required: true, autocomplete: "username", dir: "ltr" })),
    h("label", { class: "field" }, h("span", {}, "كلمة السر"), h("input", { class: "input", name: "password", type: "password", required: true, autocomplete: "current-password", dir: "ltr" })),
    err, btn);
  authFrame("تسجيل الدخول", null, form,
    h("p", { class: "switch" }, "ما عندك حساب؟ ", h("a", { href: "#/signup" }, "طلب حساب جديد")),
    h("p", { class: "switch", style: "margin-top:6px" }, h("a", { href: "#/forgot" }, "نسيت كلمة السر")));
}

function viewSignup() {
  const err = h("div", { class: "form-err", role: "alert" });
  const btn = h("button", { class: "btn block", type: "submit" }, "إرسال الطلب");
  const form = h("form", { onsubmit: async e => {
      e.preventDefault(); err.textContent = ""; busy(btn, true);
      const fd = new FormData(form);
      const { data, error } = await sb.auth.signUp({
        email: fd.get("email").trim(), password: fd.get("password"),
        options: { data: { full_name: fd.get("name").trim() }, emailRedirectTo: location.origin + location.pathname },
      });
      busy(btn, false);
      if (error) { err.textContent = errText(error); return; }
      if (!data.session) authFrame("تحقق من بريدك", null, h("p", { class: "muted", style: "text-align:center" }, "أرسلنا لك رابط تأكيد. بعد التأكيد يوصل طلبك للمدير للموافقة."), h("p", { class: "switch" }, h("a", { href: "#/login" }, "رجوع لتسجيل الدخول")));
    } },
    h("label", { class: "field" }, h("span", {}, "الاسم"), h("input", { class: "input", name: "name", required: true, autocomplete: "name" })),
    h("label", { class: "field" }, h("span", {}, "البريد الإلكتروني"), h("input", { class: "input", name: "email", type: "email", required: true, autocomplete: "username", dir: "ltr" })),
    h("label", { class: "field" }, h("span", {}, "كلمة السر"), h("input", { class: "input", name: "password", type: "password", required: true, minlength: 8, autocomplete: "new-password", dir: "ltr" })),
    err, btn);
  authFrame("طلب حساب جديد", null, form, h("p", { class: "switch" }, "عندك حساب؟ ", h("a", { href: "#/login" }, "تسجيل الدخول")));
}

function viewForgot() {
  const err = h("div", { class: "form-err", role: "alert" });
  const btn = h("button", { class: "btn block", type: "submit" }, "أرسل رابط الاستعادة");
  const form = h("form", { onsubmit: async e => {
      e.preventDefault(); busy(btn, true);
      const { error } = await sb.auth.resetPasswordForEmail(new FormData(form).get("email").trim(), { redirectTo: location.origin + location.pathname });
      busy(btn, false);
      if (error) err.textContent = errText(error); else { toast("إذا كان البريد مسجلاً، بيوصلك رابط الاستعادة"); location.hash = "#/login"; }
    } },
    h("label", { class: "field" }, h("span", {}, "البريد الإلكتروني"), h("input", { class: "input", name: "email", type: "email", required: true, dir: "ltr" })),
    err, btn);
  authFrame("استعادة كلمة السر", null, form, h("p", { class: "switch" }, h("a", { href: "#/login" }, "رجوع")));
}

function viewReset() {
  const err = h("div", { class: "form-err", role: "alert" });
  const btn = h("button", { class: "btn block", type: "submit" }, "حفظ");
  const form = h("form", { onsubmit: async e => {
      e.preventDefault(); busy(btn, true);
      const { error } = await sb.auth.updateUser({ password: new FormData(form).get("password") });
      busy(btn, false);
      if (error) err.textContent = errText(error); else { S.recovery = false; toast("تم تغيير كلمة السر"); location.hash = "#/"; route(); }
    } },
    h("label", { class: "field" }, h("span", {}, "كلمة السر الجديدة"), h("input", { class: "input", name: "password", type: "password", required: true, minlength: 8, autocomplete: "new-password", dir: "ltr" })),
    err, btn);
  authFrame("كلمة سر جديدة", null, form);
}

function viewBlocked(status) {
  authFrame(status === "disabled" ? "الحساب موقوف" : "طلبك قيد المراجعة", null,
    h("p", { class: "muted", style: "text-align:center" }, status === "disabled"
      ? "تم إيقاف هذا الحساب. تواصل مع مسؤول الأداة."
      : "تم استلام طلبك. بتقدر تدخل بعد ما يوافق مسؤول الأداة على حسابك."),
    h("div", { style: "margin-top:24px" }, h("button", { class: "btn ghost block", onclick: logout }, "تسجيل الخروج")));
}

function viewNotConfigured() {
  authFrame("الأداة غير مربوطة بعد", "إعداد", h("p", { class: "muted", style: "text-align:center" }, "عبّئ رابط Supabase والمفتاح العام في ملف config.js."));
}

/* ───────── data ───────── */
async function loadProfile() {
  const { data, error } = await sb.from("profiles").select("*").eq("id", S.session.user.id).maybeSingle();
  if (error) throw error;
  S.profile = data;
}
async function loadSections() {
  const { data, error } = await sb.from("sections").select("*").order("sort");
  if (error) throw error;
  S.sections = data || [];
}
const LIST_COLS = "id,section_key,title,period_start,period_end,kind,status,requested_by,created_at,finished_at,item_count,error";

function live(onChange) {
  if (S.channel) sb.removeChannel(S.channel);
  S.channel = sb.channel("reports-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "reports" }, () => onChange())
    .subscribe();
}

/* ───────── section page ───────── */
function reportItem(r, showKind) {
  return h("li", {}, h("a", { class: "item", href: `#/r/${r.id}` },
    h("span", { class: "doc-ic", html: I.doc }),
    h("div", { class: "grow" },
      h("div", { class: "title" }, r.title),
      h("div", { class: "meta" },
        r.period_start !== r.period_end ? `من ${fmt(r.period_start)} إلى ${fmt(r.period_end)}` : fmt(r.period_end),
        r.status === "done" && r.item_count != null ? ` · ${r.item_count.toLocaleString("en")} سجل` : "",
        showKind && r.kind === "custom" ? " · طلب خاص" : "")),
    statusBadge(r.status),
    h("span", { html: I.chev, "aria-hidden": "true", style: "display:inline-flex" })));
}

async function viewSection(key) {
  const sec = S.sections.find(s => s.key === key && s.enabled) || S.sections.find(s => s.enabled);
  if (!sec) { shell("reports", h("div", { class: "card empty" }, "لا توجد أقسام مفعّلة")); return; }
  if (sec.key !== key) { location.replace(`#/s/${sec.key}`); return; }

  const listBox = h("div", {}, spinner());
  const mineBox = h("div", {}, spinner());
  const q = h("input", { class: "input", type: "search", placeholder: "بحث في التقارير", "aria-label": "بحث في التقارير" });
  let saved = [];

  const drawSaved = () => {
    const term = q.value.trim();
    const rows = saved.filter(r => !term || r.title.includes(term) || fmt(r.period_end).includes(term));
    listBox.replaceChildren(rows.length ? h("ul", { class: "list" }, rows.map(r => reportItem(r))) :
      h("div", { class: "empty" }, h("span", { html: I.inbox, style: "display:block" }), saved.length ? "لا نتائج" : "ما فيه تقارير محفوظة بعد. أول تقرير يصدر تلقائياً في موعده."));
  };
  q.addEventListener("input", drawSaved);

  const load = async () => {
    const { data, error } = await sb.from("reports").select(LIST_COLS).eq("section_key", sec.key).eq("kind", "scheduled").order("period_end", { ascending: false }).order("created_at", { ascending: false }).limit(500);
    if (error) { listBox.replaceChildren(h("div", { class: "empty" }, errText(error))); return; }
    saved = data; drawSaved();
    if (sec.supports_range) {
      const mine = await sb.from("reports").select(LIST_COLS).eq("section_key", sec.key).eq("kind", "custom").eq("requested_by", S.profile.id).order("created_at", { ascending: false }).limit(50);
      mineBox.replaceChildren(mine.data?.length ? h("ul", { class: "list" }, mine.data.map(r => reportItem(r))) : h("div", { class: "empty", style: "padding:24px" }, "ما طلبت تقارير بعد"));
    }
  };

  const side = [];
  if (sec.supports_range) side.push(rangeCard(sec), h("section", { class: "card flush" }, h("div", { class: "card-head", style: "padding:20px 24px 0" }, h("h2", {}, "طلباتي")), mineBox));
  side.push(h("section", { class: "card" }, h("h2", { style: "font-size:1.05rem;margin-bottom:8px" }, "موعد التقرير"),
    h("p", { class: "muted small" }, sec.schedule_enabled
      ? `يصدر تلقائياً كل ${DAYS[sec.schedule_dow]} الساعة ${sec.schedule_hour}:00 بتوقيت الكويت${sec.kind === "deaths" ? "، ويغطي الأيام السبعة السابقة (من الأحد إلى السبت)." : "، بالقائمة الكاملة وقت الإصدار."}`
      : "الإصدار التلقائي متوقف حالياً.")));

  shell("reports",
    h("div", { class: "page-head" },
      h("div", {}, h("h1", {}, sec.name), sec.description ? h("p", { class: "sub muted" }, sec.description) : null),
      S.sections.filter(s => s.enabled).length > 1 ? h("nav", { class: "seg", "aria-label": "الأقسام" },
        S.sections.filter(s => s.enabled).map(s => h("a", { href: `#/s/${s.key}`, "aria-current": s.key === sec.key ? "page" : null }, s.name))) : null),
    h("div", { class: "grid cols-2" },
      h("section", { class: "card flush" },
        h("div", { class: "toolbar" }, h("h2", { style: "font-size:1.1rem;margin-inline-end:auto" }, "التقارير المحفوظة"),
          h("label", { class: "search", style: "max-width:280px" }, h("span", { html: I.search }), q)),
        listBox),
      h("div", { class: "grid" }, side)));
  load();
  live(load);
}

function rangeCard(sec) {
  const today = kwToday();
  const from = h("input", { class: "input", type: "date", name: "from", required: true, max: today, value: addDays(today, -7) });
  const to = h("input", { class: "input", type: "date", name: "to", required: true, max: today, value: addDays(today, -1) });
  const err = h("div", { class: "form-err", role: "alert" });
  const btn = h("button", { class: "btn block", type: "submit" }, "ابحث الآن");
  const form = h("form", { class: "grid", style: "gap:12px", onsubmit: async e => {
      e.preventDefault(); err.textContent = "";
      const a = from.value, b = to.value;
      if (!a || !b) return;
      if (b < a) { err.textContent = "تاريخ النهاية قبل البداية"; return; }
      if (b > today) { err.textContent = "ما نقدر نبحث في أيام ما جت"; return; }
      if (daysBetween(a, b) > 92) { err.textContent = "أقصى مدة ٩٣ يوم"; return; }
      busy(btn, true);
      const title = a === b ? `${sec.name} ${fmt(a)}` : `${sec.name} ${fmt(a)} - ${fmt(b)}`;
      const { data, error } = await sb.from("reports").insert({ section_key: sec.key, title, period_start: a, period_end: b, kind: "custom", requested_by: S.profile.id }).select("id").single();
      busy(btn, false);
      if (error) { err.textContent = errText(error); return; }
      toast("تم الطلب، التقرير يجهز هنا خلال دقائق");
      location.hash = `#/r/${data.id}`;
    } },
    h("div", { class: "row" }, h("label", { class: "field" }, h("span", {}, "من"), from), h("label", { class: "field" }, h("span", {}, "إلى"), to)),
    err, btn);
  return h("section", { class: "card" },
    h("h2", { style: "font-size:1.1rem" }, "تقرير لفترة محددة"),
    h("p", { class: "muted small", style: "margin:4px 0 16px" }, "بحث جديد في المصادر للفترة اللي تختارها، مو من التقارير المحفوظة."),
    form);
}

/* ───────── report page ───────── */
async function viewReport(id) {
  shell("reports", spinner());
  const { data: r, error } = await sb.from("reports").select("*").eq("id", id).maybeSingle();
  if (error || !r) { shell("reports", h("div", { class: "card empty" }, "التقرير غير موجود أو ما عندك صلاحية عليه")); return; }
  const sec = S.sections.find(s => s.key === r.section_key) || { name: r.section_key, kind: r.section_key };

  live(async () => {
    const { data } = await sb.from("reports").select("status,finished_at").eq("id", id).maybeSingle();
    if (data && (data.status !== r.status)) viewReport(id);
  });

  const head = h("div", { class: "page-head" },
    h("div", {},
      h("a", { href: `#/s/${r.section_key}`, class: "btn ghost sm no-print", style: "margin-bottom:12px" }, icon("back"), sec.name),
      h("h1", {}, r.title),
      h("p", { class: "sub muted" },
        r.period_start !== r.period_end ? `الفترة: من ${fmt(r.period_start)} إلى ${fmt(r.period_end)}` : `بتاريخ ${fmt(r.period_end)}`,
        r.finished_at ? ` · صدر ${fmtTime(r.finished_at)}` : "",
        r.kind === "custom" ? " · طلب خاص" : "")),
    r.status === "done" ? h("div", { class: "kv no-print" },
      h("button", { class: "btn", onclick: () => exportExcel(r, sec) }, icon("xls"), "تحميل Excel"),
      h("button", { class: "btn ghost", onclick: () => window.print() }, icon("print"), "PDF / طباعة")) : null);

  if (r.status !== "done") {
    const box = r.status === "failed"
      ? h("div", { class: "card empty" }, h("h2", { style: "margin-bottom:8px;color:var(--bad)" }, "تعذّر إعداد التقرير"), h("p", {}, r.error || "خطأ غير معروف"),
          S.profile.role === "admin" ? h("button", { class: "btn soft", style: "margin-top:16px", onclick: () => rerun(r) }, "إعادة التشغيل") : null)
      : h("div", { class: "card empty" }, h("div", { class: "spinner", style: "margin:0 auto 16px" }), h("h2", {}, r.status === "running" ? "جاري البحث في المصادر…" : "بالانتظار…"),
          h("p", { class: "muted", style: "margin-top:8px" }, "البحث يبدأ خلال ١٠ دقائق تقريباً من الطلب. تقدر تسكر الصفحة وترجع لها بعدين."));
    shell("reports", head, box);
    return;
  }

  const body = sec.kind === "insiders" || r.data?.people ? insidersTable(r) : deathsTable(r);
  shell("reports",
    h("div", { class: "print-head" }, h("img", { src: "assets/img/logo.png", alt: "" }), h("div", { style: "text-align:left" }, h("b", {}, r.title), h("div", { class: "small" }, fmtTime(r.finished_at)))),
    head, body);
}

function searchBar(placeholder, onInput, countEl) {
  const q = h("input", { class: "input", type: "search", placeholder, "aria-label": placeholder, oninput: e => onInput(e.target.value.trim()) });
  return h("div", { class: "toolbar" }, h("label", { class: "search" }, h("span", { html: I.search }), q), countEl);
}
const norm = s => (s || "").normalize("NFKC").replace(/[ً-ٰٟـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").toLowerCase();

function deathsTable(r) {
  const d = r.data || {}, items = d.items || [];
  const count = h("span", { class: "muted small" });
  const tbody = h("tbody");
  const draw = term => {
    const t = norm(term);
    const rows = items.filter(x => !t || norm(x.name).includes(t) || norm(x.relation).includes(t));
    count.textContent = `${rows.length.toLocaleString("en")} من ${items.length.toLocaleString("en")}`;
    tbody.replaceChildren(...rows.map((x, i) => h("tr", {},
      h("td", { class: "idx num" }, i + 1),
      h("td", { style: "min-width:170px" }, h("div", { style: "font-weight:600" }, x.name), x.relation ? h("div", { class: "muted small" }, x.relation) : null),
      h("td", { class: "num" }, x.age ?? "—"),
      h("td", { class: "num" }, fmt(x.date)),
      h("td", {}, h("div", { class: "src-list" }, (x.sources || []).map(s => s.url && /^https:\/\//.test(s.url)
        ? h("a", { class: "badge", href: s.url, target: "_blank", rel: "noopener" }, s.name) : h("span", { class: "badge" }, s.name)))))));
  };
  draw("");
  const cov = d.coverage || [];
  const males = items.filter(x => x.gender === "ذكر").length, females = items.filter(x => x.gender === "أنثى").length;
  return h("div", { class: "grid" },
    h("div", { class: "stats" },
      h("div", { class: "stat" }, h("b", { class: "num" }, items.length.toLocaleString("en")), h("span", {}, "إجمالي المتوفين")),
      h("div", { class: "stat" }, h("b", { class: "num" }, males), h("span", {}, "ذكور")),
      h("div", { class: "stat" }, h("b", { class: "num" }, females), h("span", {}, "إناث")),
      h("div", { class: "stat" }, h("b", { class: "num" }, cov.filter(c => (c.ok_days || []).length).length), h("span", {}, "صحف تمت قراءتها"))),
    h("section", { class: "card flush" },
      searchBar("ابحث بالاسم", draw, count),
      items.length ? h("div", { class: "table-wrap" }, h("table", { class: "t" },
        h("thead", {}, h("tr", {}, h("th", {}, "#"), h("th", {}, "الاسم"), h("th", {}, "العمر"), h("th", {}, "تاريخ النشر"), h("th", {}, "المصدر"))), tbody))
        : h("div", { class: "empty" }, "ما فيه وفيات منشورة في هذه الفترة"),
      cov.length ? h("div", { class: "notes" }, h("b", { style: "color:var(--ink)" }, "تغطية المصادر"),
        cov.map(c => h("div", {}, `${c.source}: ${c.ok_days?.length || 0} يوم`, c.missing_days?.length ? ` — لم يُعثر على صفحة وفيات بتاريخ: ${c.missing_days.map(fmt).join("، ")}` : ""))) : null,
      (d.notes || []).length ? h("div", { class: "notes" }, d.notes.map(n => h("div", {}, n))) : null));
}

function insidersTable(r) {
  const d = r.data || {}, people = d.people || [];
  const count = h("span", { class: "muted small" });
  const tbody = h("tbody");
  const draw = term => {
    const t = norm(term);
    const rows = people.filter(p => !t || norm(p.name).includes(t) || norm(p.name_en).includes(t) || p.companies.some(c => norm(c.company).includes(t)));
    count.textContent = `${rows.length.toLocaleString("en")} من ${people.length.toLocaleString("en")}`;
    tbody.replaceChildren(...rows.slice(0, 3000).map((p, i) => h("tr", {},
      h("td", { class: "idx num" }, i + 1),
      h("td", { style: "min-width:200px" }, h("div", { style: "font-weight:600" }, p.name), p.name_en ? h("div", { class: "muted small", dir: "ltr", style: "text-align:right" }, p.name_en) : null),
      h("td", { class: "num" }, p.companies.length),
      h("td", {}, h("div", { class: "chips" }, p.companies.map(c => h("span", { class: "co" }, c.company, h("small", {}, [c.position, c.code ? `#${c.code}` : ""].filter(Boolean).join(" · ")))))))));
  };
  draw("");
  return h("div", { class: "grid" },
    h("div", { class: "stats" },
      h("div", { class: "stat" }, h("b", { class: "num" }, people.length.toLocaleString("en")), h("span", {}, "شخص / جهة مطلعة")),
      h("div", { class: "stat" }, h("b", { class: "num" }, (d.companies_total || 0).toLocaleString("en")), h("span", {}, "شركة مدرجة")),
      d.companies_failed?.length ? h("div", { class: "stat" }, h("b", { class: "num", style: "color:var(--bad)" }, d.companies_failed.length), h("span", {}, "شركة تعذّرت قراءتها")) : null),
    h("section", { class: "card flush" },
      searchBar("ابحث باسم الشخص أو الشركة", draw, count),
      h("div", { class: "table-wrap" }, h("table", { class: "t" },
        h("thead", {}, h("tr", {}, h("th", {}, "#"), h("th", {}, "الاسم"), h("th", {}, "عدد الشركات"), h("th", {}, "الشركات المطلع فيها"))), tbody)),
      d.companies_failed?.length ? h("div", { class: "notes" }, "لم تُقرأ هذه الشركات: " + d.companies_failed.map(c => `${c.company || ""} (${c.code})`).join("، ")) : null));
}

function exportExcel(r, sec) {
  const d = r.data || {};
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  if (d.people) {
    const byPerson = d.people.map((p, i) => ({ "#": i + 1, "الاسم": p.name, "الاسم بالإنجليزي": p.name_en || "", "عدد الشركات": p.companies.length,
      "الشركات": p.companies.map(c => `${c.company}${c.position ? " (" + c.position + ")" : ""}`).join(" | ") }));
    const flat = d.people.flatMap(p => p.companies.map(c => ({ "الاسم": p.name, "الاسم بالإنجليزي": p.name_en || "", "رقم السهم": c.code, "الشركة": c.company, "المنصب / العلاقة": c.position || "", "القائمة": c.list || "" })));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(byPerson), "حسب الشخص");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(flat), "تفصيلي");
  } else {
    const rows = (d.items || []).map((x, i) => ({ "#": i + 1, "الاسم": x.name, "صلة": x.relation || "", "العمر": x.age ?? "", "الجنس": x.gender || "",
      "تاريخ النشر": fmt(x.date), "المصادر": (x.sources || []).map(s => s.name).join("، ") }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "الوفيات");
  }
  const name = r.title.replace(/[\\/:*?"<>|]/g, "-") + ".xlsx";
  XLSX.writeFile(wb, name);
}

async function rerun(r) {
  const { data, error } = await sb.from("reports").insert({ section_key: r.section_key, title: r.title, period_start: r.period_start, period_end: r.period_end, kind: r.kind, requested_by: S.profile.id }).select("id").single();
  if (error) { toast(errText(error)); return; }
  toast("أُعيد التشغيل");
  location.hash = `#/r/${data.id}`;
}

/* ───────── admin ───────── */
function viewAdmin(tab) {
  if (S.profile.role !== "admin") { location.replace("#/"); return; }
  tab = ["users", "sections", "reports"].includes(tab) ? tab : "users";
  const body = h("div", {}, spinner());
  shell("admin",
    h("div", { class: "page-head" },
      h("div", {}, h("h1", {}, "الإدارة والتحكم"), h("p", { class: "sub muted" }, "المستخدمين، الأقسام، والتقارير")),
      h("nav", { class: "seg", "aria-label": "أقسام الإدارة" },
        [["users", "المستخدمين"], ["sections", "الأقسام والجدولة"], ["reports", "كل التقارير"]].map(([k, t]) => h("a", { href: `#/admin/${k}`, "aria-current": k === tab ? "page" : null }, t)))),
    body);
  ({ users: adminUsers, sections: adminSections, reports: adminReports })[tab](body);
}

async function adminUsers(box) {
  const load = async () => {
    const { data, error } = await sb.from("profiles").select("*").order("created_at", { ascending: false });
    if (error) { box.replaceChildren(h("div", { class: "card empty" }, errText(error))); return; }
    const order = { pending: 0, active: 1, disabled: 2 };
    data.sort((a, b) => (a.role === "admin" ? -1 : b.role === "admin" ? 1 : order[a.status] - order[b.status]));
    const pending = data.filter(u => u.status === "pending").length;
    const call = async (fn, args, msg) => { const { error } = await sb.rpc(fn, args); if (error) toast(errText(error)); else { toast(msg); load(); } };
    box.replaceChildren(h("section", { class: "card flush" },
      h("div", { class: "toolbar" }, h("h2", { style: "font-size:1.1rem;margin-inline-end:auto" }, "المستخدمين"),
        pending ? h("span", { class: "badge warn" }, `${pending} بانتظار الموافقة`) : null),
      h("ul", { class: "list" }, data.map(u => {
        const me = u.id === S.profile.id;
        const actions = [];
        if (u.role !== "admin") {
          if (u.status !== "active") actions.push(h("button", { class: "btn sm", onclick: () => call("admin_set_status", { target: u.id, new_status: "active" }, "تم التفعيل") }, u.status === "pending" ? "موافقة" : "تفعيل"));
          if (u.status === "active") actions.push(h("button", { class: "btn soft sm", onclick: async () => {
            if (await confirmDlg({ title: "نقل الإدارة", body: `بتصير صلاحية المدير عند ${u.full_name || u.email}، وأنت بتصير مستخدم عادي. متأكد؟`, ok: "انقل الإدارة" }))
              { const { error } = await sb.rpc("transfer_admin", { target: u.id }); if (error) toast(errText(error)); else { await loadProfile(); toast("تم نقل الإدارة"); location.hash = "#/"; } }
          } }, "نقل الإدارة له"));
          if (u.status === "active") actions.push(h("button", { class: "btn ghost sm", onclick: () => call("admin_set_status", { target: u.id, new_status: "disabled" }, "تم الإيقاف") }, "إيقاف"));
          actions.push(h("button", { class: "btn danger sm", onclick: async () => {
            if (await confirmDlg({ title: "حذف المستخدم", body: `بينحذف حساب ${u.full_name || u.email} نهائياً. ما ينحذف أي تقرير.`, ok: "حذف", danger: true }))
              call("admin_delete_user", { target: u.id }, "تم الحذف");
          } }, u.status === "pending" ? "رفض" : "حذف"));
        }
        return h("li", {}, h("div", { class: "item", style: "flex-wrap:wrap" },
          h("span", { class: "avatar" }, (u.full_name || u.email).slice(0, 1)),
          h("div", { class: "grow" }, h("div", { class: "title" }, u.full_name || "—", me ? h("span", { class: "muted small" }, " (أنت)") : null), h("div", { class: "meta", dir: "ltr", style: "text-align:right" }, u.email)),
          u.role === "admin" ? h("span", { class: "badge gold" }, "مدير") : null,
          u.status === "pending" ? h("span", { class: "badge warn" }, "بانتظار الموافقة") : u.status === "disabled" ? h("span", { class: "badge bad" }, "موقوف") : h("span", { class: "badge ok" }, "فعّال"),
          h("div", { class: "kv" }, actions)));
      })),
      h("div", { class: "notes" }, "المستخدم الجديد يطلب حساب من صفحة الدخول، ويظهر هنا بانتظار موافقتك. نقل الإدارة يحوّل كل صلاحياتك للشخص المختار.")));
  };
  load();
}

async function adminSections(box) {
  await loadSections();
  const kindsUsed = new Set(S.sections.map(s => s.kind));
  const rows = S.sections.map((s, idx) => {
    const f = {
      name: h("input", { class: "input", value: s.name, required: true }),
      description: h("input", { class: "input", value: s.description }),
      enabled: h("input", { type: "checkbox", checked: s.enabled }),
      supports_range: h("input", { type: "checkbox", checked: s.supports_range }),
      schedule_enabled: h("input", { type: "checkbox", checked: s.schedule_enabled }),
      schedule_dow: h("select", { class: "input" }, DAYS.map((d, i) => h("option", { value: i, selected: i === s.schedule_dow }, d))),
      schedule_hour: h("select", { class: "input" }, Array.from({ length: 24 }, (_, i) => h("option", { value: i, selected: i === s.schedule_hour }, `${i}:00`))),
    };
    const tog = (el, label) => h("label", { class: "check" }, h("span", { class: "toggle" }, el, h("i")), label);
    const save = h("button", { class: "btn sm", onclick: async () => {
      busy(save, true);
      const { error } = await sb.from("sections").update({
        name: f.name.value.trim() || s.name, description: f.description.value.trim(), enabled: f.enabled.checked,
        supports_range: f.supports_range.checked, schedule_enabled: f.schedule_enabled.checked,
        schedule_dow: +f.schedule_dow.value, schedule_hour: +f.schedule_hour.value }).eq("key", s.key);
      busy(save, false);
      if (error) toast(errText(error)); else { toast("تم الحفظ"); await loadSections(); }
    } }, "حفظ");
    const move = async dir => {
      const other = S.sections[idx + dir]; if (!other) return;
      await sb.from("sections").update({ sort: other.sort }).eq("key", s.key);
      await sb.from("sections").update({ sort: s.sort === other.sort ? s.sort + dir : s.sort }).eq("key", other.key);
      adminSections(box);
    };
    const runNow = h("button", { class: "btn soft sm", onclick: async () => {
      const p = scheduledPeriod(s);
      if (!(await confirmDlg({ title: "إصدار تقرير الآن", body: `بيصدر "${s.name} ${fmt(kwToday())}" ويتحفظ مع التقارير المحفوظة.`, ok: "إصدار" }))) return;
      const { data, error } = await sb.from("reports").insert({ section_key: s.key, title: `${s.name} ${fmt(kwToday())}`, period_start: p.start, period_end: p.end, kind: "scheduled", requested_by: S.profile.id }).select("id").single();
      if (error) toast(errText(error)); else location.hash = `#/r/${data.id}`;
    } }, icon("play"), "إصدار الآن");
    return h("li", {}, h("div", { class: "sec-row" },
      h("div", { class: "kv" }, h("h3", { style: "margin-inline-end:auto" }, s.name, h("span", { class: "muted small" }, `  ·  ${KINDS[s.kind] || s.kind}`)),
        h("button", { class: "icon-btn", title: "تحريك لفوق", "aria-label": "تحريك لفوق", html: I.up, onclick: () => move(-1), disabled: idx === 0 }),
        h("button", { class: "icon-btn", title: "تحريك لتحت", "aria-label": "تحريك لتحت", html: I.down, onclick: () => move(1), disabled: idx === S.sections.length - 1 })),
      h("div", { class: "sec-grid" },
        h("label", { class: "field" }, h("span", {}, "اسم القسم"), f.name),
        h("label", { class: "field", style: "grid-column:span 2" }, h("span", {}, "الوصف"), f.description),
        h("label", { class: "field" }, h("span", {}, "يوم الإصدار"), f.schedule_dow),
        h("label", { class: "field" }, h("span", {}, "الساعة (الكويت)"), f.schedule_hour)),
      h("div", { class: "kv" }, tog(f.enabled, "القسم ظاهر"), tog(f.schedule_enabled, "إصدار تلقائي"), tog(f.supports_range, "طلب تقرير لفترة محددة"),
        h("span", { style: "margin-inline-start:auto" }), runNow, save)));
  });

  const addName = h("input", { class: "input", required: true, placeholder: "مثال: وفيات — نسخة الإدارة" });
  const addKind = h("select", { class: "input" }, Object.entries(KINDS).map(([k, v]) => h("option", { value: k }, v)));
  const addForm = h("form", { class: "sec-row", onsubmit: async e => {
      e.preventDefault();
      const base = addKind.value; let key = base, n = 2;
      while (S.sections.some(s => s.key === key)) key = `${base}-${n++}`;
      const { error } = await sb.from("sections").insert({ key, kind: base, name: addName.value.trim(), supports_range: base === "deaths", sort: Math.max(0, ...S.sections.map(s => s.sort)) + 1 });
      if (error) toast(errText(error)); else { toast("تمت إضافة القسم"); adminSections(box); }
    } },
    h("h3", {}, "إضافة قسم"),
    h("div", { class: "row" }, h("label", { class: "field" }, h("span", {}, "الاسم"), addName), h("label", { class: "field" }, h("span", {}, "نوع البحث"), addKind), h("button", { class: "btn" }, "إضافة")),
    h("p", { class: "muted small" }, "الأقسام الجديدة تستخدم محركات البحث الموجودة. نوع بحث جديد كلياً (مصدر مختلف) يحتاج إضافة برمجية في مجلد worker."));

  box.replaceChildren(h("div", { class: "grid" },
    h("section", { class: "card flush" }, h("div", { class: "toolbar" }, h("h2", { style: "font-size:1.1rem" }, "الأقسام والجدولة")), h("ul", { class: "list" }, rows)),
    h("section", { class: "card flush" }, addForm)));
  void kindsUsed;
}

async function adminReports(box) {
  const filter = h("select", { class: "input", style: "max-width:220px" }, h("option", { value: "" }, "كل الأقسام"), S.sections.map(s => h("option", { value: s.key }, s.name)));
  const tbody = h("tbody");
  const load = async () => {
    let q = sb.from("reports").select(LIST_COLS).order("created_at", { ascending: false }).limit(300);
    if (filter.value) q = q.eq("section_key", filter.value);
    const [{ data, error }, { data: users }] = await Promise.all([q, sb.from("profiles").select("id,full_name,email")]);
    if (error) { tbody.replaceChildren(h("tr", {}, h("td", { colspan: 6 }, errText(error)))); return; }
    const who = Object.fromEntries((users || []).map(u => [u.id, u.full_name || u.email]));
    tbody.replaceChildren(...data.map(r => h("tr", {},
      h("td", {}, h("a", { href: `#/r/${r.id}`, style: "font-weight:600" }, r.title)),
      h("td", {}, r.kind === "custom" ? "طلب خاص" : "مجدول"),
      h("td", {}, statusBadge(r.status) || h("span", { class: "badge ok" }, "جاهز")),
      h("td", { class: "small" }, r.requested_by ? who[r.requested_by] || "—" : "تلقائي"),
      h("td", { class: "small num" }, fmtTime(r.created_at)),
      h("td", {}, h("div", { class: "kv" },
        h("button", { class: "btn soft sm", onclick: () => rerun(r) }, "إعادة"),
        h("button", { class: "btn danger sm", onclick: async () => {
          if (!(await confirmDlg({ title: "حذف التقرير", body: `"${r.title}" بينحذف نهائياً.`, ok: "حذف", danger: true }))) return;
          const { error } = await sb.from("reports").delete().eq("id", r.id);
          if (error) toast(errText(error)); else { toast("تم الحذف"); load(); }
        } }, "حذف"))))));
    if (!data.length) tbody.replaceChildren(h("tr", {}, h("td", { colspan: 6, class: "muted" }, "ما فيه تقارير")));
  };
  filter.addEventListener("change", load);
  box.replaceChildren(h("section", { class: "card flush" },
    h("div", { class: "toolbar" }, h("h2", { style: "font-size:1.1rem;margin-inline-end:auto" }, "كل التقارير"), filter),
    h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, "التقرير"), h("th", {}, "النوع"), h("th", {}, "الحالة"), h("th", {}, "طلبه"), h("th", {}, "التاريخ"), h("th", {}, ""))), tbody))));
  load();
  live(load);
}

/* ───────── router ───────── */
async function route() {
  if (!configured) return viewNotConfigured();
  const [, a = "", b = ""] = (location.hash || "#/").slice(1).split("/");
  if (S.recovery) return viewReset();
  if (!S.session) {
    if (S.channel) { sb.removeChannel(S.channel); S.channel = null; }
    return a === "signup" ? viewSignup() : a === "forgot" ? viewForgot() : viewLogin();
  }
  if (!S.profile) {
    app.replaceChildren(spinner());
    try { await loadProfile(); } catch (e) { toast(errText(e)); }
    if (!S.profile) return viewBlocked("pending");
  }
  if (S.profile.status !== "active") return viewBlocked(S.profile.status);
  if (!S.sections.length) { try { await loadSections(); } catch (e) { toast(errText(e)); } }
  if (a === "r" && b) return viewReport(b);
  if (a === "admin") return viewAdmin(b);
  if (a === "s" && b) return viewSection(b);
  const first = S.sections.find(s => s.enabled);
  if (first) location.replace(`#/s/${first.key}`); else shell("reports", h("div", { class: "card empty" }, "لا توجد أقسام مفعّلة"));
}

window.addEventListener("hashchange", route);
if (sb) {
  sb.auth.onAuthStateChange((event, session) => {
    const changedUser = (S.session?.user?.id) !== (session?.user?.id);
    S.session = session;
    if (event === "PASSWORD_RECOVERY") S.recovery = true;
    if (changedUser) { S.profile = null; S.sections = []; }
    if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "PASSWORD_RECOVERY" || event === "INITIAL_SESSION") {
      if (event === "SIGNED_IN" && /^#\/(login|signup|forgot)?$/.test(location.hash || "#/")) location.hash = "#/";
      setTimeout(route, 0);
    }
  });
} else route();
})();

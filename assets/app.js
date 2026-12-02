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

I.more = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
I.plus = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
I.copy = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';

/* Calls the "users" server function (accounts are managed on the server, never in the browser). */
async function usersFn(body) {
  const { data, error } = await sb.functions.invoke("users", { body });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch (_) { /* keep message */ }
    throw new Error(msg);
  }
  return data;
}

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
      h("button", { class: "btn " + (danger ? "destructive" : ""), value: "ok" }, ok),
      h("button", { class: "btn tinted", value: "cancel", formnovalidate: true }, "إلغاء")));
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
  if (/Invalid login/i.test(m)) return "اسم المستخدم أو كلمة السر غير صحيحة";
  if (/Failed to send a request|Failed to fetch|NetworkError/i.test(m)) return "تعذّر الاتصال، تأكد من الإنترنت وحاول مرة ثانية";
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
  const initials = (p.full_name || p.username || "?").trim().slice(0, 1);
  return h("header", { class: "topbar no-print" },
    h("div", { class: "topbar-in" },
      h("a", { class: "brand", href: first ? `#/s/${first.key}` : "#/" },
        h("img", { src: "assets/img/logo.png", alt: "ثروة" }),
        h("span", { class: "brand-sub" }, "CRM Reports")),
      h("nav", { class: "nav", "aria-label": "القائمة" },
        h("a", { href: first ? `#/s/${first.key}` : "#/", "aria-current": active === "reports" ? "page" : null }, "التقارير"),
        p.role === "admin" ? h("a", { href: "#/admin/users", "aria-current": active === "admin" ? "page" : null }, "الإدارة") : null,
        h("button", { class: "me-btn", title: "حسابي", "aria-label": "حسابي", onclick: accountSheet }, initials))));
}

/* My account: name, username, change password, sign out */
function accountSheet() {
  const p = S.profile;
  const dlg = document.getElementById("dlg"), form = document.getElementById("dlgForm");
  const pw1 = h("input", { class: "input", type: "password", minlength: 8, autocomplete: "new-password", dir: "ltr", placeholder: "كلمة السر الجديدة" });
  const pw2 = h("input", { class: "input", type: "password", minlength: 8, autocomplete: "new-password", dir: "ltr", placeholder: "تأكيد كلمة السر" });
  const err = h("div", { class: "form-err", role: "alert" });
  const save = h("button", { class: "btn", type: "button", onclick: async () => {
    err.textContent = "";
    if (pw1.value.length < 8) { err.textContent = "كلمة السر ٨ أحرف على الأقل"; return; }
    if (pw1.value !== pw2.value) { err.textContent = "كلمتا السر غير متطابقتين"; return; }
    busy(save, true);
    const { error } = await sb.auth.updateUser({ password: pw1.value });
    busy(save, false);
    if (error) err.textContent = errText(error); else { dlg.close(); toast("تم تغيير كلمة السر"); }
  } }, "حفظ كلمة السر");
  form.replaceChildren(
    h("div", { class: "dlg-body" },
      h("div", { class: "kv", style: "gap:14px" }, h("span", { class: "avatar", style: "width:52px;height:52px;font-size:1.3rem" }, (p.full_name || p.username || "?").slice(0, 1)),
        h("div", {}, h("h2", {}, p.full_name || p.username), h("div", { class: "muted small ltr", style: "text-align:right" }, "@" + (p.username || "")))),
      h("div", { class: "section-title", style: "padding:8px 4px 0" }, "تغيير كلمة السر"),
      h("div", { class: "group" }, pw1, pw2), err),
    h("div", { class: "dlg-actions" }, save,
      h("button", { class: "btn tinted", type: "button", onclick: () => { dlg.close(); logout(); } }, icon("out"), "تسجيل الخروج"),
      h("button", { class: "btn plain", value: "cancel", formnovalidate: true }, "إغلاق")));
  dlg.showModal();
}
function shell(active, ...content) {
  const wide = content.some(c => c instanceof Element && c.classList.contains("report"));
  app.replaceChildren(topbar(active), h("main", { class: "wrap fade-in" + (wide ? " wide" : "") }, ...content));
}
async function logout() { await sb.auth.signOut(); location.hash = "#/login"; }

/* ───────── sign in ───────── */
function authFrame(title, lead, ...content) {
  app.replaceChildren(h("div", { class: "auth" },
    h("div", { class: "auth-card fade-in" },
      h("div", { class: "auth-logo" }, h("img", { src: "assets/img/logo.png", alt: "ثروة Tharwa" })),
      h("h1", {}, title),
      lead ? h("p", { class: "lead" }, lead) : null,
      ...content)));
}

function viewLogin() {
  const err = h("div", { class: "form-err", role: "alert" });
  const btn = h("button", { class: "btn block", type: "submit" }, "تسجيل الدخول");
  const user = h("input", { class: "input", name: "username", required: true, autocomplete: "username", dir: "ltr", placeholder: "اسم المستخدم", "aria-label": "اسم المستخدم", autocapitalize: "none", spellcheck: "false" });
  const pass = h("input", { class: "input", name: "password", type: "password", required: true, autocomplete: "current-password", dir: "ltr", placeholder: "كلمة السر", "aria-label": "كلمة السر" });
  const form = h("form", { onsubmit: async e => {
      e.preventDefault(); err.textContent = ""; busy(btn, true);
      try {
        const s = await usersFn({ action: "login", username: user.value.trim(), password: pass.value });
        const { error } = await sb.auth.setSession(s);
        if (error) throw error;
      } catch (ex) { err.textContent = errText(ex); pass.select(); }
      busy(btn, false);
    } },
    h("div", { class: "group" }, user, pass), err, btn);
  authFrame("Tharwa CRM Reports", "سجّل دخولك باسم المستخدم وكلمة السر", form,
    h("p", { class: "foot" }, "نسيت كلمة السر؟ تواصل مع مدير الأداة ليرسل لك كلمة سر جديدة."));
}

function viewBlocked() {
  authFrame("الحساب مقفول", "تم قفل هذا الحساب. تواصل مع مدير الأداة.",
    h("button", { class: "btn tinted block", onclick: logout }, "تسجيل الخروج"));
}

function viewNotConfigured() {
  authFrame("الأداة غير مربوطة بعد", "عبّئ رابط Supabase والمفتاح العام في ملف config.js.");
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
    h("span", { class: "tile", html: I.doc }),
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
  if (sec.supports_range) side.push(rangeCard(sec), h("section", { class: "card flush" }, h("div", { class: "card-title" }, h("h2", {}, "طلباتي")), mineBox));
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
        h("div", { class: "card-title" }, h("h2", {}, "التقارير المحفوظة")),
        h("div", { class: "toolbar", style: "padding-top:6px" }, h("label", { class: "search" }, h("span", { html: I.search }), q)),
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
const fmtLong = iso => iso ? new Intl.DateTimeFormat("ar-KW-u-nu-latn", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso.slice(0, 10) + "T00:00:00Z")) : "";
const fmtDay = iso => new Intl.DateTimeFormat("ar-KW-u-nu-latn", { timeZone: "Asia/Kuwait", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));
const n = v => Number(v || 0).toLocaleString("en");
/* Trim stray punctuation that the sources leave around names (". ", quotes, bullets). */
const tidy = s => String(s || "").replace(/[\u200e\u200f]/g, "").replace(/^[\s.,،:;•·*"'“”«»\-–—]+|[\s.,،:;•·*"'“”«»\-–—]+$/g, "").replace(/\s+/g, " ");
const tidyPerson = p => ({ ...p, name: tidy(p.name), name_en: tidy(p.name_en), companies: p.companies.map(c => ({ ...c, company: tidy(c.company), position: tidy(c.position) })) });
const sortKey = s => s.replace(/^[^\p{L}\p{N}]+/u, "");
const byName = (a, b) => sortKey(a.name).localeCompare(sortKey(b.name), "ar");
const tidyItem = x => ({ ...x, name: tidy(x.name), relation: tidy(x.relation) });

async function viewReport(id) {
  shell("reports", spinner());
  const { data: r, error } = await sb.from("reports").select("*").eq("id", id).maybeSingle();
  if (error || !r) { shell("reports", h("div", { class: "card empty" }, "التقرير غير موجود أو ما عندك صلاحية عليه")); return; }
  const sec = S.sections.find(s => s.key === r.section_key) || { name: r.section_key, kind: r.section_key };

  live(async () => {
    const { data } = await sb.from("reports").select("status,finished_at").eq("id", id).maybeSingle();
    if (data && (data.status !== r.status)) viewReport(id);
  });

  const back = h("a", { href: `#/s/${r.section_key}`, class: "btn plain sm no-print", style: "margin:0 -10px 14px" }, icon("back"), sec.name);
  const period = r.period_start !== r.period_end ? `من ${fmtLong(r.period_start)} إلى ${fmtLong(r.period_end)}` : fmtLong(r.period_end);

  if (r.status !== "done") {
    const box = r.status === "failed"
      ? h("div", { class: "card empty" }, h("h2", { style: "margin-bottom:8px;color:var(--bad)" }, "تعذّر إعداد التقرير"), h("p", {}, r.error || "خطأ غير معروف"),
          S.profile.role === "admin" ? h("button", { class: "btn tinted", style: "margin-top:16px", onclick: () => rerun(r) }, "إعادة التشغيل") : null)
      : h("div", { class: "card empty" }, h("div", { class: "spinner", style: "margin:0 auto 16px" }), h("h2", {}, r.status === "running" ? "جاري البحث في المصادر…" : "بالانتظار…"),
          h("p", { class: "muted", style: "margin-top:8px" }, "البحث يبدأ خلال ١٠ دقائق تقريباً من الطلب. تقدر تسكر الصفحة وترجع لها بعدين."));
    shell("reports", back, h("h1", { style: "margin-bottom:20px" }, r.title), box);
    return;
  }

  const isInsiders = sec.kind === "insiders" || !!r.data?.people;
  const doc = isInsiders ? insidersReport(r) : deathsReport(r);
  shell("reports",
    back,
    h("article", { class: "report" },
      h("header", { class: "doc-head" },
        h("div", { class: "doc-title" },
          h("div", { class: "doc-kicker" }, "Tharwa CRM Reports · " + sec.name),
          h("h1", {}, r.title),
          h("div", { class: "doc-meta" },
            h("span", {}, isInsiders ? `بيانات بورصة الكويت بتاريخ ${fmtDay(r.data?.as_of || r.finished_at)}` : period),
            h("span", {}, `صدر ${fmtTime(r.finished_at)}`),
            r.kind === "custom" ? h("span", {}, "طلب خاص") : null)),
        h("img", { class: "doc-logo", src: "assets/img/logo.png", alt: "ثروة" })),
      h("div", { class: "doc-inner" },
        h("div", { class: "doc-actions no-print" },
          h("button", { class: "btn", onclick: () => exportExcel(r, sec) }, icon("xls"), "تحميل Excel"),
          h("button", { class: "btn tinted", onclick: () => printReport() }, icon("print"), "PDF / طباعة")),
        doc)));
}

/* Before printing, show every row (the screen shows them in pages). */
let printAll = null;
function printReport() { if (printAll) printAll(); setTimeout(() => window.print(), 50); }
window.addEventListener("beforeprint", () => { if (printAll) printAll(); });

function summary(items) {
  return h("div", { class: "doc-summary" }, items.filter(Boolean).map(([v, label]) =>
    h("div", { class: "sum-item" }, h("b", { class: "num" }, v), h("span", {}, label))));
}

function searchRow(placeholder, onInput, countEl) {
  const q = h("input", { class: "input", type: "search", placeholder, "aria-label": placeholder, oninput: e => onInput(e.target.value.trim()) });
  return h("div", { class: "doc-search no-print" }, h("label", { class: "search" }, h("span", { html: I.search }), q), countEl);
}
const norm = s => (s || "").normalize("NFKC").replace(/[ً-ٰٟـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").toLowerCase();

function deathsReport(r) {
  const d = r.data || {};
  const items = (d.items || []).map(tidyItem).sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.name.localeCompare(b.name, "ar"));
  const males = items.filter(x => x.gender === "ذكر").length, females = items.filter(x => x.gender === "أنثى").length;
  const cov = d.coverage || [];
  const count = h("span", { class: "doc-count" });
  const body = h("div", { class: "doc-body" });

  const draw = term => {
    const t = norm(term);
    const rows = items.filter(x => !t || norm(x.name).includes(t) || norm(x.relation).includes(t));
    count.textContent = t ? `${n(rows.length)} من ${n(items.length)}` : "";
    if (!rows.length) { body.replaceChildren(h("div", { class: "empty" }, items.length ? "لا نتائج" : "ما فيه وفيات منشورة في هذه الفترة")); return; }
    const days = new Map();
    rows.forEach(x => { const k = (x.date || "").slice(0, 10); if (!days.has(k)) days.set(k, []); days.get(k).push(x); });
    let i = 0;
    body.replaceChildren(...[...days].map(([day, list]) => h("section", { class: "day" },
      h("h2", { class: "day-head" }, h("span", {}, fmtLong(day)), h("span", { class: "day-count" }, `${n(list.length)} ${list.length === 1 ? "حالة" : list.length <= 10 ? "حالات" : "حالة"}`)),
      h("table", { class: "rt deaths" },
        h("colgroup", {}, h("col", { class: "c-idx" }), h("col", { class: "c-name" }), h("col", { class: "c-age" }), h("col", { class: "c-gender" }), h("col", { class: "c-src" })),
        h("thead", {}, h("tr", {}, h("th", {}, "#"), h("th", {}, "الاسم"), h("th", {}, "العمر"), h("th", {}, "الجنس"), h("th", {}, "المصدر"))),
        h("tbody", {}, list.map(x => h("tr", {},
          h("td", { class: "num muted" }, ++i),
          h("td", {}, h("div", { class: "nm" }, x.name), x.relation ? h("div", { class: "sub" }, x.relation) : null),
          h("td", { class: "num" }, x.age ?? "—"),
          h("td", {}, x.gender && x.gender !== "غير معروف" ? x.gender : "—"),
          h("td", { class: "src" }, (x.sources || []).map(s => s.name).join("، ")))))))));
  };
  draw("");
  printAll = null;

  const missing = cov.filter(c => (c.missing_days || []).length);
  return h("div", {},
    summary([[n(items.length), "إجمالي الوفيات"], [n(males), "ذكور"], [n(females), "إناث"], [n(cov.filter(c => (c.ok_days || []).length).length), "صحف تمت قراءتها"]]),
    searchRow("ابحث بالاسم", draw, count),
    body,
    cov.length ? h("footer", { class: "doc-notes" },
      h("h3", {}, "المصادر"),
      h("table", { class: "rt notes-t" },
        h("tbody", {}, cov.map(c => h("tr", {},
          h("td", { class: "nm" }, c.source),
          h("td", {}, (c.ok_days || []).length ? `${n((c.ok_days || []).length)} يوم` : "لا توجد صفحة وفيات في الفترة"))))),
      missing.length ? h("p", { class: "muted small" }, "أيام لم تُنشر فيها وفيات في بعض الصحف: " + missing.map(c => `${c.source} (${c.missing_days.map(fmt).join("، ")})`).join(" · ")) : null,
      (d.notes || []).map(t => h("p", { class: "muted small" }, t))) : null);
}

function insidersReport(r) {
  const d = r.data || {};
  const people = (d.people || []).map(tidyPerson).sort(byName);
  const totalLinks = people.reduce((s, p) => s + p.companies.length, 0);
  const count = h("span", { class: "doc-count" });
  const tbody = h("tbody");
  const more = h("div", { class: "doc-more no-print" });
  const PAGE = 150;
  let rows = people, shown = 0;

  /* One band row per person, then one row per company they are an insider in. */
  const rowsOf = (p, i) => [
    h("tr", { class: "grp" }, h("td", { colspan: 4 },
      h("div", { class: "grp-in" },
        h("span", { class: "grp-no num" }, i + 1),
        h("span", { class: "grp-name" }, p.name),
        p.name_en && p.name_en !== p.name ? h("span", { class: "grp-en ltr" }, p.name_en) : null,
        h("span", { class: "grp-count" }, `${n(p.companies.length)} ${p.companies.length === 1 ? "شركة" : p.companies.length <= 10 ? "شركات" : "شركة"}`)))),
    ...p.companies.map(c => h("tr", {},
      h("td", { class: "co-name" }, c.company),
      h("td", {}, c.position || "—"),
      h("td", {}, c.market || "—"),
      h("td", { class: "num" }, c.code || "—")))];
  const renderMore = all => {
    const next = all ? rows.length : Math.min(rows.length, shown + PAGE);
    tbody.append(...rows.slice(shown, next).flatMap((p, k) => rowsOf(p, shown + k)));
    shown = next;
    more.replaceChildren(shown < rows.length
      ? h("button", { class: "btn tinted", onclick: () => renderMore(false) }, `عرض المزيد (${n(rows.length - shown)} متبقي)`)
      : null);
  };
  const draw = term => {
    const t = norm(term);
    rows = people.filter(p => !t || norm(p.name).includes(t) || norm(p.name_en).includes(t) || p.companies.some(c => norm(c.company).includes(t)));
    count.textContent = t ? `${n(rows.length)} من ${n(people.length)}` : "";
    tbody.replaceChildren(); shown = 0;
    if (!rows.length) { tbody.append(h("tr", {}, h("td", { colspan: 4, class: "empty" }, "لا نتائج"))); more.replaceChildren(); return; }
    renderMore(false);
  };
  draw("");
  printAll = () => renderMore(true);

  return h("div", {},
    summary([[n(people.length), "شخص وجهة مطلعة"], [n(d.companies_total), "شركة مدرجة"], [n(totalLinks), "صفة اطّلاع"],
      d.companies_failed?.length ? [n(d.companies_failed.length), "شركة تعذّرت قراءتها"] : null]),
    searchRow("ابحث باسم الشخص أو الشركة", draw, count),
    h("div", { class: "doc-body" },
      h("table", { class: "rt insiders" },
        h("colgroup", {}, h("col", { class: "c-co" }), h("col", { class: "c-pos" }), h("col", { class: "c-mkt" }), h("col", { class: "c-code" })),
        h("thead", {}, h("tr", {}, h("th", {}, "الشركة"), h("th", {}, "المنصب / الصفة"), h("th", {}, "السوق"), h("th", {}, "رقم السهم"))),
        tbody),
      more),
    d.companies_failed?.length ? h("footer", { class: "doc-notes" }, h("p", { class: "muted small" }, "لم تُقرأ هذه الشركات: " + d.companies_failed.map(c => `${c.company || ""} (${c.code})`).join("، "))) : null);
}

/* ───────── Excel export (formatted, Tharwa colours) ───────── */
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.append(s); });
}

async function exportExcel(r, sec) {
  toast("جاري تجهيز ملف Excel…");
  try {
    if (!window.ExcelJS) await loadScript("https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js");
  } catch (_) { toast("تعذّر تحميل أداة Excel، حاول مرة ثانية"); return; }
  const d = r.data || {};
  const NAVY = "FF1D2B38", GOLD = "FFCAAA77", BAND = "FFEEF2F4", LINE = "FFD9E1E5", WHITE = "FFFFFFFF";
  const font = (o = {}) => ({ name: "Arial", size: 11, color: { argb: "FF1D2B38" }, ...o });
  const fill = argb => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  const border = { top: { style: "thin", color: { argb: LINE } }, bottom: { style: "thin", color: { argb: LINE } },
                   left: { style: "thin", color: { argb: LINE } }, right: { style: "thin", color: { argb: LINE } } };

  const isInsiders = !!d.people;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Tharwa CRM Reports";
  const ws = wb.addWorksheet(isInsiders ? "المطلعين" : "الوفيات", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 4 }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0,
                 margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
  });

  const cols = isInsiders
    ? [["#", 6], ["الاسم", 38], ["الاسم بالإنجليزي", 34], ["الشركة", 40], ["المنصب / الصفة", 44], ["السوق", 15], ["رقم السهم", 11]]
    : [["#", 6], ["تاريخ النشر", 14], ["اليوم", 11], ["الاسم", 38], ["الصلة", 40], ["العمر", 8], ["الجنس", 9], ["المصدر", 34]];
  ws.columns = cols.map(([, w]) => ({ width: w }));
  const last = cols.length;

  // Rows 1-3: title band (navy), details, thin gold line
  ws.mergeCells(1, 1, 1, last);
  const t = ws.getCell(1, 1);
  t.value = r.title; t.font = font({ size: 16, bold: true, color: { argb: WHITE } }); t.fill = fill(NAVY);
  t.alignment = { horizontal: "right", vertical: "middle", indent: 1 };
  ws.getRow(1).height = 34;
  ws.mergeCells(2, 1, 2, last);
  const sub = ws.getCell(2, 1);
  const period = r.period_start !== r.period_end ? `الفترة: من ${fmt(r.period_start)} إلى ${fmt(r.period_end)}` : `التاريخ: ${fmt(r.period_end)}`;
  sub.value = (isInsiders ? `بيانات بورصة الكويت بتاريخ ${fmt((d.as_of || r.finished_at || "").slice(0, 10))}` : period) + `   |   Tharwa CRM Reports`;
  sub.font = font({ size: 11, color: { argb: "FFBEC9CE" } }); sub.fill = fill(NAVY);
  sub.alignment = { horizontal: "right", vertical: "middle", indent: 1 };
  ws.getRow(2).height = 22;
  ws.mergeCells(3, 1, 3, last);
  ws.getCell(3, 1).fill = fill(GOLD);
  ws.getRow(3).height = 4;

  // Row 4: column headers
  const head = ws.getRow(4);
  cols.forEach(([label], i) => {
    const c = head.getCell(i + 1);
    c.value = label; c.font = font({ bold: true, color: { argb: WHITE } }); c.fill = fill("FF273B48");
    c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; c.border = border;
  });
  head.height = 24;

  // Data rows, shaded in alternate groups (one group = one day / one person)
  const addRow = (values, shaded, firstOfGroup) => {
    const row = ws.addRow(values);
    row.eachCell({ includeEmpty: true }, (c, i) => {
      c.font = font({ bold: firstOfGroup && i === (isInsiders ? 2 : 4) });
      c.alignment = { horizontal: [1, 6, 7].includes(i) && !isInsiders ? "center" : (isInsiders && [1, 7].includes(i) ? "center" : "right"), vertical: "top", wrapText: true };
      c.border = border;
      if (shaded) c.fill = fill(BAND);
    });
  };

  if (isInsiders) {
    const people = d.people.map(tidyPerson).sort(byName);
    let no = 0;
    people.forEach((p, gi) => {
      no++;
      p.companies.forEach((c, k) => addRow([k ? "" : no, p.name, p.name_en || "", c.company, c.position || "", c.market || "", c.code ? Number(c.code) : ""], gi % 2 === 1, k === 0));
    });
  } else {
    const items = (d.items || []).map(tidyItem).sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.name.localeCompare(b.name, "ar"));
    let day = null, g = -1;
    items.forEach((x, i) => {
      if (x.date !== day) { day = x.date; g++; }
      addRow([i + 1, fmt(x.date), fmtLong(x.date).split("،")[0], x.name, x.relation || "", x.age ?? "",
        x.gender && x.gender !== "غير معروف" ? x.gender : "", (x.sources || []).map(s => s.name).join("، ")], g % 2 === 1, true);
    });
  }
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: last } };
  ws.pageSetup.printTitlesRow = "4:4";

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = h("a", { href: url, download: r.title.replace(/[\\/:*?"<>|]/g, "-") + ".xlsx" });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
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

/* Shows a newly generated password once (used when it could not be emailed). */
function showPassword(u, pw, isNew) {
  const dlg = document.getElementById("dlg"), form = document.getElementById("dlgForm");
  const copy = h("button", { class: "icon-btn", type: "button", title: "نسخ", "aria-label": "نسخ", html: I.copy, onclick: async () => {
    try { await navigator.clipboard.writeText(`${u.username}\n${pw}`); toast("تم النسخ"); } catch (_) { toast("انسخها يدوياً"); }
  } });
  form.replaceChildren(
    h("div", { class: "dlg-body" },
      h("h2", {}, isNew ? "تم إنشاء الحساب" : "تم تعيين كلمة سر جديدة"),
      h("p", { class: "muted" }, "أرسل هذي البيانات للموظف. كلمة السر ما تظهر مرة ثانية، فانسخها الحين."),
      h("div", { class: "group" },
        h("div", { class: "item", style: "min-height:52px" }, h("span", { class: "muted grow" }, "اسم المستخدم"), h("b", { class: "ltr" }, u.username)),
        h("div", { class: "item", style: "min-height:52px" }, h("span", { class: "muted grow" }, "كلمة السر"), h("b", { class: "ltr" }, pw), copy))),
    h("div", { class: "dlg-actions" }, h("button", { class: "btn", value: "ok" }, "تم")));
  dlg.showModal();
}

/* Add / edit a user in a sheet. Resolves after a successful save. */
function userSheet(u) {
  const isNew = !u;
  const dlg = document.getElementById("dlg"), form = document.getElementById("dlgForm");
  const name = h("input", { class: "input", required: true, value: u?.full_name || "", autocomplete: "off" });
  const email = h("input", { class: "input", type: "email", required: true, dir: "ltr", value: u?.email || "", autocomplete: "off" });
  const username = h("input", { class: "input", required: true, dir: "ltr", value: u?.username || "", autocomplete: "off", autocapitalize: "none", spellcheck: "false",
    pattern: "[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,29}", title: "٣ إلى ٣٠ حرف إنجليزي أو أرقام أو . _ -" });
  const role = h("select", { class: "input", disabled: u?.id === S.profile.id },
    h("option", { value: "user", selected: (u?.role || "user") === "user" }, "مستخدم — يشوف التقارير ويحمّلها"),
    h("option", { value: "admin", selected: u?.role === "admin" }, "مدير — يدير الأداة والمستخدمين"));
  const err = h("div", { class: "form-err", role: "alert" });
  const save = h("button", { class: "btn", type: "submit" }, isNew ? "إنشاء الحساب" : "حفظ");
  return new Promise(resolve => {
    form.replaceChildren(
      h("div", { class: "dlg-body" },
        h("h2", {}, isNew ? "مستخدم جديد" : "تعديل المستخدم"),
        isNew ? h("p", { class: "muted small" }, "الأداة تسوي كلمة سر للموظف وتعرضها لك بعد الإنشاء.") : null,
        h("label", { class: "field" }, h("span", {}, "الاسم"), name),
        h("label", { class: "field" }, h("span", {}, "اسم المستخدم (للدخول)"), username),
        h("label", { class: "field" }, h("span", {}, "البريد الإلكتروني"), email),
        h("label", { class: "field" }, h("span", {}, "الصلاحية"), role),
        err),
      h("div", { class: "dlg-actions" }, save, h("button", { class: "btn plain", value: "cancel", formnovalidate: true }, "إلغاء")));
    form.onsubmit = async e => {
      if (e.submitter && e.submitter.value === "cancel") return;
      e.preventDefault(); err.textContent = ""; busy(save, true);
      try {
        const body = { full_name: name.value.trim(), username: username.value.trim().toLowerCase(), email: email.value.trim() };
        if (!role.disabled) body.role = role.value;
        if (isNew) {
          const r = await usersFn({ action: "create", ...body });
          dlg.close();
          if (r.mailed) toast(`تم إنشاء الحساب وإرسال البيانات إلى ${body.email}`);
          else showPassword(body, r.password, true);
        } else {
          await usersFn({ action: "update", id: u.id, ...body });
          dlg.close(); toast("تم الحفظ");
        }
        resolve(true);
      } catch (ex) { err.textContent = errText(ex); }
      busy(save, false);
    };
    dlg.addEventListener("close", () => { form.onsubmit = null; resolve(false); }, { once: true });
    dlg.showModal();
    name.focus();
  });
}

function closeMenus() { document.querySelectorAll(".menu.open").forEach(m => m.classList.remove("open")); }
document.addEventListener("click", e => { if (!e.target.closest(".menu")) closeMenus(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeMenus(); });

async function adminUsers(box) {
  const load = async () => {
    const { data, error } = await sb.from("profiles").select("*").order("created_at", { ascending: true });
    if (error) { box.replaceChildren(h("div", { class: "card empty" }, errText(error))); return; }
    data.sort((a, b) => (b.role === "admin") - (a.role === "admin") || (a.status === "disabled") - (b.status === "disabled") || (a.full_name || "").localeCompare(b.full_name || "", "ar"));

    const act = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); load(); return r; } catch (ex) { toast(errText(ex)); } };
    const row = u => {
      const me = u.id === S.profile.id;
      const items = [
        ["تعديل البيانات", async () => { if (await userSheet(u)) load(); }],
        ["كلمة سر جديدة", async () => {
          if (!(await confirmDlg({ title: "كلمة سر جديدة", body: `بتنعمل كلمة سر جديدة لـ ${u.full_name || u.username} وتظهر لك عشان ترسلها له. كلمة السر الحالية بتوقف.`, ok: "تعيين" }))) return;
          const r = await act(() => usersFn({ action: "reset_password", id: u.id }));
          if (r) r.mailed ? toast(`انرسلت كلمة السر الجديدة إلى ${u.email}`) : showPassword(u, r.password, false);
        }],
      ];
      if (!me) {
        items.push(u.status === "active"
          ? ["قفل الحساب", async () => {
              if (await confirmDlg({ title: "قفل الحساب", body: `${u.full_name || u.username} ما بيقدر يدخل الأداة لين تفتح حسابه.`, ok: "قفل", danger: true }))
                act(() => usersFn({ action: "set_status", id: u.id, status: "disabled" }), "تم قفل الحساب");
            }, true]
          : ["فتح الحساب", () => act(() => usersFn({ action: "set_status", id: u.id, status: "active" }), "تم فتح الحساب")]);
        if (u.status === "active" && u.role !== "admin") items.push(["نقل الإدارة له", async () => {
          if (!(await confirmDlg({ title: "نقل الإدارة", body: `بتصير صلاحية المدير عند ${u.full_name || u.username}، وأنت بتصير مستخدم عادي.`, ok: "نقل الإدارة" }))) return;
          try { await usersFn({ action: "transfer_admin", id: u.id }); await loadProfile(); toast("تم نقل الإدارة"); location.hash = "#/"; } catch (ex) { toast(errText(ex)); }
        }]);
        items.push(null, ["حذف الحساب", async () => {
          if (await confirmDlg({ title: "حذف الحساب", body: `بينحذف حساب ${u.full_name || u.username} نهائياً. التقارير ما تنحذف.`, ok: "حذف", danger: true }))
            act(() => usersFn({ action: "delete", id: u.id }), "تم حذف الحساب");
        }, true]);
      }
      const menu = h("div", { class: "menu" },
        h("button", { class: "icon-btn", "aria-label": `خيارات ${u.full_name || u.username}`, "aria-haspopup": "menu", html: I.more, onclick: e => {
          e.stopPropagation(); const m = e.currentTarget.parentElement, was = m.classList.contains("open"); closeMenus(); if (!was) m.classList.add("open");
        } }),
        h("div", { class: "menu-pop", role: "menu" }, items.map(it => it
          ? h("button", { role: "menuitem", class: it[2] ? "destructive" : "", onclick: () => { closeMenus(); it[1](); } }, it[0])
          : h("hr"))));
      return h("li", {}, h("div", { class: "item" },
        h("span", { class: "avatar" }, (u.full_name || u.username || "?").slice(0, 1)),
        h("div", { class: "grow" },
          h("div", { class: "title" }, u.full_name || "—", me ? h("span", { class: "muted small", style: "font-weight:400" }, "  (أنت)") : null),
          h("div", { class: "meta" }, h("span", { class: "ltr" }, "@" + (u.username || "—")), "  ·  ", h("span", { class: "ltr" }, u.email))),
        u.role === "admin" ? h("span", { class: "badge gold" }, "مدير") : null,
        u.status === "disabled" ? h("span", { class: "badge bad" }, "مقفول") : null,
        menu));
    };

    const add = h("button", { class: "btn sm", onclick: async () => { if (await userSheet(null)) load(); } }, icon("plus"), "مستخدم جديد");
    box.replaceChildren(h("section", { class: "card flush has-menus" },
      h("div", { class: "card-title" }, h("h2", {}, `المستخدمين  `, h("span", { class: "muted", style: "font-weight:400" }, data.length)), add),
      h("ul", { class: "list" }, data.map(row)),
      h("div", { class: "card-foot" }, "تنشئ حساب الموظف هني وترسل له بيانات الدخول. من زر الخيارات (•••) تقدر تعدّل البيانات واسم المستخدم، وتعيّن كلمة سر جديدة، وتقفل الحساب أو تفتحه، وتنقل الإدارة.")));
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
    const runNow = h("button", { class: "btn tinted sm", onclick: async () => {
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
    h("section", { class: "card flush" }, h("div", { class: "card-title" }, h("h2", {}, "الأقسام والجدولة")), h("ul", { class: "list" }, rows)),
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
        h("button", { class: "btn tinted sm", onclick: () => rerun(r) }, "إعادة"),
        h("button", { class: "btn destructive sm", onclick: async () => {
          if (!(await confirmDlg({ title: "حذف التقرير", body: `"${r.title}" بينحذف نهائياً.`, ok: "حذف", danger: true }))) return;
          const { error } = await sb.from("reports").delete().eq("id", r.id);
          if (error) toast(errText(error)); else { toast("تم الحذف"); load(); }
        } }, "حذف"))))));
    if (!data.length) tbody.replaceChildren(h("tr", {}, h("td", { colspan: 6, class: "muted" }, "ما فيه تقارير")));
  };
  filter.addEventListener("change", load);
  box.replaceChildren(h("section", { class: "card flush" },
    h("div", { class: "card-title" }, h("h2", {}, "كل التقارير"), filter),
    h("div", { class: "table-wrap" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, "التقرير"), h("th", {}, "النوع"), h("th", {}, "الحالة"), h("th", {}, "طلبه"), h("th", {}, "التاريخ"), h("th", {}, ""))), tbody))));
  load();
  live(load);
}

/* ───────── router ───────── */
async function route() {
  if (!configured) return viewNotConfigured();
  const [, a = "", b = ""] = (location.hash || "#/").slice(1).split("/");
  if (!S.session) {
    if (S.channel) { sb.removeChannel(S.channel); S.channel = null; }
    return viewLogin();
  }
  if (!S.profile) {
    app.replaceChildren(spinner());
    try { await loadProfile(); } catch (e) { toast(errText(e)); }
    if (!S.profile) return viewBlocked();
  }
  if (S.profile.status !== "active") return viewBlocked();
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
    if (changedUser) { S.profile = null; S.sections = []; }
    if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "INITIAL_SESSION") {
      if (event === "SIGNED_IN" && /^#\/(login)?$/.test(location.hash || "#/")) location.hash = "#/";
      setTimeout(route, 0);
    }
  });
} else route();
})();

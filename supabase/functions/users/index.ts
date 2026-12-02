// Tharwa CRM Reports — user accounts (Supabase Edge Function "users").
//
//   login            { username, password }                → { access_token, refresh_token }
//   create           { full_name, email, username, role }   → { id, mailed, password? }      (admin)
//   update           { id, full_name?, username?, email?, role? }                           (admin)
//   set_status       { id, status: "active" | "disabled" }                                  (admin)
//   reset_password   { id }                                 → { mailed, password? }         (admin)
//   transfer_admin   { id }                                                                  (admin)
//   delete           { id }                                                                  (admin)
//
// New passwords are emailed to the employee when SMTP is configured (secrets SMTP_HOST, SMTP_PORT,
// SMTP_USER, SMTP_PASS, SMTP_FROM). Without SMTP the admin sees the password once on screen instead.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.14";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SITE = Deno.env.get("SITE_URL") || "https://moathmalawadhi-lab.github.io/tharwa-crm-reports/";
const db = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (msg: string, status = 400) => reply(status, { error: msg });

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function newPassword(): string {
  // 12 chars, no look-alike characters (0/O, 1/l/I)
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "@#$%&*"];
  const all = sets.join("");
  const pick = (s: string) => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length];
  const chars = sets.map(pick);
  while (chars.length < 12) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

async function mail(to: string, name: string, username: string, password: string, isNew: boolean): Promise<boolean> {
  const host = Deno.env.get("SMTP_HOST"), user = Deno.env.get("SMTP_USER"), pass = Deno.env.get("SMTP_PASS");
  if (!host || !user || !pass) return false;
  const port = Number(Deno.env.get("SMTP_PORT") || 465);
  const from = Deno.env.get("SMTP_FROM") || `Tharwa CRM Reports <${user}>`;
  const t = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } });
  const title = isNew ? "تم إنشاء حسابك في Tharwa CRM Reports" : "كلمة سر جديدة لحسابك في Tharwa CRM Reports";
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;color:#1D2B38;line-height:1.8">
    <p>مرحباً ${esc(name || username)}،</p>
    <p>${isNew ? "تم إنشاء حساب لك في أداة تقارير ثروة." : "تم تعيين كلمة سر جديدة لحسابك."}</p>
    <table style="border-collapse:collapse;margin:12px 0">
      <tr><td style="padding:6px 12px;color:#5F7380">اسم المستخدم</td><td style="padding:6px 12px;font-weight:bold" dir="ltr">${esc(username)}</td></tr>
      <tr><td style="padding:6px 12px;color:#5F7380">كلمة السر</td><td style="padding:6px 12px;font-weight:bold" dir="ltr">${esc(password)}</td></tr>
    </table>
    <p><a href="${SITE}" style="color:#273B48">${SITE}</a></p>
    <p style="color:#5F7380;font-size:13px">ننصح بتغيير كلمة السر بعد أول دخول من قائمة الحساب.</p></div>`;
  try {
    await t.sendMail({ from, to, subject: title, html,
      text: `${title}\nاسم المستخدم: ${username}\nكلمة السر: ${password}\n${SITE}` });
    return true;
  } catch (e) {
    console.error("mail failed", e);
    return false;
  }
}

async function caller(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  if (!data?.user) return null;
  const { data: p } = await db.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  return p && p.status === "active" && p.role === "admin" ? p : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("method", 405);
  let b: Record<string, string>;
  try { b = await req.json(); } catch { return fail("bad request"); }
  const action = b.action;

  // ───── login by username ─────
  if (action === "login") {
    const username = String(b.username || "").trim().toLowerCase();
    const { data: p } = await db.from("profiles").select("email,status").ilike("username", username).maybeSingle();
    const bad = "اسم المستخدم أو كلمة السر غير صحيحة";
    if (!p) return fail(bad, 401);
    if (p.status !== "active") return fail("الحساب مقفول — تواصل مع مدير الأداة", 403);
    const anon = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await anon.auth.signInWithPassword({ email: p.email, password: String(b.password || "") });
    if (error || !data.session) return fail(/rate/i.test(error?.message || "") ? "محاولات كثيرة، حاول بعد قليل" : bad, 401);
    return reply(200, { access_token: data.session.access_token, refresh_token: data.session.refresh_token });
  }

  // ───── admin actions ─────
  const me = await caller(req);
  if (!me) return fail("غير مسموح", 403);
  const target = b.id ? (await db.from("profiles").select("*").eq("id", b.id).maybeSingle()).data : null;
  if (action !== "create" && !target) return fail("المستخدم غير موجود", 404);
  const self = target && target.id === me.id;

  const usernameFree = async (u: string, except?: string) => {
    const { data } = await db.from("profiles").select("id").ilike("username", u);
    return !(data || []).some(r => r.id !== except);
  };

  switch (action) {
    case "create": {
      const full_name = String(b.full_name || "").trim();
      const email = String(b.email || "").trim().toLowerCase();
      const username = String(b.username || "").trim().toLowerCase();
      const role = b.role === "admin" ? "admin" : "user";
      if (!full_name) return fail("اكتب اسم الموظف");
      if (!EMAIL.test(email)) return fail("البريد الإلكتروني غير صحيح");
      if (!USERNAME.test(username)) return fail("اسم المستخدم: ٣ إلى ٣٠ حرف إنجليزي صغير أو أرقام أو . _ -");
      if (!(await usernameFree(username))) return fail("اسم المستخدم مستخدم لشخص ثاني");
      const password = newPassword();
      const { data, error } = await db.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { full_name, username, role },
      });
      if (error) return fail(/already|registered|exists/i.test(error.message) ? "هذا البريد مسجّل لحساب ثاني" : error.message);
      const mailed = await mail(email, full_name, username, password, true);
      return reply(200, { id: data.user.id, mailed, ...(mailed ? {} : { password }) });
    }
    case "update": {
      const patch: Record<string, string> = {};
      if (b.full_name !== undefined) {
        if (!String(b.full_name).trim()) return fail("اكتب الاسم");
        patch.full_name = String(b.full_name).trim();
      }
      if (b.username !== undefined) {
        const u = String(b.username).trim().toLowerCase();
        if (!USERNAME.test(u)) return fail("اسم المستخدم: ٣ إلى ٣٠ حرف إنجليزي صغير أو أرقام أو . _ -");
        if (!(await usernameFree(u, target.id))) return fail("اسم المستخدم مستخدم لشخص ثاني");
        patch.username = u;
      }
      if (b.role !== undefined && !self) patch.role = b.role === "admin" ? "admin" : "user";
      if (b.email !== undefined) {
        const e = String(b.email).trim().toLowerCase();
        if (!EMAIL.test(e)) return fail("البريد الإلكتروني غير صحيح");
        if (e !== target.email) {
          const { error } = await db.auth.admin.updateUserById(target.id, { email: e, email_confirm: true });
          if (error) return fail(/already|registered|exists/i.test(error.message) ? "هذا البريد مسجّل لحساب ثاني" : error.message);
          patch.email = e;
        }
      }
      const { error } = await db.from("profiles").update(patch).eq("id", target.id);
      return error ? fail(error.message) : reply(200, { ok: true });
    }
    case "set_status": {
      if (self) return fail("ما تقدر تقفل حسابك");
      const status = b.status === "active" ? "active" : "disabled";
      await db.auth.admin.updateUserById(target.id, { ban_duration: status === "active" ? "none" : "876000h" });
      const { error } = await db.from("profiles").update({ status }).eq("id", target.id);
      return error ? fail(error.message) : reply(200, { ok: true });
    }
    case "reset_password": {
      const password = newPassword();
      const { error } = await db.auth.admin.updateUserById(target.id, { password });
      if (error) return fail(error.message);
      const mailed = await mail(target.email, target.full_name, target.username, password, false);
      return reply(200, { mailed, ...(mailed ? {} : { password }) });
    }
    case "transfer_admin": {
      if (self) return fail("أنت المدير أصلاً");
      if (target.status !== "active") return fail("الحساب لازم يكون فعّال");
      await db.from("profiles").update({ role: "admin" }).eq("id", target.id);
      await db.from("profiles").update({ role: "user" }).eq("id", me.id);
      return reply(200, { ok: true });
    }
    case "delete": {
      if (self) return fail("ما تقدر تحذف حسابك");
      const { error } = await db.auth.admin.deleteUser(target.id);
      return error ? fail(error.message) : reply(200, { ok: true });
    }
  }
  return fail("unknown action");
});

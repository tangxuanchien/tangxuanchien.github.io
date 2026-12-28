/* Cloudflare Worker: Google Play subscriptions + new reviews + crash/ANR alerts -> one Discord channel per app.
 *
 * 1) Play publishes real-time notifications to a Pub/Sub topic, a push subscription posts them here (fetch handler).
 * 2) A cron trigger (scheduled handler) polls the Play reviews API and posts reviews it has not shown yet.
 * 3) Once a day (after 03:00 UTC) the same cron reads Android vitals (Play Developer Reporting API) and posts when an
 *    app's 7-day user-perceived crash or ANR rate is above Play's "bad behavior" threshold.
 *
 * Secrets (set with `wrangler secret put`, never in this repo):
 *   PUSH_KEY          long random string; the Pub/Sub push endpoint is  https://<worker>/?key=<PUSH_KEY>
 *   DISCORD_<APP>     the app channel's webhook URL, <APP> being the key in APPS below (DISCORD_DOMI ...)
 *   DISCORD_WEBHOOK   fallback channel: test notifications, unknown apps, apps whose own secret is missing
 *   PLAY_SA_JSON      the Play service account JSON (needs "view app information" in Play Console), for reviews
 * KV namespace SEEN remembers which reviews were already posted.
 */
export const CONSOLE = "https://play.google.com/console/u/0/developers/7260813708846735372/app/";

/* package -> display name, secret suffix, Play Console app id */
export const APPS = {
  "vn.txclabs.digicam":        { name: "Hogicam",       key: "HOGICAM",   id: "4974038675950280250" },
  "com.txclabs.photobooth":    { name: "Domi",          key: "DOMI",      id: "4973077342528180847" },
  "com.txclabs.color":         { name: "Colorumi",      key: "COLORUMI",  id: "4976106203434603091" },
  "com.txclabs.emoji.battery": { name: "Battery Buddy", key: "BATTERY",   id: "4974330751710358251" },
  "com.txclabs.gba":           { name: "BitArcade",     key: "BITARCADE", id: "4975615486469611078" },
  "vn.txclabs.nokia":          { name: "Java Pocket",   key: "JAVA",      id: "4976393272970061385" },
  "com.txclabs.themewidget":   { name: "Palettry",      key: "PALETTRY",  id: "4973254217970102347" },
  "vn.ar.drawing":             { name: "AR Art",        key: "ARART",     id: "4973088875194604501" },
  "com.txclabs.magic.fingers": { name: "Magic Fingers", key: "MAGIC",     id: "4976224871066339324" },
  "com.chessisland.game":      { name: "Chess Island",  key: "CHESS",     id: "4976068495579853007" },
  "vn.txclabs.pdf":            { name: "Markly",        key: "MARKLY",    id: "4973856476028975851" },
  "com.txclabs.mochi.keyboard": { name: "Mochi",       key: "MOCHI",     id: "4974346152580718530" },
};

/* subscriptionNotification.notificationType -> [icon, text] */
const SUBSCRIPTION = {
  1: ["🔁", "khôi phục đăng ký"], 2: ["✅", "gia hạn"], 3: ["❌", "huỷ đăng ký"], 4: ["🆕", "đăng ký mới"],
  5: ["⏸️", "tạm giữ (lỗi thanh toán)"], 6: ["⚠️", "đang trong thời gian ân hạn"], 7: ["🔁", "đăng ký lại"],
  8: ["💲", "người dùng đồng ý giá mới"], 9: ["⏩", "được gia hạn hoãn"], 10: ["⏸️", "tạm dừng"],
  11: ["⏸️", "đổi lịch tạm dừng"], 12: ["↩️", "bị thu hồi / hoàn tiền"], 13: ["⌛", "hết hạn"],
  17: ["🔄", "đổi lịch gia hạn"], 20: ["🚫", "huỷ giao dịch đang chờ"],
};
const ONE_TIME = { 1: ["🛒", "mua một lần"], 2: ["🚫", "huỷ mua một lần"] };

const appName = pkg => (APPS[pkg] && APPS[pkg].name) || pkg || "?";

/** Turn a decoded Play notification into one Discord line, or null if it is not worth a message. */
export function describe(n) {
  const app = appName(n.packageName);
  const time = n.eventTimeMillis ? new Date(Number(n.eventTimeMillis)).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "";
  const sub = n.subscriptionNotification, one = n.oneTimeProductNotification, voided = n.voidedPurchaseNotification;
  if (n.testNotification) return `🧪 **${app}**: thông báo thử từ Play Console, kết nối đã chạy.`;
  if (sub) {
    const [icon, text] = SUBSCRIPTION[sub.notificationType] || ["ℹ️", `sự kiện đăng ký loại ${sub.notificationType}`];
    return `${icon} **${app}**: ${text}\n\`${sub.subscriptionId}\` · ${time}`;
  }
  if (one) {
    const [icon, text] = ONE_TIME[one.notificationType] || ["ℹ️", `sự kiện mua một lần loại ${one.notificationType}`];
    return `${icon} **${app}**: ${text}\n\`${one.sku}\` · ${time}`;
  }
  if (voided) return `↩️ **${app}**: đơn bị thu hồi hoặc hoàn tiền · ${time}`;
  return null;
}

/* a pasted secret can be anything: only an https link counts as a webhook */
const link = v => (/^https:\/\/\S+$/.test(String(v || "").trim()) ? String(v).trim() : "");

/** The app's own webhook, or the fallback one. */
export function hookFor(pkg, env) {
  const app = APPS[pkg];
  return link(app && env["DISCORD_" + app.key]) || link(env.DISCORD_WEBHOOK);
}

/** Post to the app's channel; if that webhook is gone (deleted or mistyped), use the fallback channel. */
async function deliver(pkg, env, content) {
  const hook = hookFor(pkg, env), fallback = link(env.DISCORD_WEBHOOK);
  const res = await post(hook, content);
  if ((res.status === 401 || res.status === 404) && fallback && fallback !== hook) return post(fallback, content);
  return res;
}

async function post(hook, content) {
  try {
    return await fetch(hook, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
    });
  } catch {
    return { ok: false, status: 0 }; // unreachable: report it like any failed post instead of crashing
  }
}

const same = (a, b) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

/* ---------- reviews ---------- */

const b64url = x => btoa(typeof x === "string" ? x : String.fromCharCode(...new Uint8Array(x)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** OAuth access token for the Play Developer API from the service account JSON. */
export async function accessToken(saJson) {
  const sa = JSON.parse(saJson);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/androidpublisher https://www.googleapis.com/auth/playdeveloperreporting",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3000,
  }));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g, "")), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head + "." + claim));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + head + "." + claim + "." + b64url(sig),
  });
  if (!r.ok) throw new Error("token " + r.status);
  return (await r.json()).access_token;
}

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** One review as a Discord message, or null when it has no user comment or the developer already replied to it. */
export function formatReview(pkg, review) {
  const comments = review.comments || [];
  const user = (comments.find(c => c.userComment) || {}).userComment;
  const dev = (comments.find(c => c.developerComment) || {}).developerComment;
  if (!user) return null;
  const at = Number((user.lastModified || {}).seconds || 0);
  if (dev && Number((dev.lastModified || {}).seconds || 0) >= at) return null; // already answered
  const app = APPS[pkg];
  const stars = Math.max(0, Math.min(5, Number(user.starRating) || 0));
  const meta = [user.appVersionName && "v" + user.appVersionName, user.reviewerLanguage,
    user.deviceMetadata && (user.deviceMetadata.productName || user.deviceMetadata.manufacturer),
    user.androidOsVersion && "Android SDK " + user.androidOsVersion].filter(Boolean).join(" · ");
  const quote = t => clip(String(t).trim(), 1200).split("\n").map(l => "> " + l).join("\n");
  const original = user.originalText && user.originalText !== user.text ? `\nBản gốc:\n${quote(user.originalText)}` : "";
  const url = app ? CONSOLE + app.id + "/user-feedback/review-details?reviewId=" + encodeURIComponent(review.reviewId) : "";
  return {
    stamp: String(at),
    text: `${"⭐".repeat(stars)}${"☆".repeat(5 - stars)} **${appName(pkg)}**${review.authorName ? " · " + review.authorName : ""}\n${meta ? meta + "\n" : ""}${quote(user.text || "")}${original}${url ? "\n[Trả lời trong Play Console](<" + url + ">)" : ""}`,
  };
}

/** Post reviews not shown yet. The very first run only records what exists, so old reviews do not flood the channels. */
export async function checkReviews(env, limit = 25) {
  if (!env.PLAY_SA_JSON || !env.SEEN) return { skipped: true };
  const token = await accessToken(env.PLAY_SA_JSON);
  const first = !(await env.SEEN.get("init"));
  let sent = 0;
  for (const pkg of Object.keys(APPS)) {
    const r = await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}/reviews?maxResults=50&translationLanguage=vi`,
      { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) continue;
    const reviews = ((await r.json()).reviews || []).slice().reverse(); // oldest first
    for (const rv of reviews) {
      const key = "rv:" + rv.reviewId;
      const msg = formatReview(pkg, rv);
      const stamp = msg ? msg.stamp : "answered";
      if ((await env.SEEN.get(key)) === stamp) continue;
      if (msg && !first) {
        if (sent >= limit) return { sent, more: true };
        if (!hookFor(pkg, env)) continue;
        const res = await deliver(pkg, env, msg.text);
        if (!res.ok) continue; // try again on the next run
        sent++;
      }
      await env.SEEN.put(key, stamp, { expirationTtl: 60 * 60 * 24 * 30 });
    }
  }
  if (first) await env.SEEN.put("init", "1");
  return { sent, first };
}

/* ---------- Android vitals (crash / ANR) ---------- */

/* Play's "bad behavior" thresholds for the overall user-perceived rates */
export const VITALS = [
  { kind: "crash", set: "crashRateMetricSet", metric: "userPerceivedCrashRate7dUserWeighted", limit: 0.0109, label: "crash" },
  { kind: "anr",   set: "anrRateMetricSet",   metric: "userPerceivedAnrRate7dUserWeighted",   limit: 0.0047, label: "ANR" },
];
export const MIN_VITALS_USERS = 20; // Play floors tiny user counts to 10, and a handful of users says nothing

/** From the API's daily rows: the latest day with a rate, or null. */
export function latestRate(rows, metric) {
  for (const row of (rows || []).slice().reverse()) {
    const m = {};
    for (const x of row.metrics || []) m[x.metric] = x.decimalValue && Number(x.decimalValue.value);
    if (m[metric] != null && !Number.isNaN(m[metric])) {
      const t = row.startTime || {};
      const date = [t.year, String(t.month).padStart(2, "0"), String(t.day).padStart(2, "0")].join("-");
      return { rate: m[metric], users: m.distinctUsers || 0, date };
    }
  }
  return null;
}

export function formatVitals(pkg, v, found) {
  const app = APPS[pkg];
  const pct = x => (x * 100).toFixed(2).replace(/\.?0+$/, "") + "%";
  const link = app ? `\n[Mở Android vitals](<${CONSOLE}${app.id}/vitals/overview>)` : "";
  return `🚨 **${appName(pkg)}**: tỷ lệ ${v.label} 7 ngày là **${pct(found.rate)}**, quá ngưỡng xấu của Play (${pct(v.limit)})\nDữ liệu đến ${found.date} · ${found.users} người dùng${link}`;
}

/** Once a day: post one alert per app and metric that is over the limit (and not already reported for that day's data). */
export async function checkVitals(env, now = new Date()) {
  if (!env.PLAY_SA_JSON || !env.SEEN) return { skipped: true };
  const today = now.toISOString().slice(0, 10);
  if (now.getUTCHours() < 3 || (await env.SEEN.get("vit:day")) === today) return { skipped: true };
  const token = await accessToken(env.PLAY_SA_JSON);
  const day = x => ({ year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate(), timeZone: { id: "America/Los_Angeles" } });
  const end = new Date(now.getTime() - 3 * 86400e3), start = new Date(now.getTime() - 14 * 86400e3); // the data lags a few days
  let sent = 0, failed = false;
  for (const pkg of Object.keys(APPS)) {
    for (const v of VITALS) {
      const r = await fetch(`https://playdeveloperreporting.googleapis.com/v1beta1/apps/${pkg}/${v.set}:query`, {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ timelineSpec: { aggregationPeriod: "DAILY", startTime: day(start), endTime: day(end) }, dimensions: [], metrics: ["distinctUsers", v.metric] }),
      });
      if (!r.ok) { failed = true; continue; }
      const found = latestRate((await r.json()).rows, v.metric);
      if (!found || found.users < MIN_VITALS_USERS || found.rate <= v.limit) continue;
      const key = `vit:${pkg}:${v.kind}`;
      if ((await env.SEEN.get(key)) === found.date) continue;
      if (!hookFor(pkg, env)) continue;
      if (!(await deliver(pkg, env, formatVitals(pkg, v, found))).ok) { failed = true; continue; }
      await env.SEEN.put(key, found.date, { expirationTtl: 60 * 60 * 24 * 30 });
      sent++;
    }
  }
  if (!failed) await env.SEEN.put("vit:day", today, { expirationTtl: 60 * 60 * 48 }); // else try again on the next run
  return { sent, failed };
}

/* ---------- entry points ---------- */

export default {
  async fetch(request, env) {
    if (request.method !== "POST") return new Response("ok");
    const key = new URL(request.url).searchParams.get("key") || "";
    if (!env.PUSH_KEY || !same(key, env.PUSH_KEY)) return new Response("forbidden", { status: 403 });

    let envelope;
    try { envelope = await request.json(); } catch { return new Response("bad request", { status: 400 }); }
    const data = envelope && envelope.message && envelope.message.data;
    if (!data) return new Response("no message", { status: 400 });

    let note;
    try { note = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(data), c => c.charCodeAt(0)))); }
    catch { return new Response("bad message", { status: 400 }); } // 4xx: Pub/Sub would retry it forever otherwise

    const text = describe(note);
    if (!text) return new Response("ignored");
    if (!hookFor(note.packageName, env)) return new Response("no webhook", { status: 500 });
    const r = await deliver(note.packageName, env, text);
    // 5xx makes Pub/Sub retry later; Discord rate limits (429) end up here too
    return r.ok ? new Response("sent") : new Response("discord " + r.status, { status: 502 });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(checkReviews(env));
    ctx.waitUntil(checkVitals(env));
  },
};

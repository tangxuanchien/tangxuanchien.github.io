// node tools/play-notify/test.mjs
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import worker, { describe, hookFor, formatReview, checkReviews, checkVitals, latestRate, formatVitals, VITALS, APPS } from "./worker.mjs";

const env = { PUSH_KEY: "k".repeat(32), DISCORD_WEBHOOK: "https://discord.test/fallback", DISCORD_DOMI: "https://discord.test/domi" };
const body = note => JSON.stringify({ message: { data: Buffer.from(JSON.stringify(note)).toString("base64") } });
const post = (note, e = env, key = env.PUSH_KEY) => worker.fetch(new Request("https://w.test/?key=" + key, { method: "POST", body: body(note) }), e);

const sent = [];
globalThis.fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 204 }; };

// --- subscriptions: each app goes to its own channel, the rest to the fallback ---
const buy = { packageName: "com.txclabs.photobooth", eventTimeMillis: "1798041148128", subscriptionNotification: { notificationType: 4, subscriptionId: "weekly", purchaseToken: "SECRET-TOKEN" } };
assert.equal((await post(buy)).status, 200);
assert.equal(sent.length, 1);
assert.match(sent[0].body.content, /Domi.*đăng ký mới/s);
assert.ok(!sent[0].body.content.includes("SECRET-TOKEN"), "purchase token must not leave Pub/Sub");
assert.equal(sent[0].url, "https://discord.test/domi");

await post({ ...buy, packageName: "vn.txclabs.nokia" }); // Java Pocket has no secret here -> fallback
assert.equal(sent[1].url, env.DISCORD_WEBHOOK);
await post({ packageName: "com.txclabs.photobooth", testNotification: { version: "1.0" } });
assert.equal(sent[2].url, "https://discord.test/domi");
assert.equal(hookFor("unknown.pkg", env), env.DISCORD_WEBHOOK);
assert.equal(hookFor("unknown.pkg", {}), "");
assert.equal((await post(buy, { PUSH_KEY: env.PUSH_KEY })).status, 500, "no webhook at all must be a retryable error");

assert.equal((await post(buy, env, "wrong")).status, 403);
assert.equal((await worker.fetch(new Request("https://w.test/?key=" + env.PUSH_KEY, { method: "POST", body: "{" }), env)).status, 400);
assert.equal((await worker.fetch(new Request("https://w.test/"), env)).status, 200);

assert.match(describe({ packageName: "x", testNotification: { version: "1.0" } }), /thông báo thử/);
assert.match(describe({ packageName: "vn.ar.drawing", subscriptionNotification: { notificationType: 3, subscriptionId: "m" } }), /AR Art.*huỷ/s);
assert.match(describe({ packageName: "vn.ar.drawing", subscriptionNotification: { notificationType: 99, subscriptionId: "m" } }), /loại 99/);
assert.equal(describe({ packageName: "x" }), null);

// a wrong value in an app's secret must not crash: the fallback channel gets the message
assert.equal(hookFor(buy.packageName, { ...env, DISCORD_DOMI: "1234 5678" }), env.DISCORD_WEBHOOK);
assert.equal(hookFor(buy.packageName, { ...env, DISCORD_DOMI: env.DISCORD_DOMI + "\r\n" }), env.DISCORD_DOMI);
sent.length = 0;
assert.equal((await post(buy, { ...env, DISCORD_DOMI: "not a link" })).status, 200);
assert.deepEqual(sent.map(s => s.url), [env.DISCORD_WEBHOOK]);
const tried = [];
globalThis.fetch = async url => { tried.push(url); return url === env.DISCORD_DOMI ? { ok: false, status: 404 } : { ok: true, status: 204 }; };
assert.equal((await post(buy)).status, 200);
assert.deepEqual(tried, [env.DISCORD_DOMI, env.DISCORD_WEBHOOK], "deleted webhook -> fallback");
globalThis.fetch = async () => { throw new TypeError("network"); };
assert.equal((await post(buy)).status, 502);

globalThis.fetch = async () => ({ ok: false, status: 429 });
assert.equal((await post(buy)).status, 502);

// --- reviews ---
const review = (id, over = {}) => ({
  reviewId: id, authorName: "An",
  comments: [{ userComment: { text: "Ứng dụng hay", originalText: "Great app", starRating: 4, reviewerLanguage: "en", appVersionName: "1.2.3",
    deviceMetadata: { productName: "Pixel 7" }, androidOsVersion: 34, lastModified: { seconds: "1000" }, ...over } }],
});
const msg = formatReview("com.txclabs.photobooth", review("gp:AAA"));
assert.match(msg.text, /⭐⭐⭐⭐☆ \*\*Domi\*\* · An/);
assert.match(msg.text, /v1\.2\.3 · en · Pixel 7/);
assert.match(msg.text, /> Ứng dụng hay/);
assert.match(msg.text, /Bản gốc:\n> Great app/);
assert.match(msg.text, /app\/4973077342528180847\/user-feedback\/review-details\?reviewId=gp%3AAAA/);
assert.equal(formatReview("com.txclabs.photobooth", { reviewId: "x", comments: [] }), null);
const answered = review("gp:BBB");
answered.comments.push({ developerComment: { text: "Cảm ơn", lastModified: { seconds: "2000" } } });
assert.equal(formatReview("com.txclabs.photobooth", answered), null, "already replied");
answered.comments[0].userComment.lastModified.seconds = "3000"; // user edited after the reply
assert.ok(formatReview("com.txclabs.photobooth", answered), "edited after reply -> show again");
assert.ok(formatReview("com.txclabs.photobooth", review("gp:CCC", { text: "x".repeat(5000), originalText: undefined })).text.length < 1800);

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const kv = new Map();
const SEEN = { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } };
const renv = { ...env, SEEN, PLAY_SA_JSON: JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com", private_key: privateKey }) };
const api = { "com.txclabs.photobooth": [review("gp:1")] };
globalThis.fetch = async (url, init = {}) => {
  if (url === "https://oauth2.googleapis.com/token") {
    assert.match(init.body, /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=[\w-]+\.[\w-]+\.[\w-]+$/);
    return { ok: true, json: async () => ({ access_token: "tok" }) };
  }
  const m = url.match(/applications\/([^/]+)\/reviews/);
  if (m) {
    assert.equal(init.headers.Authorization, "Bearer tok");
    return { ok: true, json: async () => ({ reviews: api[m[1]] || [] }) };
  }
  sent.push({ url, body: JSON.parse(init.body) });
  return { ok: true, status: 204 };
};
sent.length = 0;
assert.deepEqual(await checkReviews({ ...renv, SEEN: undefined }), { skipped: true });
let res = await checkReviews(renv);
assert.equal(res.first, true);
assert.equal(sent.length, 0, "first run only records existing reviews");
api["com.txclabs.photobooth"].push(review("gp:2"));
api["vn.txclabs.nokia"] = [review("gp:3")];
res = await checkReviews(renv);
assert.equal(res.sent, 2);
assert.deepEqual(sent.map(x => x.url), ["https://discord.test/domi", env.DISCORD_WEBHOOK]);
res = await checkReviews(renv);
assert.equal(res.sent, 0, "the same review is never posted twice");
assert.equal(sent.length, 2);

// --- Android vitals: crash / ANR alerts ---
const row = (day, users, crash, anr) => ({ startTime: { year: 2026, month: 12, day }, metrics: [
  { metric: "distinctUsers", decimalValue: { value: String(users) } },
  ...(crash == null ? [] : [{ metric: "userPerceivedCrashRate7dUserWeighted", decimalValue: { value: String(crash) } }]),
  ...(anr == null ? [] : [{ metric: "userPerceivedAnrRate7dUserWeighted", decimalValue: { value: String(anr) } }]) ] });
assert.deepEqual(latestRate([row(1, 50, 0.01), row(2, 60, 0.02), row(3, 60, null)], "userPerceivedCrashRate7dUserWeighted"), { rate: 0.02, users: 60, date: "2026-12-02" });
assert.equal(latestRate([], "x"), null);
assert.match(formatVitals("com.txclabs.photobooth", VITALS[0], { rate: 0.0182, users: 300, date: "2026-12-20" }), /Domi.*crash 7 ngày là \*\*1\.82%\*\*.*1\.09%.*2026-12-20.*vitals/s);

const vit = { "com.txclabs.photobooth": { crash: [row(18, 300, 0.02), row(19, 300, 0.02)], anr: [row(19, 300, null, 0.001)] },
              "vn.txclabs.nokia": { crash: [row(19, 10, 0.5)], anr: [row(19, 500, null, 0.01)] } }; // 10 users: ignored; ANR over limit
globalThis.fetch = async (url, init = {}) => {
  if (url === "https://oauth2.googleapis.com/token") return { ok: true, json: async () => ({ access_token: "tok" }) };
  const m = url.match(/apps\/([^/]+)\/(crash|anr)RateMetricSet:query/);
  if (m) {
    assert.equal(init.headers.Authorization, "Bearer tok");
    return { ok: true, json: async () => ({ rows: (vit[m[1]] || {})[m[2]] || [] }) };
  }
  sent.push({ url, body: JSON.parse(init.body) });
  return { ok: true, status: 204 };
};
sent.length = 0;
const noon = new Date("2026-12-23T12:00:00Z");
assert.deepEqual(await checkVitals({ ...renv, SEEN: undefined }, noon), { skipped: true });
assert.deepEqual(await checkVitals(renv, new Date("2026-12-23T01:00:00Z")), { skipped: true }, "too early: data not refreshed yet");
res = await checkVitals(renv, noon);
assert.equal(res.sent, 2);
assert.deepEqual(sent.map(x => x.url), ["https://discord.test/domi", env.DISCORD_WEBHOOK]);
assert.match(sent[0].body.content, /Domi.*crash/s);
assert.match(sent[1].body.content, /Java Pocket.*ANR/s);
assert.deepEqual(await checkVitals(renv, noon), { skipped: true }, "once a day");
assert.equal(sent.length, 2);
kv.delete("vit:day");
assert.equal((await checkVitals(renv, new Date("2026-12-24T12:00:00Z"))).sent, 0, "same data day is not reported again");

console.log("play-notify worker: OK (" + Object.keys(APPS).length + " apps)");

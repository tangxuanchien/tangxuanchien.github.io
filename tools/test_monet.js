// Tests for monet/calc.js with synthetic data.  Run: node tools/test_monet.js
const assert = require("assert");
const C = require("../monet/calc.js");

const today = C.toDay("20261205");
assert.deepStrictEqual(C.dayParts(today), { year: 2026, month: 12, day: 5 });
assert.deepStrictEqual(C.dayParts(C.monthStart(today, 1)), { year: 2026, month: 11, day: 1 });
assert.strictEqual(C.todayIn("America/Los_Angeles", new Date("2026-12-05T03:00:00Z")), today - 1);
assert.deepStrictEqual(C.ranges("7", today), { cur: [today - 7, today - 1], prev: [today - 14, today - 8] });

// API response shape
const parsed = C.parseReport([{ header: {} }, { row: { dimensionValues: { DATE: { value: "20261204" } },
  metricValues: { ESTIMATED_EARNINGS: { microsValue: "1500000" }, AD_REQUESTS: { integerValue: "200" }, MATCHED_REQUESTS: { integerValue: "100" }, IMPRESSIONS: { integerValue: "50" } } } }, { footer: {} }]);
assert.strictEqual(parsed.length, 1);
assert.deepStrictEqual([parsed[0].earn, parsed[0].req, parsed[0].clicks, parsed[0].day], [1.5, 200, 0, today - 1]);
const a = C.agg(parsed);
assert.deepStrictEqual([a.match, a.show, a.ecpm], [0.5, 0.5, 30]);

// decomposition adds up exactly
const mk = (req, match, show, ecpm) => { const matched = req * match, impr = matched * show; return C.agg([{ earn: impr * ecpm / 1000, req, matched, impr, clicks: 0 }]); };
const prev = mk(3700, 0.757, 0.393, 3), cur = mk(2600, 0.741, 0.478, 2.61);
const parts = C.decompose(cur, prev);
assert(Math.abs(parts.reduce((s, p) => s + p.value, 0) - (cur.earn - prev.earn)) < 1e-9);
assert(parts[0].value < 0 && parts[2].value > 0);
assert(C.decompose(cur, cur).every(p => p.value === 0));
assert.strictEqual(C.decompose(mk(0, 0, 0, 0), prev), null);

// unit health: each unit is [req, match, show, ecpm] per day, as baseline (days -21..-8) and last week
const spec = {
  healthy: ["interstitial", [60, .9, .6, 5], [60, .9, .6, 5]],
  hidden: ["interstitial", [40, .9, .6, 5], [40, .9, .18, 5]],
  dead: ["native", [50, .8, .5, 2], [50, .8, 0, 0]],
  cheap: ["rewarded", [30, .9, .6, 6], [30, .9, .6, 3]],
  tiny: ["native", [2, .8, .5, 2], [2, .8, .5, 2]],
  gone: ["banner", [40, .9, .9, .3], null],
};
const rows = [], units = new Map();
for (const [id, [format, base, week]] of Object.entries(spec)) {
  units.set(id, { name: id, appId: "app", format });
  for (let d = 21; d >= 1; d--) {
    const v = d > 7 ? base : week;
    if (!v) continue;
    const [req, match, show, ecpm] = v, matched = req * match, impr = matched * show;
    rows.push({ day: today - d, dims: { AD_UNIT: { value: id } }, req, matched, impr, earn: impr * ecpm / 1000, clicks: 0 });
  }
}
const h = Object.fromEntries(C.unitHealth(rows, units, today).map(u => [u.id, u]));
assert.strictEqual(h.healthy.level, "ok");
assert.strictEqual(h.hidden.issues[0].type, "show");
assert.strictEqual(h.hidden.level, "hi");
assert(Math.abs(h.hidden.lost - h.hidden.week.earn * (0.6 / 0.18 - 1)) < 1e-9);
assert.strictEqual(h.dead.issues[0].type, "zero");
assert(h.dead.lost > 0);
assert.strictEqual(h.cheap.issues[0].type, "ecpm");
assert(Math.abs(h.cheap.lost - h.cheap.week.impr * 3 / 1000) < 1e-9);
assert.strictEqual(h.tiny.level, "nodata");
assert.strictEqual(h.gone.issues[0].type, "stopped");

// versions and countries
const v = (ver, req, show) => ({ dims: { APP: { value: "app" }, APP_VERSION_NAME: { value: ver } }, req, matched: req * .8, impr: req * .8 * show, earn: req * .8 * show * .002, clicks: 0 });
const vt = C.versionTable([v("1.10.0", 400, .2), v("1.9.0", 200, .6)], []);
assert.deepStrictEqual(vt.map(x => [x.version, x.status, x.newest]), [["1.10.0", "worse", true], ["1.9.0", "ok", false]]);
assert.strictEqual(C.versionTable([v("1.0", 50, .5)], [])[0].status, "nodata");
const c = (code, req, ecpm) => ({ dims: { COUNTRY: { value: code } }, req, matched: req, impr: req, earn: req * ecpm / 1000, clicks: 0 });
const ct = C.countryTable([c("US", 200, 10), c("ID", 800, .5), c("A", 3, 1), c("B", 2, 1), c("C", 1, 1), c("D", 1, 1)], [c("US", 600, 10), c("ID", 400, .5)]);
assert.strictEqual(ct.length, 6);
assert.strictEqual(ct[0].status, "cheapUp");
assert.strictEqual(ct[1].status, "shareDown");
assert.strictEqual(ct[5].code, "");

console.log("monet calc: OK");

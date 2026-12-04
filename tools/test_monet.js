// Tests for monet/calc.js with synthetic data.  Run: node tools/test_monet.js
const assert = require("assert");
const C = require("../monet/calc.js");

const today = C.toDay("20261205");
assert.deepStrictEqual(C.dayParts(today), { year: 2026, month: 12, day: 5 });
assert.deepStrictEqual(C.dayParts(C.monthStart(today, 1)), { year: 2026, month: 11, day: 1 });
assert.strictEqual(C.todayIn("America/Los_Angeles", new Date("2026-12-05T03:00:00Z")), today - 1);
const week = C.PRESETS[3][1](today);
assert.deepStrictEqual(week, [today - 7, today - 1]);
assert.deepStrictEqual(C.compareRange(week, 0), [today - 14, today - 8]);
assert.deepStrictEqual(C.compareRange(week, 1), [today - 372, today - 366]);
assert.deepStrictEqual(C.healthWindow([today, today], today), week);
assert.deepStrictEqual(C.healthWindow([today - 30, today - 1], today), [today - 30, today - 1]);
assert.strictEqual(C.fromParts(2026, 12, 5), today);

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
const h = Object.fromEntries(C.unitHealth(rows, units, week, { ...C.DEFAULTS, minReq: 100 }).map(u => [u.id, u]));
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
assert.strictEqual(C.versionTable([v("1.0", 40, .5)], [])[0].status, "nodata");
const c = (code, req, ecpm) => ({ dims: { COUNTRY: { value: code } }, req, matched: req, impr: req, earn: req * ecpm / 1000, clicks: 0 });
const ct = C.countryTable([c("US", 200, 10), c("ID", 800, .5), c("A", 3, 1), c("B", 2, 1), c("C", 1, 1), c("D", 1, 1)], [c("US", 600, 10), c("ID", 400, .5)]);
assert.strictEqual(ct.length, 6);
assert.strictEqual(ct[0].status, "cheapUp");
assert.strictEqual(ct[1].status, "shareDown");
assert.strictEqual(ct[5].code, "");

// two identical weeks in one 14-day window lose the same per week as one
const long = rows.concat(rows.filter(r => r.day >= today - 7).map(r => ({ ...r, day: r.day - 7 }))).filter((r, i) => !(i < rows.length && r.day >= today - 14 && r.day < today - 7));
const h14 = Object.fromEntries(C.unitHealth(long.concat(rows.filter(r => r.day >= today - 21 && r.day < today - 14).map(r => ({ ...r, day: r.day - 7 }))), units, [today - 14, today - 1]).map(u => [u.id, u]));
assert(Math.abs(h14.hidden.lost - h.hidden.lost) < 1e-9);

// fix follow-up
const unit = (day, show) => ({ day, dims: { AD_UNIT: { value: "u" } }, req: 100, matched: 80, impr: 80 * show, earn: 80 * show * .005, clicks: 0 });
const fx = []; for (let d = today - 20; d < today; d++) fx.push(unit(d, d > today - 10 ? .6 : .3));
assert.strictEqual(C.fixResult(fx, "u", today - 10, today).status, "better");
assert.strictEqual(C.fixResult(fx, "u", today - 3, today).status, "wait");
assert.strictEqual(C.fixResult(fx, "other", today - 10, today).status, "nodata");

// releases
const rv = (day, ver) => ({ day, dims: { APP: { value: "app" }, APP_VERSION_NAME: { value: ver } }, req: 30, matched: 24, impr: 12, earn: .02, clicks: 0 });
const rel = []; for (let d = today - 20; d < today; d++) { rel.push(rv(d, "1.0")); if (d >= today - 5) rel.push(rv(d, "1.1")); }
assert.deepStrictEqual(C.releases(rel, today - 7, today - 1).map(r => [r.version, r.prev, r.day]), [["1.1", "1.0", today - 5]]);
assert.strictEqual(C.releases(rel, today - 20, today - 6).length, 0);

// goal
const g = C.goalState([unit(today - 1, .5), unit(today - 40, .5)], today, 15);
assert.deepStrictEqual([g.month, g.left], [12, 27]);
assert(Math.abs(g.need - (15 - g.done) / 27) < 1e-9);

// Firebase
const ga = C.parseGa({ dimensionHeaders: [{ name: "date" }], metricHeaders: [{ name: "activeUsers" }, { name: "newUsers" }], rows: [{ dimensionValues: [{ value: "20261204" }], metricValues: [{ value: "14" }, { value: "7" }] }] });
const us = C.userStats(ga, [{ activeUsers: 10, userEngagementDuration: 600 }], week);
assert.deepStrictEqual([us.dau, us.newUsers, us.engagement, us.byDay.get(today - 1)], [2, 7, 60, 14]);
const coh = [{ cohort: "d1", cohortNthDay: "0000", cohortActiveUsers: 10, cohortTotalUsers: 10 }, { cohort: "d1", cohortNthDay: "0001", cohortActiveUsers: 3, cohortTotalUsers: 10 }];
assert.deepStrictEqual([C.retention(coh, "d1", 1), C.retention(coh, "d1", 7), C.retention(coh, "d7", 7)], [.3, 0, null]);
assert.strictEqual(C.usersVerdict([{ id: "a", req: 70, reqPrev: 100, dau: 7, dauPrev: 10 }]).kind, "users");
assert.deepStrictEqual(C.usersVerdict([{ id: "a", req: 70, reqPrev: 100, dau: 10, dauPrev: 10 }]), { kind: "calls", apps: ["a"] });

console.log("monet calc: OK");

/* Pure calculations for /monet. No DOM, no network. Tested by tools/test_monet.js. */
(function (root) {
  "use strict";
  const DAY = 864e5;
  const toDay = s => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)) / DAY;
  const dayParts = n => { const d = new Date(n * DAY); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }; };
  const todayIn = (tz, now = new Date()) => {
    const s = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    return toDay(s.replace(/-/g, ""));
  };
  const monthStart = (n, back = 0) => { const p = dayParts(n); return Date.UTC(p.year, p.month - 1 - back, 1) / DAY; };

  function parseReport(json) {
    return (json || []).filter(m => m.row).map(({ row }) => {
      const d = row.dimensionValues || {}, m = row.metricValues || {};
      const num = k => { const v = m[k] || {}; return Number(v.integerValue ?? v.microsValue ?? v.doubleValue ?? 0); };
      return {
        dims: d, day: d.DATE ? toDay(d.DATE.value) : null,
        earn: num("ESTIMATED_EARNINGS") / 1e6, req: num("AD_REQUESTS"), matched: num("MATCHED_REQUESTS"),
        impr: num("IMPRESSIONS"), clicks: num("CLICKS"),
      };
    });
  }

  function agg(rows) {
    const a = { earn: 0, req: 0, matched: 0, impr: 0, clicks: 0 };
    for (const r of rows) for (const k in a) a[k] += r[k];
    return ratios(a);
  }
  function ratios(a) {
    a.match = a.req ? a.matched / a.req : null;
    a.show = a.matched ? a.impr / a.matched : null;
    a.ecpm = a.impr ? a.earn / a.impr * 1000 : null;
    a.ctr = a.impr ? a.clicks / a.impr : null;
    return a;
  }
  const between = (rows, from, to) => rows.filter(r => r.day >= from && r.day <= to);
  const groupBy = (rows, key) => {
    const m = new Map();
    for (const r of rows) { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
    return m;
  };

  const fromParts = (y, m, d) => Date.UTC(y, m - 1, d) / DAY;

  /* Date picker presets, as in AdMob. "Past N days" excludes today. */
  const PRESETS = [["Tuỳ chỉnh", null], ["Đầu ngày tới giờ", t => [t, t]], ["Hôm qua", t => [t - 1, t - 1]], ["7 ngày qua", t => [t - 7, t - 1]],
    ["30 ngày qua", t => [t - 30, t - 1]], ["Đầu tháng tới giờ", t => [monthStart(t), t]], ["Tháng trước", t => [monthStart(t, 1), monthStart(t) - 1]],
    ["Từ trước đến nay", t => [t - 729, t]]];
  /** mode: 0 previous period, 1 same dates a year earlier, 2 custom */
  function compareRange([from, to], mode, custom) {
    if (mode === 2 && custom) return custom;
    if (mode === 1) return [from - 365, to - 365];
    const n = to - from + 1;
    return [from - n, from - 1];
  }
  /* Health is judged on the chosen days; a range shorter than a week uses the 7 full days ending with it. */
  function healthWindow([from, to], today) {
    const end = Math.min(to, today - 1);
    return end - from >= 6 ? [from, end] : [end - 6, end];
  }

  /* earnings = requests × match × show × eCPM/1000. LMDI split: parts add up exactly to the change. */
  function decompose(cur, prev) {
    const keys = ["req", "match", "show", "ecpm"];
    if (!(cur.earn > 0 && prev.earn > 0) || keys.some(k => !(cur[k] > 0 && prev[k] > 0))) return null;
    const delta = cur.earn - prev.earn, lr = Math.log(cur.earn / prev.earn);
    const mean = Math.abs(lr) < 1e-9 ? cur.earn : delta / lr;
    return keys.map(k => ({ key: k, from: prev[k], to: cur[k], value: mean * Math.log(cur[k] / prev[k]) }));
  }

  const median = v => { const s = [...v].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
  /* Median of daily values over the baseline days that have enough volume; null under 3 days. */
  function baseline(rows) {
    const days = [...groupBy(rows, r => r.day).values()].map(agg);
    const pick = (k, ok) => { const v = days.filter(ok).map(d => d[k]); return v.length >= 3 ? median(v) : null; };
    return {
      match: pick("match", d => d.req >= 10), show: pick("show", d => d.matched >= 10),
      ecpm: pick("ecpm", d => d.impr >= 3), total: agg(rows),
    };
  }

  const DEFAULTS = { match: 80, show: 50, ecpm: 30, ctr: 5, minReq: 50 };

  /**
   * Health of every ad unit: the days from..to against the 14 days before them. th.minReq and money "lost" are per week.
   * rows: DATE+AD_UNIT rows. units: Map id -> {name, appId, format}.
   * Returns [{id, ...meta, week, issues[], lost, level: "hi"|"mid"|"ok"|"nodata"}]
   */
  function unitHealth(rows, units, [from, to], th = DEFAULTS) {
    const weeks = (to - from + 1) / 7, minReq = th.minReq * weeks;
    const weekRows = between(rows, from, to), baseRows = between(rows, from - 14, from - 1);
    const total = agg(weekRows).earn / weeks;
    const recent = between(rows, from - 14, to);
    const out = [];
    for (const [id, meta] of units) {
      const mine = r => r.dims.AD_UNIT.value === id;
      const week = agg(weekRows.filter(mine)), base = baseline(baseRows.filter(mine));
      if (!week.req && !base.total.req) continue;
      const fmt = agg(recent.filter(r => r.dims.AD_UNIT.value !== id && (units.get(r.dims.AD_UNIT.value) || {}).format === meta.format));
      const last3 = agg(between(rows, to - 2, to).filter(mine));
      const issues = [];
      const target = (k, cur) => [base[k], fmt[k]].find(v => v != null && v > cur) ?? null;

      if (!week.req && base.total.req >= minReq) {
        issues.push({ type: "stopped", severe: true, lost: base.total.earn / 2, value: 0, normal: base.total.req / 2 });
      } else if (last3.req >= th.minReq && last3.earn === 0) {
        const perReq = base.total.earn > 0 ? base.total.earn / base.total.req : (fmt.req ? fmt.earn / fmt.req : 0);
        issues.push({ type: "zero", severe: true, lost: perReq ? perReq * last3.req * 7 / 3 : null, value: last3.req });
      } else if (week.req >= minReq) {
        const low = (k, floor, rel) => {
          const cur = week[k];
          if (cur == null) return;
          const dropped = base[k] != null && cur < base[k] * (1 - rel);
          if (!(cur < floor / 100 || dropped)) return;
          const t = target(k, cur);
          let lost = null;
          if (t != null) {
            if (cur > 0) lost = week.earn * (t / cur - 1) / weeks;
            else { const e = base.ecpm ?? fmt.ecpm; if (e != null) lost = week.matched * t * e / 1000 / weeks; }
          }
          issues.push({ type: k, severe: k === "show" && cur < floor / 200, lost, value: cur, normal: t, floor: floor / 100 });
        };
        low("match", th.match, 0.2);
        low("show", th.show, 0.3);
        if (week.ecpm != null && base.ecpm != null && week.impr >= 20 && week.ecpm < base.ecpm * (1 - th.ecpm / 100))
          issues.push({ type: "ecpm", severe: false, lost: week.impr * (base.ecpm - week.ecpm) / 1000 / weeks, value: week.ecpm, normal: base.ecpm });
        if (meta.format === "banner" && week.impr >= minReq && week.ctr > th.ctr / 100)
          issues.push({ type: "ctr", severe: false, lost: null, value: week.ctr, floor: th.ctr / 100 });
      }
      issues.sort((a, b) => (b.lost || 0) - (a.lost || 0));
      /* causes overlap, so the unit's missing money is the largest one, not the sum */
      const lost = issues.reduce((m, i) => (i.lost != null && (m == null || i.lost > m) ? i.lost : m), null);
      let level = "ok";
      if (issues.length) level = issues.some(i => i.severe) || (total > 0 && lost >= 0.2 * total) ? "hi" : "mid";
      else if (week.req < minReq) level = "nodata";
      out.push({ id, ...meta, week, issues, lost, level });
    }
    const rank = { hi: 0, mid: 1, ok: 2, nodata: 3 };
    return out.sort((a, b) => (b.lost || 0) - (a.lost || 0) || rank[a.level] - rank[b.level] || b.week.req - a.week.req);
  }

  const cmpVersion = (a, b) => b.localeCompare(a, undefined, { numeric: true });

  /** cur/prev: APP+APP_VERSION_NAME rows for the two periods. */
  function versionTable(cur, prev, th = DEFAULTS) {
    const key = r => r.dims.APP.value + "\u0001" + ((r.dims.APP_VERSION_NAME || {}).value || "?");
    const c = groupBy(cur, key), p = groupBy(prev, key), both = groupBy(cur.concat(prev), key);
    const out = [];
    for (const [appId, rows] of groupBy(cur, r => r.dims.APP.value)) {
      const versions = [...groupBy(rows, key).keys()].map(k => k.split("\u0001")[1]).sort(cmpVersion);
      const known = [...groupBy(cur.concat(prev).filter(r => r.dims.APP.value === appId), key).keys()]
        .map(k => k.split("\u0001")[1]).sort(cmpVersion);
      for (const v of versions.slice(0, 3)) {
        const k = appId + "\u0001" + v, now = agg(c.get(k) || []);
        let status = "ok";
        const older = known[known.indexOf(v) + 1];
        if (now.req < th.minReq) status = "nodata";
        else if (known.length === 1) status = "single";
        else if (v === known[0] && older) {
          const a = agg(both.get(k)), b = agg(both.get(appId + "\u0001" + older));
          const worse = (m, rel) => a[m] != null && b[m] != null && a[m] < b[m] * (1 - rel);
          if (b.req >= th.minReq && (worse("show", 0.3) || worse("match", 0.2) || worse("ecpm", th.ecpm / 100))) status = "worse";
        }
        out.push({ appId, version: v, newest: v === known[0] && known.length > 1, now, before: agg(p.get(k) || []), status });
      }
    }
    return out.sort((a, b) => (b.status === "worse") - (a.status === "worse") || b.now.req - a.now.req);
  }

  /** cur/prev: COUNTRY rows. Top countries by requests, the rest folded into "". */
  function countryTable(cur, prev, th = DEFAULTS, top = 5) {
    const code = r => r.dims.COUNTRY.value;
    const c = groupBy(cur, code), all = agg(cur), allPrev = agg(prev);
    const lead = [...c.keys()].sort((a, b) => agg(c.get(b)).req - agg(c.get(a)).req).slice(0, top);
    const line = (id, test) => {
      const now = agg(cur.filter(test)), before = agg(prev.filter(test));
      const share = all.req ? now.req / all.req : 0;
      const shift = allPrev.req ? share - before.req / allPrev.req : null;
      let status = "ok";
      if (now.req < th.minReq) status = "nodata";
      else if (now.ecpm != null && before.ecpm != null && now.ecpm < before.ecpm * (1 - th.ecpm / 100)) status = "ecpmDown";
      else if (shift != null && shift <= -0.05) status = "shareDown";
      else if (shift != null && shift >= 0.05 && now.ecpm != null && now.ecpm < all.ecpm / 2) status = "cheapUp";
      return { code: id, now, before, share, shift, status };
    };
    const out = lead.map(id => line(id, r => code(r) === id));
    if (c.size > lead.length) out.push(line("", r => !lead.includes(code(r))));
    return out;
  }

  /* "Marked as fixed": the 7 days after the fix day against the 7 before it. */
  function fixResult(rows, unitId, day, today, th = DEFAULTS) {
    if (day + 7 > today - 1) return { status: "wait" };
    const mine = rows.filter(r => r.dims.AD_UNIT.value === unitId);
    const before = agg(between(mine, day - 7, day - 1)), after = agg(between(mine, day + 1, day + 7));
    if (before.req < th.minReq || after.req < th.minReq) return { status: "nodata", before, after };
    const diff = after.earn - before.earn, step = Math.max(0.01, before.earn * 0.1);
    return { status: diff > step ? "better" : diff < -step ? "worse" : "same", before, after, diff };
  }

  /* A release day is the first day AdMob sees a version, if the app already had older versions a week into the data.
     rows: DATE+APP+APP_VERSION_NAME. Returns releases inside from..to. */
  function releases(rows, from, to) {
    const out = [];
    for (const [appId, mine] of groupBy(rows, r => r.dims.APP.value)) {
      const first = Math.min(...mine.map(r => r.day));
      const byVersion = groupBy(mine, r => (r.dims.APP_VERSION_NAME || {}).value || "");
      for (const [version, vr] of byVersion) {
        if (!version || agg(vr).req < 20) continue;
        const day = Math.min(...vr.map(r => r.day));
        if (day < from || day > to || day < first + 3) continue;
        const older = [...byVersion].filter(([v, r]) => v && cmpVersion(v, version) > 0 && r.some(x => x.day < day));
        if (!older.length) continue;
        const prev = older.map(([v]) => v).sort(cmpVersion)[0];
        out.push({ appId, version, day, prev, now: agg(vr.filter(r => r.day <= to)), before: agg(byVersion.get(prev).filter(r => r.day < day)) });
      }
    }
    return out.sort((a, b) => a.day - b.day);
  }

  /* Monthly goal: what each remaining day must bring, next to what the last 7 full days brought. No forecast. */
  function goalState(rows, today, goal) {
    const p = dayParts(today), days = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
    const done = agg(between(rows, monthStart(today), today)).earn, left = days - p.day + 1;
    return { month: p.month, done, left, need: Math.max(goal - done, 0) / left, avg: agg(between(rows, today - 7, today - 1)).earn / 7,
      share: goal > 0 ? done / goal : null };
  }

  /* ---------- Firebase Analytics (GA4 Data API) ---------- */
  function parseGa(json) {
    const dims = (json.dimensionHeaders || []).map(h => h.name), mets = (json.metricHeaders || []).map(h => h.name);
    return (json.rows || []).map(r => {
      const o = {};
      dims.forEach((n, i) => o[n] = r.dimensionValues[i].value);
      mets.forEach((n, i) => o[n] = Number(r.metricValues[i].value));
      return o;
    });
  }
  /** daily: rows {date, activeUsers, newUsers}; total: one row {activeUsers, userEngagementDuration} */
  function userStats(daily, total, [from, to]) {
    const days = to - from + 1, byDay = new Map(daily.map(r => [toDay(r.date), r.activeUsers]));
    const sum = k => daily.reduce((s, r) => s + (r[k] || 0), 0);
    const t = total[0] || {};
    return { dau: sum("activeUsers") / days, userDays: sum("activeUsers"), newUsers: sum("newUsers"), byDay,
      engagement: t.activeUsers ? t.userEngagementDuration / t.activeUsers : null };
  }
  function retention(rows, cohort, nth) {
    const r = rows.find(x => x.cohort === cohort && Number(x.cohortNthDay) === nth);
    if (r) return r.cohortTotalUsers ? r.cohortActiveUsers / r.cohortTotalUsers : null;
    const any = rows.find(x => x.cohort === cohort);
    return any && any.cohortTotalUsers ? 0 : null;
  }
  /* Did requests fall because users fell? apps: [{id, req, reqPrev, dau, dauPrev}] (only apps with Analytics). */
  function usersVerdict(apps) {
    const sum = k => apps.reduce((s, a) => s + a[k], 0);
    const req = sum("req"), reqPrev = sum("reqPrev"), dau = sum("dau"), dauPrev = sum("dauPrev");
    if (!reqPrev || !dauPrev) return { kind: "nodata", apps: [] };
    const dr = req / reqPrev - 1, du = dau / dauPrev - 1;
    const odd = apps.filter(a => a.reqPrev && a.dauPrev && a.dau / a.dauPrev - 1 > -0.1 &&
      (a.req / a.dau) / (a.reqPrev / a.dauPrev) - 1 < -0.2).map(a => a.id);
    return { kind: dr > -0.1 ? "steady" : du <= dr * 2 / 3 ? "users" : "calls", apps: odd };
  }

  const api = { DEFAULTS, PRESETS, toDay, dayParts, fromParts, todayIn, monthStart, parseReport, agg, between, groupBy, compareRange, healthWindow,
    decompose, unitHealth, versionTable, countryTable, fixResult, releases, goalState, parseGa, userStats, retention, usersVerdict };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MonetCalc = api;
})(this);

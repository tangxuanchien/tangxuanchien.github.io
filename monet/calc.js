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

  /** mode: "7" | "1" (today vs yesterday) | "30". "Past N days" excludes today, like AdMob. */
  function ranges(mode, today) {
    if (mode === "1") return { cur: [today, today], prev: [today - 1, today - 1] };
    const n = +mode;
    return { cur: [today - n, today - 1], prev: [today - 2 * n, today - n - 1] };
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

  const DEFAULTS = { match: 80, show: 50, ecpm: 30, ctr: 5, minReq: 100 };

  /**
   * Health of every ad unit: last 7 full days against the 14 days before them.
   * rows: DATE+AD_UNIT rows. units: Map id -> {name, appId, format}.
   * Returns [{id, ...meta, week, issues[], lost, level: "hi"|"mid"|"ok"|"nodata"}]
   */
  function unitHealth(rows, units, today, th = DEFAULTS) {
    const weekRows = between(rows, today - 7, today - 1), baseRows = between(rows, today - 21, today - 8);
    const total = agg(weekRows).earn;
    const recent = between(rows, today - 21, today - 1);
    const out = [];
    for (const [id, meta] of units) {
      const mine = r => r.dims.AD_UNIT.value === id;
      const week = agg(weekRows.filter(mine)), base = baseline(baseRows.filter(mine));
      if (!week.req && !base.total.req) continue;
      const fmt = agg(recent.filter(r => r.dims.AD_UNIT.value !== id && (units.get(r.dims.AD_UNIT.value) || {}).format === meta.format));
      const last3 = agg(between(rows, today - 3, today - 1).filter(mine));
      const issues = [];
      const target = (k, cur) => [base[k], fmt[k]].find(v => v != null && v > cur) ?? null;

      if (!week.req && base.total.req >= th.minReq) {
        issues.push({ type: "stopped", severe: true, lost: base.total.earn / 2, value: 0, normal: base.total.req / 2 });
      } else if (last3.req >= th.minReq && last3.earn === 0) {
        const perReq = base.total.earn > 0 ? base.total.earn / base.total.req : (fmt.req ? fmt.earn / fmt.req : 0);
        issues.push({ type: "zero", severe: true, lost: perReq ? perReq * last3.req * 7 / 3 : null, value: last3.req });
      } else if (week.req >= th.minReq) {
        const low = (k, floor, rel) => {
          const cur = week[k];
          if (cur == null) return;
          const dropped = base[k] != null && cur < base[k] * (1 - rel);
          if (!(cur < floor / 100 || dropped)) return;
          const t = target(k, cur);
          let lost = null;
          if (t != null) {
            if (cur > 0) lost = week.earn * (t / cur - 1);
            else { const e = base.ecpm ?? fmt.ecpm; if (e != null) lost = week.matched * t * e / 1000; }
          }
          issues.push({ type: k, severe: k === "show" && cur < floor / 200, lost, value: cur, normal: t, floor: floor / 100 });
        };
        low("match", th.match, 0.2);
        low("show", th.show, 0.3);
        if (week.ecpm != null && base.ecpm != null && week.impr >= 20 && week.ecpm < base.ecpm * (1 - th.ecpm / 100))
          issues.push({ type: "ecpm", severe: false, lost: week.impr * (base.ecpm - week.ecpm) / 1000, value: week.ecpm, normal: base.ecpm });
        if (meta.format === "banner" && week.impr >= th.minReq && week.ctr > th.ctr / 100)
          issues.push({ type: "ctr", severe: false, lost: null, value: week.ctr, floor: th.ctr / 100 });
      }
      issues.sort((a, b) => (b.lost || 0) - (a.lost || 0));
      /* causes overlap, so the unit's missing money is the largest one, not the sum */
      const lost = issues.reduce((m, i) => (i.lost != null && (m == null || i.lost > m) ? i.lost : m), null);
      let level = "ok";
      if (issues.length) level = issues.some(i => i.severe) || (total > 0 && lost >= 0.2 * total) ? "hi" : "mid";
      else if (week.req < th.minReq) level = "nodata";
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

  const api = { DEFAULTS, toDay, dayParts, todayIn, monthStart, parseReport, agg, between, groupBy, ranges, decompose, unitHealth, versionTable, countryTable };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MonetCalc = api;
})(this);

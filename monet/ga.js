/* Firebase Analytics (GA4) for the apps AdMob knows, matched by Android package name. */
(function () {
  "use strict";
  const C = window.MonetCalc;
  const ADMIN = "https://analyticsadmin.googleapis.com/v1beta/";
  const DATA = "https://analyticsdata.googleapis.com/v1beta/";
  const iso = n => new Date(n * 864e5).toISOString().slice(0, 10);

  /* package -> {property, stream} over every property the signed-in user can read */
  async function streams(call, packages) {
    const properties = [];
    let page = "";
    do {
      const j = await call(`${ADMIN}accountSummaries?pageSize=200${page ? "&pageToken=" + encodeURIComponent(page) : ""}`);
      for (const a of j.accountSummaries || []) for (const p of a.propertySummaries || []) properties.push(p.property);
      page = j.nextPageToken;
    } while (page);
    const found = new Map(), wanted = new Set(packages);
    for (const property of properties) {
      if (found.size === wanted.size) break;
      const j = await call(`${ADMIN}${property}/dataStreams?pageSize=200`);
      for (const s of j.dataStreams || []) {
        const pkg = (s.androidAppStreamData || {}).packageName;
        if (wanted.has(pkg)) found.set(pkg, { property, stream: s.name.split("/").pop() });
      }
    }
    return found;
  }

  const run = async (call, s, body) => C.parseGa(await call(`${DATA}${s.property}:runReport`, {
    ...body, limit: 100000, dimensionFilter: { filter: { fieldName: "streamId", stringFilter: { value: s.stream } } },
  }));
  const metrics = (...names) => names.map(name => ({ name }));

  async function period(call, s, range) {
    const dateRanges = [{ startDate: iso(range[0]), endDate: iso(range[1]) }];
    const [daily, total] = await Promise.all([
      run(call, s, { dateRanges, dimensions: [{ name: "date" }], metrics: metrics("activeUsers", "newUsers") }),
      run(call, s, { dateRanges, metrics: metrics("activeUsers", "userEngagementDuration") }),
    ]);
    return C.userStats(daily, total, range);
  }

  /* The days whose users can be asked about day N: the chosen ones, moved back when they are too recent. */
  function cohortDays([from, to], today, n) {
    const end = Math.min(to, today - 1 - n);
    return end >= from ? [from, end] : [end - 6, end];
  }
  async function cohorts(call, s, range, today) {
    const cohort = (name, n) => { const [a, b] = cohortDays(range, today, n); return { name, dimension: "firstSessionDate", dateRange: { startDate: iso(a), endDate: iso(b) } }; };
    const rows = await run(call, s, {
      dimensions: [{ name: "cohort" }, { name: "cohortNthDay" }], metrics: metrics("cohortActiveUsers", "cohortTotalUsers"),
      cohortSpec: { cohorts: [cohort("d1", 1), cohort("d7", 7)], cohortsRange: { granularity: "DAILY", endOffset: 7 } },
    });
    return { d1: C.retention(rows, "d1", 1), d7: C.retention(rows, "d7", 7) };
  }

  /* apps: [{id, pkg}] -> Map id -> {cur, prev, d1, d7, retentionError} or {error} */
  async function load(call, apps, range, prev, today) {
    const found = await streams(call, apps.map(a => a.pkg).filter(Boolean));
    const out = new Map();
    await Promise.all(apps.filter(a => found.has(a.pkg)).map(async a => {
      const s = found.get(a.pkg);
      try {
        const [cur, before, kept] = await Promise.all([
          period(call, s, range), prev ? period(call, s, prev) : null,
          cohorts(call, s, range, today).catch(e => { if (e.status === 401) throw e; return { d1: null, d7: null, retentionError: e.message }; }),
        ]);
        out.set(a.id, { cur, prev: before, ...kept });
      } catch (e) {
        if (e.status === 401) throw e;
        out.set(a.id, { error: e.message });
      }
    }));
    return out;
  }

  window.MonetGa = { load, cohortDays };
})();

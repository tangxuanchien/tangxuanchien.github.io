/* /monet: reads the signed-in user's AdMob and Analytics data from the browser. Nothing is sent anywhere else. */
(function () {
  "use strict";
  const C = window.MonetCalc, P = window.MonetPicker;
  const API = "https://admob.googleapis.com/v1/";
  const SCOPE = "https://www.googleapis.com/auth/admob.readonly";
  const GA_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
  const KEY = "monet-token2";
  const METRICS = ["ESTIMATED_EARNINGS", "AD_REQUESTS", "MATCHED_REQUESTS", "IMPRESSIONS", "CLICKS"];
  const FORMATS = { banner: "Banner", interstitial: "Xen kẽ", native: "Native", rewarded: "Có thưởng", rewarded_interstitial: "Xen kẽ có thưởng", app_open: "Mở ứng dụng" };
  const COLORS = ["#1a73e8", "#e8710a", "#188038", "#a142f4", "#c5221f", "#007b83", "#b06000", "#5f6368"];
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { return null; } };
  /* kept in this browser only: thresholds, monthly goal, "marked as fixed" notes */
  const local = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };

  let token = null, granted = false, tokenClient = null, data = null, extra = null, appFilter = "", tab = 0, seq = 0, picked = null;
  /* thresholds saved by the first version carry over, except the minimum requests, which now means "per week" */
  const { minReq: _, ...oldTh } = local("monet-th") || {};
  const th = { ...C.DEFAULTS, ...(local("monet-th2") || oldTh) };
  const savedFixes = local("monet-fixes");
  const fixes = Array.isArray(savedFixes) ? savedFixes : [];

  /* ---------- formatting ---------- */
  const nf = (v, d = 2) => v.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
  const money = v => v == null ? "—" : nf(v) + " US$";
  const count = v => v >= 1000 ? nf(v / 1000, 1) + " N" : nf(v, 0);
  const one = v => nf(v, 1);
  const pct = (v, d = 1) => v == null ? "—" : nf(v * 100, d) + "%";
  const sign = v => v > 0 ? "+" : v < 0 ? "-" : "";
  function delta(cur, prev, fmt) {
    if (cur == null || prev == null) return "";
    const d = cur - prev;
    const rel = prev ? ` (${sign(d)}${nf(Math.abs(d / prev) * 100)}%)` : "";
    return `<span class="${d < 0 ? "down" : d > 0 ? "up" : "sub"}">${sign(d)}${fmt(Math.abs(d))}${rel}</span>`;
  }
  const bad = (text, isBad) => isBad ? `<span class="bad">${text}</span>` : text;
  const chip = (cls, text) => `<span class="chip ${cls}">${text}</span>`;
  const table = (id, head, rows, empty = "Chưa có dữ liệu trong khoảng này.") => {
    $(id).innerHTML = "<tr>" + head.map(h => `<th>${h}</th>`).join("") + "</tr>" +
      (rows.length ? rows.map(r => "<tr>" + r.map(c => `<td>${c}</td>`).join("") + "</tr>").join("")
        : `<tr><td colspan="${head.length}" class="sub">${empty}</td></tr>`);
  };
  const message = (id, text) => { $(id).innerHTML = `<tr><td class="sub">${esc(text)}</td></tr>`; };
  const dayText = n => { const p = C.dayParts(n); return `${p.day}/${p.month}`; };
  const isoDay = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const days = ([a, b]) => b - a + 1;

  /* ---------- API ---------- */
  async function call(path, body) {
    const r = await fetch(path.startsWith("https://") ? path : API + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const e = new Error((j && (j.error || (j[0] || {}).error) || {}).message || "HTTP " + r.status);
      e.status = r.status;
      throw e;
    }
    return j;
  }
  async function list(path, field) {
    const out = [];
    let page = "";
    do {
      const j = await call(`${path}?pageSize=1000${page ? "&pageToken=" + encodeURIComponent(page) : ""}`);
      out.push(...(j[field] || []));
      page = j.nextPageToken;
    } while (page);
    return out;
  }
  const report = async (account, [from, to], dimensions) => C.parseReport(await call(`${account}/networkReport:generate`, {
    reportSpec: { dateRange: { startDate: C.dayParts(from), endDate: C.dayParts(to) }, dimensions, metrics: METRICS, localizationSettings: { currencyCode: "USD" } },
  }));
  /* a part of the page that may fail on its own; only an expired session stops everything */
  const optional = async work => {
    try { return await work(); } catch (e) { if (e.status === 401) throw e; return { error: e.message }; }
  };

  async function loadAccount() {
    const account = (await list("accounts", "account"))[0];
    if (!account) throw new Error("Gmail này không có tài khoản AdMob.");
    const name = account.name;
    const [apps, adUnits, site] = await Promise.all([
      list(name + "/apps", "apps"), list(name + "/adUnits", "adUnits"),
      fetch("apps.json").then(r => r.ok ? r.json() : {}).catch(() => ({})),
    ]);
    const appMap = new Map(apps.map(a => {
      const linked = a.linkedAppInfo || {}, info = site[linked.appStoreId] || {};
      const label = info.short || linked.displayName || (a.manualAppInfo || {}).displayName || a.appId;
      return [a.appId, { name: label, pkg: a.platform === "IOS" ? null : linked.appStoreId, platform: a.platform === "IOS" ? "iOS" : "Android", icon: info.icon }];
    }));
    const units = new Map(adUnits.map(u => [u.adUnitId, { name: u.displayName, appId: u.appId, format: String(u.adFormat || "").toLowerCase() }]));
    return { name, today: C.todayIn(account.reportingTimeZone || "America/Los_Angeles"), apps: appMap, units, rows: [], from: Infinity };
  }

  /* Everything that depends on the chosen days. d.rows (DATE+AD_UNIT up to today) only grows backwards. */
  async function loadRange(d) {
    const { cur, prev } = P.get(), t = d.today, health = C.healthWindow(cur, t);
    const daily = ["DATE", "AD_UNIT"];
    const from = Math.min(C.monthStart(t, 1), t - 60, cur[0] - 14, health[0] - 14, ...fixes.map(f => f.day - 7).filter(x => x > t - 730));
    if (from < d.from) {
      const rows = await report(d.name, [from, t], daily);
      d.rows = rows; d.from = from;
      for (const r of rows) {
        const id = r.dims.AD_UNIT.value;
        if (!d.units.has(id)) d.units.set(id, { name: r.dims.AD_UNIT.displayLabel || id, appId: (r.dims.APP || {}).value, format: "" });
      }
    }
    const two = dims => optional(async () => {
      const [a, b] = await Promise.all([report(d.name, cur, dims), prev ? report(d.name, prev, dims) : []]);
      return { cur: a, prev: b };
    });
    const [prevRows, version, country, release, ga] = await Promise.all([
      !prev ? [] : prev[0] >= d.from && prev[1] <= t ? C.between(d.rows, ...prev) : report(d.name, prev, daily),
      two(["APP", "APP_VERSION_NAME"]), two(["COUNTRY"]),
      optional(() => report(d.name, [cur[0] - 14, cur[1]], ["DATE", "APP", "APP_VERSION_NAME"])),
      optional(async () => {
        if (!granted) throw new Error("Bạn chưa cấp quyền đọc Analytics. Đăng xuất rồi đăng nhập lại và chọn đủ quyền.");
        return { apps: await window.MonetGa.load(call, [...d.apps].map(([id, a]) => ({ id, pkg: a.pkg })), cur, prev, t) };
      }),
    ]);
    return { cur, prev, health, prevRows, version, country, release, ga };
  }

  async function refresh(full) {
    if (!full && !data) return;
    const my = ++seq;
    setBusy(true);
    try {
      let d = data;
      if (full || !d) {
        d = await loadAccount();
        if (my !== seq) return;
        P.init(d.today, () => refresh(false));
      }
      const e = await loadRange(d);
      if (my !== seq) return;
      data = d; extra = e;
      $("upd").textContent = "Cập nhật " + new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
      showError("");
      render();
    } catch (e) {
      if (my !== seq) return;
      if (e.status === 401) return signOut("Phiên đăng nhập đã hết hạn.");
      if (!data) return signOut("Không đọc được AdMob: " + e.message);
      showError("Không đọc được AdMob: " + e.message);
    } finally {
      if (my === seq) setBusy(false);
    }
  }

  /* ---------- home ---------- */
  const appName = id => (data.apps.get(id) || {}).name || id || "?";
  function appCell(id) {
    const a = data.apps.get(id) || { name: id, platform: "" };
    const icon = a.icon ? `<img class="ic" src="${esc(a.icon)}" alt="">` : '<span class="ic"></span>';
    return `<div class="app">${icon}<div>${esc(a.name)}<span class="sub">${a.platform}</span></div></div>`;
  }

  function spark(cur, prev) {
    const max = Math.max(...cur, ...prev, 1e-9);
    const pts = v => v.map((y, i) => `${(v.length > 1 ? i / (v.length - 1) : .5) * 66 + 2},${(34 - y / max * 32).toFixed(1)}`).join(" ");
    return `<svg viewBox="0 0 70 36" fill="none" stroke-width="1.5" aria-hidden="true"><polyline stroke="#c6dafc" points="${pts(prev)}"/><polyline stroke="#1967d2" points="${pts(cur)}"/></svg>`;
  }
  const series = (rows, [a, b], k) => Array.from({ length: b - a + 1 }, (_, i) => C.agg(C.between(rows, a + i, a + i))[k] || 0);
  /* charts need more than one point: a single day draws the 7 days ending with it, without comparison */
  function chartRange() {
    const single = days(extra.cur) === 1;
    return { cur: single ? [extra.cur[1] - 6, extra.cur[1]] : extra.cur, prev: single ? null : extra.prev };
  }

  function renderTop() {
    const t = data.today, m0 = C.monthStart(t), m1 = C.monthStart(t, 1);
    const sum = (a, b) => C.agg(C.between(data.rows, a, b)).earn;
    $("earn").innerHTML = [["Đầu ngày tới giờ", sum(t, t)], ["Hôm qua", sum(t - 1, t - 1)], ["Đầu tháng tới giờ", sum(m0, t)], ["Tháng trước", sum(m1, m0 - 1)]]
      .map(([l, v]) => `<div><small>${l}</small><span class="num">${money(v)}</span></div>`).join("");
    renderGoal();

    const cur = C.agg(C.between(data.rows, ...extra.cur)), prev = extra.prev ? C.agg(extra.prevRows) : null;
    const chart = chartRange();
    $("metrics").innerHTML = [["Thu nhập ước tính", "earn", money], ["Yêu cầu", "req", count], ["Hiển thị", "impr", count],
      ["Tỷ lệ so khớp", "match", v => pct(v, 2)], ["eCPM", "ecpm", money], ["Tỷ lệ hiển thị", "show", v => pct(v, 2)]]
      .map(([l, k, f]) => `<div><span class="lbl">${l}</span><div class="row"><div><span class="num">${cur[k] == null ? "—" : f(cur[k])}</span>${prev ? delta(cur[k], prev[k], f) : ""}</div>${spark(series(data.rows, chart.cur, k), chart.prev ? series(extra.prevRows, chart.prev, k) : [])}</div></div>`).join("");
    renderWhy(cur, prev);
    renderDaily();
  }

  function renderGoal() {
    const goal = Number(local("monet-goal"));
    const g = C.goalState(data.rows, data.today, goal);
    $("gl").textContent = `Mục tiêu tháng ${g.month}: ${nf(g.done)} /`;
    if (document.activeElement !== $("goal")) $("goal").value = goal > 0 ? String(goal).replace(".", ",") : "";
    $("gp").textContent = goal > 0 ? nf(g.share * 100, 0) + "%" : "";
    $("gb").style.width = goal > 0 ? Math.min(g.share * 100, 100) + "%" : "0";
    $("gt").textContent = !(goal > 0) ? "Nhập mục tiêu để theo dõi."
      : g.need ? `Còn ${g.left} ngày, cần ${money(g.need)}/ngày. 7 ngày qua trung bình ${money(g.avg)}/ngày.` : "Đã đạt mục tiêu.";
  }

  function renderWhy(cur, prev) {
    $("fx").innerHTML = "";
    if (!prev) {
      $("whyh").textContent = "Vì sao thu nhập thay đổi";
      $("verdict").textContent = "Bật “So sánh” ở ô chọn ngày để tách nguyên nhân.";
      return;
    }
    const d = cur.earn - prev.earn;
    const moved = Math.abs(d) >= .005 ? sign(d) : "";
    $("whyh").textContent = "Vì sao thu nhập thay đổi: " + moved + money(Math.abs(d)) + (prev.earn && moved ? ` (${moved}${nf(Math.abs(d / prev.earn) * 100)}%)` : "");
    const parts = C.decompose(cur, prev);
    if (!parts) {
      $("verdict").textContent = "Chưa đủ dữ liệu để tách nguyên nhân: một trong hai kỳ không có thu nhập hoặc không có lượt hiển thị.";
      return;
    }
    const NAME = { req: "Yêu cầu", match: "Tỷ lệ so khớp", show: "Tỷ lệ hiển thị", ecpm: "eCPM" };
    const WHY = {
      req: ["ít yêu cầu quảng cáo hơn (ít người dùng hoặc ít lượt gọi)", "nhiều yêu cầu quảng cáo hơn"],
      match: ["tỷ lệ so khớp thấp hơn", "tỷ lệ so khớp cao hơn"], show: ["tỷ lệ hiển thị thấp hơn", "tỷ lệ hiển thị cao hơn"], ecpm: ["eCPM thấp hơn", "eCPM cao hơn"],
    };
    const val = { req: count, match: v => pct(v), show: v => pct(v), ecpm: money };
    parts.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const dir = d < 0 ? -1 : 1, phrase = p => WHY[p.key][p.value < 0 ? 0 : 1];
    const same = parts.filter(p => p.value * dir > 0);
    const against = parts.filter(p => p.value * dir < 0 && Math.abs(p.value) >= Math.abs(d) * .2);
    let html = "Thu nhập gần như không đổi.";
    if (Math.abs(d) >= .005 && same.length) {
      html = `<b>Chủ yếu do ${phrase(same[0])}.</b>`;
      if (same[1] && Math.abs(same[1].value) >= Math.abs(d) * .2) html += ` Góp phần phụ: ${phrase(same[1])}.`;
      if (against.length) html += ` Bù lại một phần: ${against.map(phrase).join(", ")}.`;
    }
    $("verdict").innerHTML = html;
    const max = Math.max(...parts.map(p => Math.abs(p.value)), 1e-9);
    $("fx").innerHTML = parts.map(p => {
      const w = Math.abs(p.value) / max * 45, neg = p.value < 0, tiny = Math.abs(p.value) < .005;
      return `<div class="fx"><span>${NAME[p.key]}</span><span class="sub">${val[p.key](p.from)} → ${val[p.key](p.to)}</span><div class="bar"><i style="width:${w}%;left:${neg ? 50 - w : 50}%;background:${neg ? "#c5221f" : "#188038"}"></i></div><b class="${tiny ? "sub" : neg ? "down" : "up"}">${tiny ? "" : sign(p.value)}${money(Math.abs(p.value))}</b></div>`;
    }).join("");
  }

  function renderDaily() {
    const chart = chartRange(), [a, b] = chart.cur, n = b - a + 1;
    const now = series(data.rows, chart.cur, "earn"), old = chart.prev ? series(extra.prevRows, chart.prev, "earn").slice(0, n) : null;
    const max = Math.max(...now, ...(old || []), 0.01) * 1.15;
    const X = i => 40 + i * (540 / Math.max(n - 1, 1)), Y = v => 150 - v / max * 120;

    const marks = [];
    if (!extra.release.error) for (const r of C.releases(extra.release, a, b)) {
      const compared = r.now.show != null && r.before.show != null;
      marks.push({ day: r.day, kind: "rel", title: `${appName(r.appId)} có bản ${r.version}`,
        text: compared ? `Tỷ lệ hiển thị bản mới ${pct(r.now.show)}, bản ${r.prev} là ${pct(r.before.show)}.` : "Chưa đủ dữ liệu để so với bản trước." });
    }
    for (const f of fixes) if (f.day >= a && f.day <= b) marks.push({ day: f.day, kind: "fixp", title: "Đã sửa " + f.name, text: f.text ? "Ghi chú: " + f.text : "" });
    marks.sort((x, y) => x.day - y.day);
    /* events of the same day share one numbered pin */
    const pinDays = [...new Set(marks.map(m => m.day))], pin = m => pinDays.indexOf(m.day) + 1;
    const color = m => m.kind === "rel" ? "#a142f4" : "#188038";
    const line = (v, c) => `<polyline fill="none" stroke="${c}" stroke-width="2" points="${v.map((y, i) => X(i).toFixed(1) + "," + Y(y).toFixed(1)).join(" ")}"/>`;
    const every = Math.ceil(n / 7);
    $("tl").innerHTML = [0, 1, 2, 3].map(k => { const v = max * k / 3; return `<line x1="34" x2="596" y1="${Y(v)}" y2="${Y(v)}" stroke="#e8eaed"/><text x="0" y="${Y(v) + 4}">${nf(v)}</text>`; }).join("") +
      pinDays.map(d => marks.find(m => m.day === d)).map(m => `<line x1="${X(m.day - a)}" x2="${X(m.day - a)}" y1="22" y2="150" stroke="${color(m)}" stroke-dasharray="4 3"/><circle cx="${X(m.day - a)}" cy="14" r="9" fill="${color(m)}"/><text x="${X(m.day - a)}" y="18" text-anchor="middle" style="fill:#fff">${pin(m)}</text>`).join("") +
      (old ? line(old, "#c6dafc") : "") + line(now, "#1967d2") +
      now.map((_, i) => i % every ? "" : `<text x="${X(i)}" y="172" text-anchor="middle">${dayText(a + i)}</text>`).join("");
    $("tlg").innerHTML = `<span><i style="background:#1967d2"></i>${dayText(a)} – ${dayText(b)}</span>` +
      (old ? `<span><i style="background:#c6dafc"></i>Kỳ so sánh</span>` : "") +
      '<span><i style="background:#a142f4"></i>Bản app mới</span><span><i style="background:#188038"></i>Đã sửa</span>';
    $("marks").innerHTML = marks.map(m => `<div class="mark"><span class="pin ${m.kind}">${pin(m)}</span><div><b>${dayText(m.day)} · ${esc(m.title)}</b><div class="sub">${esc(m.text)}</div></div></div>`).join("") +
      (extra.release.error ? `<div class="empty">Không đọc được ngày ra bản mới: ${esc(extra.release.error)}</div>` : "");
  }

  /* ---------- warnings, apps, ad units ---------- */
  const LEVEL = { hi: ["hi", "Nghiêm trọng"], mid: ["mid", "Chú ý"], ok: ["ok", "Ổn"], nodata: ["nd", "Chưa đủ dữ liệu"] };
  function issueText(i) {
    const normal = f => i.normal != null ? `, mức so sánh ${f(i.normal)}` : "";
    switch (i.type) {
      case "stopped": return [`Không còn yêu cầu nào trong những ngày đang xét, trước đó khoảng ${count(i.normal)} mỗi tuần.`, "Kiểm tra đơn vị còn được gọi trong bản app đang phát hành không, và công tắc quảng cáo trên Remote Config."];
      case "zero": return [`${count(i.value)} yêu cầu trong 3 ngày nhưng 0 US$.`, "Kiểm tra ID ad unit trong app và trạng thái app trên AdMob."];
      case "match": return [`Tỷ lệ so khớp ${pct(i.value)} (sàn ${pct(i.floor, 0)})${normal(pct)}.`, "Xem mediation, quốc gia người dùng và app-ads.txt."];
      case "show": return [`Tỷ lệ hiển thị ${pct(i.value)} (sàn ${pct(i.floor, 0)})${normal(pct)}.`, "Quảng cáo tải rồi mà ít khi hiện: xem chỗ gọi show và thời điểm preload."];
      case "ecpm": return [`eCPM ${money(i.value)}${normal(money)}.`, "Xem giá sàn và phân bổ quốc gia."];
      default: return [`CTR banner ${pct(i.value)} (ngưỡng ${pct(i.floor, 0)}).`, "Nguy cơ bấm nhầm, trái chính sách: xem vị trí đặt banner."];
    }
  }
  function warnCard(u, withFix) {
    const [text, fix] = issueText(u.issues[0]);
    const more = u.issues.slice(1).map(i => `<p>${issueText(i)[0]}</p>`).join("");
    const noted = fixes.some(f => f.unit === u.id && f.day >= data.today - 7);
    const mark = !withFix ? "" : noted ? '<span class="sub">Đã ghi, đang theo dõi ở bảng bên dưới.</span>'
      : `<button class="act">Đánh dấu đã sửa</button><form class="note2" data-unit="${esc(u.id)}" data-name="${esc(appName(u.appId) + " · " + u.name)}"><input type="date" name="day" max="${isoDay(data.today)}" value="${isoDay(data.today)}" required aria-label="Ngày sửa"><input name="text" maxlength="200" placeholder="Bạn đã làm gì?" aria-label="Ghi chú"><button class="btn">Lưu</button></form>`;
    return `<div class="warn">${chip(...LEVEL[u.level])}<div><p><b>${esc(appName(u.appId))} · ${esc(u.name)}</b></p><p>${text}</p>${more}<p class="fix">${fix}</p>${mark}</div><div class="money">${u.lost >= .005 ? `<span class="num">+${money(u.lost)}</span><span class="sub">mỗi tuần</span><br>` : ""}<a class="link" href="#units" data-app="${esc(u.appId)}">Xem</a></div></div>`;
  }

  const unitHealth = () => C.unitHealth(data.rows, data.units, extra.health, th);

  function renderHealth() {
    const health = unitHealth();
    const warn = health.filter(u => u.issues.length);
    const total = warn.reduce((s, u) => s + (u.lost || 0), 0);
    $("count").textContent = warn.length ? `${warn.length} đơn vị quảng cáo cần xử lý` : "";
    $("warnh").textContent = $("warnh2").textContent = total >= .005 ? `Cần xử lý: đang thiếu khoảng ${money(total)}/tuần` : "Cần xử lý";
    const none = '<div class="empty">Không có đơn vị nào dưới ngưỡng trong số đơn vị đủ dữ liệu.</div>';
    $("wl").innerHTML = warn.map(u => warnCard(u, true)).join("") || none;
    $("wltop").innerHTML = warn.slice(0, 3).map(u => warnCard(u, false)).join("") || none;
    const judged = `${dayText(extra.health[0])} – ${dayText(extra.health[1])}`;
    $("wnote").textContent = `Xét các ngày ${judged}, xếp theo số tiền ước tính thiếu so với trung vị 14 ngày trước đó của chính đơn vị.`;
    $("unith").textContent = `Đơn vị quảng cáo (${judged})`;
    renderApps(health);
    renderUnits(health);
    renderFixes();
  }

  const gaApp = id => extra.ga.error ? null : extra.ga.apps.get(id);

  function renderApps(health) {
    const byApp = rows => C.groupBy(rows, x => (x.dims.APP || {}).value || (data.units.get(x.dims.AD_UNIT.value) || {}).appId);
    const cur = byApp(C.between(data.rows, ...extra.cur)), prev = byApp(extra.prevRows);
    const cmp = (c, p, f) => extra.prev ? delta(c, p, f) : "";
    const apps = [...new Set([...cur.keys(), ...prev.keys()])].map(id => ({ id, c: C.agg(cur.get(id) || []), p: C.agg(prev.get(id) || []) }))
      .filter(a => a.c.req || a.p.req).sort((a, b) => b.c.earn - a.c.earn || b.c.req - a.c.req);
    table("at", ["Ứng dụng", "Thu nhập ước tính", "Yêu cầu", "Hiển thị", "Tỷ lệ so khớp", "eCPM", "Tình trạng"], apps.map(({ id, c, p }) => {
      const mine = health.filter(u => u.appId === id);
      const hi = mine.filter(u => u.level === "hi").length, mid = mine.filter(u => u.level === "mid").length;
      const state = hi ? chip("hi", hi + " nghiêm trọng") : mid ? chip("mid", mid + " chú ý") : mine.some(u => u.level === "ok") ? chip("ok", "Ổn") : chip("nd", "Chưa đủ dữ liệu");
      return [appCell(id), money(c.earn) + cmp(c.earn, p.earn, money), count(c.req) + cmp(c.req, p.req, count), count(c.impr) + cmp(c.impr, p.impr, count),
        bad(pct(c.match), c.match != null && c.match < th.match / 100), money(c.ecpm), state];
    }));
    renderUsers(apps);
  }

  function renderUsers(apps) {
    $("uhint").hidden = true;
    if (extra.ga.error) return message("ur", "Không đọc được Firebase Analytics: " + extra.ga.error);
    const known = [];
    table("ur", ["Ứng dụng", "Người dùng mới", "Người dùng hoạt động TB/ngày", "Yêu cầu", "Yêu cầu/người/ngày"], apps.map(({ id, c, p }) => {
      const g = gaApp(id), requests = count(c.req) + (extra.prev ? delta(c.req, p.req, count) : "");
      if (!g || g.error) return [appCell(id), "—", "—", requests, `<span class="sub">${g ? esc(g.error) : "Chưa gắn Analytics"}</span>`];
      const per = g.cur.userDays ? c.req / g.cur.userDays : null, was = g.prev && g.prev.userDays ? p.req / g.prev.userDays : null;
      if (g.prev) known.push({ id, req: c.req / days(extra.cur), reqPrev: p.req / days(extra.prev), dau: g.cur.dau, dauPrev: g.prev.dau });
      return [appCell(id), count(g.cur.newUsers) + (g.prev ? delta(g.cur.newUsers, g.prev.newUsers, count) : ""), one(g.cur.dau) + (g.prev ? delta(g.cur.dau, g.prev.dau, one) : ""),
        requests, (per == null ? "—" : one(per)) + (was != null && per != null ? delta(per, was, one) : "")];
    }));
    const v = C.usersVerdict(known);
    if (v.kind === "nodata") return;
    const names = v.apps.map(id => esc(appName(id))).join(", ");
    $("uhint").hidden = false;
    $("uhint").innerHTML = (v.kind === "users" ? "<b>Yêu cầu giảm chủ yếu do ít người dùng.</b>"
      : v.kind === "calls" ? "<b>Yêu cầu giảm nhiều hơn số người dùng.</b> Nên xem lại chỗ gọi quảng cáo." : "<b>Yêu cầu không giảm đáng kể.</b>") +
      (names ? ` Riêng ${names}: người dùng gần như giữ nguyên mà yêu cầu mỗi người giảm, nên xem lại chỗ gọi quảng cáo.` : "");
  }

  function renderUnits(health = unitHealth()) {
    const ids = [...new Set(health.map(u => u.appId))];
    if (!ids.includes(appFilter)) appFilter = "";
    $("ft").innerHTML = [["", "Tất cả ứng dụng"], ...ids.map(id => [id, appName(id)])]
      .map(([id, n]) => `<button data-app="${esc(id)}" class="${id === appFilter ? "on" : ""}">${esc(n)}</button>`).join("");
    table("ut", ["Đơn vị quảng cáo", "Định dạng", "Thu nhập", "Yêu cầu", "Tỷ lệ so khớp", "Tỷ lệ hiển thị", "CTR", "eCPM", "Thiếu/tuần", "Tình trạng"],
      health.filter(u => !appFilter || u.appId === appFilter).map(u => {
        const w = u.week, has = t => u.issues.some(i => i.type === t);
        return [`${esc(u.name)}<span class="sub">${esc(appName(u.appId))}</span>`, FORMATS[u.format] || esc(u.format || "—"), bad(money(w.earn), has("zero")), count(w.req),
          bad(pct(w.match), has("match")), bad(pct(w.show), has("show")), bad(pct(w.ctr), has("ctr")), bad(money(w.ecpm), has("ecpm")), u.lost >= .005 ? money(u.lost) : "—", chip(...LEVEL[u.level])];
      }));
  }

  function renderFixes() {
    const STATE = { wait: ["nd", "Chờ đủ 7 ngày"], nodata: ["nd", "Chưa đủ dữ liệu"], better: ["ok", "Có hiệu quả"], same: ["mid", "Chưa thay đổi"], worse: ["hi", "Kém hơn"] };
    table("fxt", ["Đơn vị quảng cáo", "Ngày sửa", "Đã làm gì", "Tỷ lệ hiển thị", "Thu nhập 7 ngày", "Chênh lệch", "Kết quả"], fixes.map((f, i) => {
      const r = C.fixResult(data.rows, f.unit, f.day, data.today, th);
      return [esc(f.name), dayText(f.day), esc(f.text || "—"), r.before ? `${pct(r.before.show, 0)} → ${pct(r.after.show, 0)}` : "—",
        r.before ? `${nf(r.before.earn)} → ${money(r.after.earn)}` : "—", r.diff == null ? "—" : sign(r.diff) + money(Math.abs(r.diff)),
        chip(...STATE[r.status]) + `<button class="del" data-del="${i}">Xoá</button>`];
    }), "Chưa có ghi chú nào. Bấm “Đánh dấu đã sửa” ở một cảnh báo.");
  }

  /* ---------- versions and countries ---------- */
  function renderBreakdown() {
    [...$("bs").children].forEach((b, i) => b.className = i === tab ? "on" : "");
    const src = tab ? extra.country : extra.version;
    if (src.error) return message("bt", "AdMob không trả được báo cáo này: " + src.error);
    const scaled = { ...th, minReq: Math.max(th.minReq * days(extra.cur) / 7, 1) };
    const cmp = (c, p) => extra.prev ? delta(c, p, money) : "";
    const nd = chip("nd", "Chưa đủ dữ liệu"), ok = chip("ok", "Ổn");
    if (!tab) {
      const state = { ok, nodata: nd, single: chip("ok", "Chỉ có 1 bản"), worse: chip("hi", "Tệ hơn bản trước") };
      table("bt", ["Phiên bản", "Yêu cầu", "Tỷ lệ so khớp", "Tỷ lệ hiển thị", "eCPM", "Thu nhập", "Tình trạng"], C.versionTable(src.cur, src.prev, scaled).map(v =>
        [`${esc(v.version || "?")}${v.newest ? " (mới)" : ""}<span class="sub">${esc(appName(v.appId))}</span>`, count(v.now.req), pct(v.now.match), bad(pct(v.now.show), v.status === "worse"), money(v.now.ecpm), money(v.now.earn) + cmp(v.now.earn, v.before.earn), state[v.status]]));
    } else {
      const names = new Intl.DisplayNames(["vi"], { type: "region" });
      const country = c => { if (!c) return "Khác"; try { return names.of(c); } catch { return c; } };
      const state = { ok, nodata: nd, ecpmDown: chip("mid", "eCPM giảm"), shareDown: chip("mid", "Ít người dùng hơn"), cheapUp: chip("mid", "eCPM thấp, tăng tỷ trọng") };
      const points = s => !extra.prev || s == null || Math.abs(s) < .0005 ? "" : `<span class="${s < 0 ? "down" : "up"}">${sign(s)}${nf(Math.abs(s) * 100, 1)} điểm</span>`;
      table("bt", ["Quốc gia", "Yêu cầu", "Tỷ trọng yêu cầu", "Tỷ lệ so khớp", "eCPM", "Thu nhập", "Tình trạng"], C.countryTable(src.cur, src.prev, scaled).map(c =>
        [esc(country(c.code)), count(c.now.req), pct(c.share) + points(c.shift), pct(c.now.match), money(c.now.ecpm), money(c.now.earn) + cmp(c.now.earn, c.before.earn), state[c.status]]));
    }
  }

  /* ---------- products side by side ---------- */
  function renderProduct() {
    $("pick").innerHTML = $("lg").innerHTML = $("ch").innerHTML = $("pnote").textContent = "";
    if (extra.ga.error) return message("pt", "Không đọc được Firebase Analytics: " + extra.ga.error);
    const rows = C.between(data.rows, ...extra.cur);
    const ofApp = id => rows.filter(r => (r.dims.APP || {}).value === id);
    const all = [...data.apps.keys()].map(id => ({ id, g: gaApp(id), ad: C.agg(ofApp(id)) })).filter(a => a.ad.req || (a.g && !a.g.error))
      .sort((a, b) => b.ad.earn - a.ad.earn);
    const usable = all.filter(a => a.g && !a.g.error);
    if (!picked || !usable.some(a => picked.has(a.id))) picked = new Set(usable.slice(0, 4).map(a => a.id));
    $("pick").innerHTML = all.map(a => a.g && !a.g.error ? `<button data-id="${esc(a.id)}" class="${picked.has(a.id) ? "on" : ""}">${esc(appName(a.id))}</button>`
      : `<button disabled title="${esc(a.g ? a.g.error : "Không tìm thấy luồng dữ liệu Android trùng tên gói")}">${esc(appName(a.id))} (${a.g ? "lỗi Analytics" : "chưa gắn Analytics"})</button>`).join("");
    const shown = usable.filter(a => picked.has(a.id));
    if (!shown.length) return message("pt", "Chưa có app nào gắn Firebase Analytics mà Gmail này xem được.");
    const time = s => s == null ? "—" : `${Math.floor(Math.round(s) / 60)}m ${String(Math.round(s) % 60).padStart(2, "0")}s`;
    const arpdau = a => a.g.cur.userDays ? a.ad.earn / a.g.cur.userDays : null;
    const MET = [["Người dùng hoạt động TB/ngày", a => a.g.cur.dau, one], ["Người dùng mới", a => a.g.cur.newUsers, count],
      ["Thời gian tương tác/người", a => a.g.cur.engagement, time], ["Giữ chân ngày 1", a => a.g.d1, v => pct(v, 0)], ["Giữ chân ngày 7", a => a.g.d7, v => pct(v, 0)],
      ["Thu nhập quảng cáo", a => a.ad.earn, money], ["ARPDAU", arpdau, v => v == null ? "—" : nf(v, 4) + " US$"],
      ["Hiển thị QC/người/ngày", a => a.g.cur.userDays ? a.ad.impr / a.g.cur.userDays : null, v => nf(v, 2), true]];
    table("pt", ["Chỉ số", ...shown.map(a => esc(appName(a.id)))], MET.map(([label, get, f, neutral]) => {
      const v = shown.map(get), best = Math.max(...v.filter(x => x != null));
      return [label, ...v.map(x => x == null ? "—" : !neutral && shown.length > 1 && x === best && x > 0 ? `<span class="best">${f(x)}</span>` : f(x))];
    }));
    const cohort = n => window.MonetGa.cohortDays(extra.cur, data.today, n).map(dayText).join(" – ");
    const failed = shown.find(a => a.g.retentionError);
    $("pnote").textContent = "Người dùng, giữ chân và thời gian tương tác lấy từ Firebase Analytics (GA4); thu nhập và lượt hiển thị lấy từ AdMob. " +
      `Giữ chân ngày 1 tính trên người dùng mới ${cohort(1)}, ngày 7 trên người dùng mới ${cohort(7)}.` + (failed ? " Không đọc được giữ chân: " + failed.g.retentionError : "");

    const [a, b] = extra.cur;
    if (a === b) { $("lg").innerHTML = '<span class="sub">Chọn từ 2 ngày trở lên để xem biểu đồ.</span>'; return; }
    const n = b - a + 1;
    const lines = shown.map(s => { const mine = ofApp(s.id); return Array.from({ length: n }, (_, i) => { const u = s.g.cur.byDay.get(a + i); return u ? C.agg(C.between(mine, a + i, a + i)).earn / u : 0; }); });
    const max = Math.max(...lines.flat(), 1e-6);
    $("ch").innerHTML = [45, 90, 135].map(y => `<line x1="0" x2="600" y1="${y}" y2="${y}" stroke="#e8eaed"/>`).join("") +
      lines.map((v, k) => `<polyline fill="none" stroke="${COLORS[k % COLORS.length]}" stroke-width="2" vector-effect="non-scaling-stroke" points="${v.map((y, i) => `${(6 + i * 588 / (n - 1)).toFixed(1)},${(170 - y / max * 155).toFixed(1)}`).join(" ")}"/>`).join("");
    $("lg").innerHTML = shown.map((s, k) => `<span><i style="background:${COLORS[k % COLORS.length]}"></i>${esc(appName(s.id))}</span>`).join("") +
      `<span class="sub">${dayText(a)} – ${dayText(b)} · cao nhất ${nf(max, 4)} US$</span>`;
  }

  function render() {
    renderTop();
    renderHealth();
    renderBreakdown();
    renderProduct();
  }

  /* ---------- tabs and session ---------- */
  const TITLES = { home: "Trang chủ", warns: "Cảnh báo", apps: "Ứng dụng", units: "Đơn vị quảng cáo", break: "So sánh phiên bản và quốc gia", product: "So sánh sản phẩm", conf: "Ngưỡng cảnh báo" };
  function route() {
    const h = location.hash.slice(1), v = TITLES[h] ? h : "home";
    document.querySelectorAll(".view").forEach(e => e.classList.toggle("on", e.dataset.view === v));
    document.querySelectorAll("nav a").forEach(e => e.classList.toggle("on", e.dataset.v === v));
    $("nav").classList.remove("open");
    $("vt").textContent = TITLES[v];
    $("rbar").hidden = v === "conf";
    P.close();
    scrollTo(0, 0);
  }
  function showError(msg) { $("err").textContent = msg; $("err").hidden = !msg; }
  function setBusy(b) {
    $("ref").disabled = $("rbtn").disabled = b;
    $("ref").textContent = b ? "Đang tải…" : "Làm mới";
  }
  function view(signedIn) {
    $("login").hidden = signedIn;
    for (const id of ["dash", "menu", "upd", "ref", "out"]) $(id).hidden = !signedIn;
  }
  function loginMessage(msg) { $("loginerr").textContent = msg; $("loginerr").hidden = !msg; }
  function signOut(msg = "") {
    seq++; token = data = extra = picked = null; granted = false;
    store(KEY, null);
    for (const id of ["earn", "metrics", "wl", "wltop", "at", "ur", "ut", "bt", "fx", "fxt", "pt", "pick", "marks", "tl", "tlg", "ch", "lg"]) $(id).innerHTML = "";
    $("upd").textContent = $("count").textContent = $("uhint").textContent = $("pnote").textContent = "";
    showError(""); P.close(); setBusy(false); view(false); loginMessage(msg);
  }
  function start(accessToken, expiresIn, analytics) {
    token = accessToken; granted = !!analytics;
    if (expiresIn) store(KEY, JSON.stringify({ t: accessToken, ga: granted, until: Date.now() + (expiresIn - 60) * 1000 }));
    view(true); loginMessage(""); route(); refresh(true);
  }

  window.Monet = {
    start,
    gisReady() {
      if (!window.MONET_CLIENT_ID) return loginMessage("Chưa cấu hình OAuth Client ID trong monet/config.js.");
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: window.MONET_CLIENT_ID, scope: SCOPE + " " + GA_SCOPE,
        callback: r => {
          if (r.error) return loginMessage("Đăng nhập không thành công: " + r.error);
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return loginMessage("Bạn chưa cấp quyền đọc AdMob.");
          start(r.access_token, Number(r.expires_in), google.accounts.oauth2.hasGrantedAllScopes(r, GA_SCOPE));
        },
        error_callback: e => loginMessage("Cửa sổ đăng nhập đã đóng hoặc bị chặn (" + e.type + ")."),
      });
      $("signin").disabled = false;
    },
    gisFailed() { loginMessage("Không tải được thư viện đăng nhập của Google."); },
  };

  $("signin").onclick = () => tokenClient.requestAccessToken();
  $("out").onclick = () => signOut();
  $("ref").onclick = () => refresh(true);
  $("menu").onclick = () => $("nav").classList.toggle("open");
  addEventListener("hashchange", route);
  $("bs").onclick = e => { const b = e.target.closest("button"); if (b && extra) { tab = +b.dataset.i; renderBreakdown(); } };
  for (const id of ["ft", "wl", "wltop"]) $(id).addEventListener("click", e => {
    const el = e.target.closest("[data-app]");
    if (el && extra) { appFilter = el.dataset.app; renderUnits(); }
  });
  $("pick").onclick = e => {
    const b = e.target.closest("button[data-id]");
    if (!b || !picked) return;
    const id = b.dataset.id;
    if (!picked.has(id)) picked.add(id); else if (picked.size > 1) picked.delete(id);
    renderProduct();
  };
  $("wl").addEventListener("click", e => { const b = e.target.closest(".act"); if (b) b.nextElementSibling.classList.toggle("on"); });
  $("wl").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.target, day = Date.parse(f.elements.day.value) / 864e5;
    if (!data || !Number.isInteger(day) || day > data.today) return;
    fixes.unshift({ unit: f.dataset.unit, name: f.dataset.name, day, text: f.elements.text.value.trim() });
    local("monet-fixes", fixes);
    if (day - 7 < data.from) refresh(false); else render();
  });
  $("fxt").onclick = e => {
    const b = e.target.closest("[data-del]");
    if (!b || !extra || !confirm("Xoá ghi chú đã sửa này?")) return;
    fixes.splice(+b.dataset.del, 1);
    local("monet-fixes", fixes);
    render();
  };
  $("goal").oninput = () => {
    const v = Number($("goal").value.replace(",", "."));
    local("monet-goal", v > 0 ? v : 0);
    if (extra) renderGoal();
  };
  for (const k of Object.keys(C.DEFAULTS)) {
    const input = $("t-" + k);
    input.value = th[k];
    input.onchange = () => {
      const v = Number(input.value);
      th[k] = input.value !== "" && v >= 0 ? v : C.DEFAULTS[k];
      input.value = th[k];
      local("monet-th2", th);
      if (extra) render();
    };
  }

  try {
    const saved = JSON.parse(store(KEY) || "null");
    if (saved && saved.until > Date.now()) start(saved.t, 0, saved.ga);
  } catch { /* ignore a broken entry */ }
})();

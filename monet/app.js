/* /monet: reads the signed-in user's AdMob account from the browser. Nothing is sent anywhere else. */
(function () {
  "use strict";
  const C = window.MonetCalc;
  const API = "https://admob.googleapis.com/v1/";
  const SCOPE = "https://www.googleapis.com/auth/admob.readonly";
  const METRICS = ["ESTIMATED_EARNINGS", "AD_REQUESTS", "MATCHED_REQUESTS", "IMPRESSIONS", "CLICKS"];
  const FORMATS = { banner: "Banner", interstitial: "Xen kẽ", native: "Native", rewarded: "Có thưởng", rewarded_interstitial: "Xen kẽ có thưởng", app_open: "Mở ứng dụng" };
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { return null; } };

  let token = null, tokenClient = null, data = null, breakdown = null, appFilter = "", tab = 0, seq = 0;
  let th = { ...C.DEFAULTS };
  try { th = { ...th, ...JSON.parse(localStorage.getItem("monet-th") || "{}") }; } catch { /* keep defaults */ }

  /* ---------- formatting ---------- */
  const nf = (v, d = 2) => v.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
  const money = v => v == null ? "—" : nf(v) + " US$";
  const count = v => v >= 1000 ? nf(v / 1000, 1) + " N" : nf(v, 0);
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

  /* ---------- API ---------- */
  async function call(path, body) {
    const r = await fetch(API + path, {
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

  async function load() {
    const my = ++seq;
    setBusy(true);
    try {
      const account = (await list("accounts", "account"))[0];
      if (!account) throw new Error("Gmail này không có tài khoản AdMob.");
      const name = account.name, today = C.todayIn(account.reportingTimeZone || "America/Los_Angeles");
      const [apps, adUnits, rows, site] = await Promise.all([
        list(name + "/apps", "apps"), list(name + "/adUnits", "adUnits"),
        report(name, [Math.min(C.monthStart(today, 1), today - 60), today], ["DATE", "AD_UNIT"]),
        fetch("apps.json").then(r => r.ok ? r.json() : {}).catch(() => ({})),
      ]);
      const appMap = new Map(apps.map(a => {
        const pkg = (a.linkedAppInfo || {}).appStoreId;
        const label = (site[pkg] || {}).short || (a.linkedAppInfo || {}).displayName || (a.manualAppInfo || {}).displayName || a.appId;
        return [a.appId, { name: label, platform: a.platform === "IOS" ? "iOS" : "Android", icon: (site[pkg] || {}).icon }];
      }));
      const units = new Map(adUnits.map(u => [u.adUnitId, { name: u.displayName, appId: u.appId, format: String(u.adFormat || "").toLowerCase() }]));
      for (const r of rows) {
        const id = r.dims.AD_UNIT.value;
        if (!units.has(id)) units.set(id, { name: r.dims.AD_UNIT.displayLabel || id, appId: (r.dims.APP || {}).value, format: "" });
      }
      if (my !== seq) return;
      data = { name, today, rows, apps: appMap, units };
      await loadBreakdown(my);
      if (my !== seq) return;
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

  async function loadBreakdown(my) {
    const r = C.ranges($("range").value, data.today);
    const two = async dims => {
      try {
        const [cur, prev] = await Promise.all([report(data.name, r.cur, dims), report(data.name, r.prev, dims)]);
        return { cur, prev };
      } catch (e) {
        if (e.status === 401) throw e;
        return { error: e.message };
      }
    };
    const [version, country] = await Promise.all([two(["APP", "APP_VERSION_NAME"]), two(["COUNTRY"])]);
    if (my === seq) breakdown = { version, country };
  }

  /* ---------- rendering ---------- */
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

  function renderTop(r) {
    const sum = (a, b) => C.agg(C.between(data.rows, a, b)).earn;
    const t = data.today, m0 = C.monthStart(t), m1 = C.monthStart(t, 1);
    $("earn").innerHTML = [["Đầu ngày tới giờ", sum(t, t)], ["Hôm qua", sum(t - 1, t - 1)], ["Đầu tháng tới giờ", sum(m0, t)], ["Tháng trước", sum(m1, m0 - 1)]]
      .map(([l, v]) => `<div><small>${l}</small><span class="num">${money(v)}</span></div>`).join("");

    const cur = C.agg(C.between(data.rows, ...r.cur)), prev = C.agg(C.between(data.rows, ...r.prev));
    /* sparklines need more than one point: "today" draws the last 7 days against the 7 before */
    const s = $("range").value === "1" ? { cur: [t - 6, t], prev: [t - 13, t - 7] } : r;
    const series = ([a, b], k) => Array.from({ length: b - a + 1 }, (_, i) => C.agg(C.between(data.rows, a + i, a + i))[k] || 0);
    $("metrics").innerHTML = [["Thu nhập ước tính", "earn", money], ["Yêu cầu", "req", count], ["Hiển thị", "impr", count],
      ["Tỷ lệ so khớp", "match", v => pct(v, 2)], ["eCPM", "ecpm", money], ["Tỷ lệ hiển thị", "show", v => pct(v, 2)]]
      .map(([l, k, f]) => `<div><span class="lbl">${l}</span><div class="row"><div><span class="num">${cur[k] == null ? "—" : f(cur[k])}</span>${delta(cur[k], prev[k], f)}</div>${spark(series(s.cur, k), series(s.prev, k))}</div></div>`).join("");
    renderWhy(cur, prev);
    return { cur, prev };
  }

  function renderWhy(cur, prev) {
    const d = cur.earn - prev.earn;
    $("whyh").textContent = "Vì sao thu nhập thay đổi: " + sign(d) + money(Math.abs(d)) + (prev.earn ? ` (${sign(d)}${nf(Math.abs(d / prev.earn) * 100)}%)` : "");
    const parts = C.decompose(cur, prev);
    if (!parts) {
      $("verdict").textContent = "Chưa đủ dữ liệu để tách nguyên nhân: một trong hai kỳ không có thu nhập hoặc không có lượt hiển thị.";
      $("fx").innerHTML = "";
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
    const same = parts.filter(p => p.value * dir > 0).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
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
      const w = Math.abs(p.value) / max * 45, neg = p.value < 0;
      return `<div class="fx"><span>${NAME[p.key]}</span><span class="sub">${val[p.key](p.from)} → ${val[p.key](p.to)}</span><div class="bar"><i style="width:${w}%;left:${neg ? 50 - w : 50}%;background:${neg ? "#c5221f" : "#188038"}"></i></div><b class="${neg ? "down" : "up"}">${sign(p.value)}${money(Math.abs(p.value))}</b></div>`;
    }).join("");
  }

  const LEVEL = { hi: ["hi", "Nghiêm trọng"], mid: ["mid", "Chú ý"], ok: ["ok", "Ổn"], nodata: ["nd", "Chưa đủ dữ liệu"] };
  function issueText(i) {
    const normal = (f) => i.normal != null ? `, mức so sánh ${f(i.normal)}` : "";
    switch (i.type) {
      case "stopped": return [`Không còn yêu cầu nào trong 7 ngày, trước đó khoảng ${count(i.normal)} mỗi tuần.`, "Kiểm tra đơn vị còn được gọi trong bản app đang phát hành không, và công tắc quảng cáo trên Remote Config."];
      case "zero": return [`${count(i.value)} yêu cầu trong 3 ngày nhưng 0 US$.`, "Kiểm tra ID ad unit trong app và trạng thái app trên AdMob."];
      case "match": return [`Tỷ lệ so khớp ${pct(i.value)} (sàn ${pct(i.floor, 0)})${normal(pct)}.`, "Xem mediation, quốc gia người dùng và app-ads.txt."];
      case "show": return [`Tỷ lệ hiển thị ${pct(i.value)} (sàn ${pct(i.floor, 0)})${normal(pct)}.`, "Quảng cáo tải rồi mà ít khi hiện: xem chỗ gọi show và thời điểm preload."];
      case "ecpm": return [`eCPM ${money(i.value)}${normal(money)}.`, "Xem giá sàn và phân bổ quốc gia."];
      default: return [`CTR banner ${pct(i.value)} (ngưỡng ${pct(i.floor, 0)}).`, "Nguy cơ bấm nhầm, trái chính sách: xem vị trí đặt banner."];
    }
  }

  function renderHealth(period) {
    const health = C.unitHealth(data.rows, data.units, data.today, th);
    const warn = health.filter(u => u.issues.length);
    const total = warn.reduce((s, u) => s + (u.lost || 0), 0);
    $("count").textContent = warn.length ? `${warn.length} đơn vị quảng cáo cần xử lý` : "";
    $("warnh").textContent = total >= .005 ? `Cần xử lý: đang thiếu khoảng ${money(total)}/tuần` : "Cần xử lý";
    $("wl").innerHTML = warn.length ? warn.map(u => {
      const [text, fix] = issueText(u.issues[0]);
      const more = u.issues.slice(1).map(i => `<p>${issueText(i)[0]}</p>`).join("");
      return `<div class="warn">${chip(...LEVEL[u.level])}<div><p><b>${esc(appName(u.appId))} · ${esc(u.name)}</b></p><p>${text}</p>${more}<p class="fix">${fix}</p></div><div class="money">${u.lost >= .005 ? `<span class="num">+${money(u.lost)}</span><span class="sub">mỗi tuần</span><br>` : ""}<a class="link" href="#units" data-app="${esc(u.appId)}">Xem</a></div></div>`;
    }).join("") : '<div class="empty">Không có đơn vị nào dưới ngưỡng trong số đơn vị đủ dữ liệu.</div>';

    const r = C.ranges($("range").value, data.today);
    const byApp = rows => C.groupBy(rows, x => (x.dims.APP || {}).value || (data.units.get(x.dims.AD_UNIT.value) || {}).appId);
    const cur = byApp(C.between(data.rows, ...r.cur)), prev = byApp(C.between(data.rows, ...r.prev));
    const ids = [...new Set([...cur.keys(), ...prev.keys()])].map(id => ({ id, c: C.agg(cur.get(id) || []), p: C.agg(prev.get(id) || []) }))
      .filter(a => a.c.req || a.p.req).sort((a, b) => b.c.earn - a.c.earn || b.c.req - a.c.req);
    table("at", ["Ứng dụng", "Thu nhập ước tính", "Yêu cầu", "Hiển thị", "Tỷ lệ so khớp", "eCPM", "Tình trạng"], ids.map(({ id, c, p }) => {
      const mine = health.filter(u => u.appId === id);
      const hi = mine.filter(u => u.level === "hi").length, mid = mine.filter(u => u.level === "mid").length;
      const state = hi ? chip("hi", hi + " nghiêm trọng") : mid ? chip("mid", mid + " chú ý") : mine.some(u => u.level === "ok") ? chip("ok", "Ổn") : chip("nd", "Chưa đủ dữ liệu");
      return [appCell(id), money(c.earn) + delta(c.earn, p.earn, money), count(c.req), count(c.impr) + delta(c.impr, p.impr, count), bad(pct(c.match), c.match != null && c.match < th.match / 100), money(c.ecpm), state];
    }));

    const filterIds = [...new Set(health.map(u => u.appId))];
    if (!filterIds.includes(appFilter)) appFilter = "";
    $("ft").innerHTML = [["", "Tất cả ứng dụng"], ...filterIds.map(id => [id, appName(id)])]
      .map(([id, n]) => `<button data-app="${esc(id)}" class="${id === appFilter ? "on" : ""}">${esc(n)}</button>`).join("");
    table("ut", ["Đơn vị quảng cáo", "Định dạng", "Thu nhập", "Yêu cầu", "Tỷ lệ so khớp", "Tỷ lệ hiển thị", "CTR", "eCPM", "Thiếu/tuần", "Tình trạng"],
      health.filter(u => !appFilter || u.appId === appFilter).map(u => {
        const w = u.week, has = t => u.issues.some(i => i.type === t);
        return [`${esc(u.name)}<span class="sub">${esc(appName(u.appId))}</span>`, FORMATS[u.format] || esc(u.format || "—"), bad(money(w.earn), has("zero")), count(w.req),
          bad(pct(w.match), has("match")), bad(pct(w.show), has("show")), bad(pct(w.ctr), has("ctr")), bad(money(w.ecpm), has("ecpm")), u.lost >= .005 ? money(u.lost) : "—", chip(...LEVEL[u.level])];
      }));
  }

  function renderBreakdown() {
    [...$("bs").children].forEach((b, i) => b.className = i === tab ? "on" : "");
    const src = tab ? breakdown.country : breakdown.version;
    if (src.error) { $("bt").innerHTML = `<tr><td class="sub">AdMob không trả được báo cáo này: ${esc(src.error)}</td></tr>`; return; }
    const nd = chip("nd", "Chưa đủ dữ liệu"), ok = chip("ok", "Ổn");
    if (!tab) {
      const state = { ok, nodata: nd, single: chip("ok", "Chỉ có 1 bản"), worse: chip("hi", "Tệ hơn bản trước") };
      table("bt", ["Phiên bản", "Yêu cầu", "Tỷ lệ so khớp", "Tỷ lệ hiển thị", "eCPM", "Thu nhập", "Tình trạng"], C.versionTable(src.cur, src.prev, th).map(v =>
        [`${esc(v.version || "?")}${v.newest ? " (mới)" : ""}<span class="sub">${esc(appName(v.appId))}</span>`, count(v.now.req), pct(v.now.match), bad(pct(v.now.show), v.status === "worse"), money(v.now.ecpm), money(v.now.earn) + delta(v.now.earn, v.before.earn, money), state[v.status]]));
    } else {
      const names = new Intl.DisplayNames(["vi"], { type: "region" });
      const country = c => { if (!c) return "Khác"; try { return names.of(c); } catch { return c; } };
      const state = { ok, nodata: nd, ecpmDown: chip("mid", "eCPM giảm"), shareDown: chip("mid", "Ít người dùng hơn"), cheapUp: chip("mid", "eCPM thấp, tăng tỷ trọng") };
      const points = s => s == null || Math.abs(s) < .0005 ? "" : `<span class="${s < 0 ? "down" : "up"}">${sign(s)}${nf(Math.abs(s) * 100, 1)} điểm</span>`;
      table("bt", ["Quốc gia", "Yêu cầu", "Tỷ trọng yêu cầu", "Tỷ lệ so khớp", "eCPM", "Thu nhập", "Tình trạng"], C.countryTable(src.cur, src.prev, th).map(c =>
        [esc(country(c.code)), count(c.now.req), pct(c.share) + points(c.shift), pct(c.now.match), money(c.now.ecpm), money(c.now.earn) + delta(c.now.earn, c.before.earn, money), state[c.status]]));
    }
  }

  function render() {
    renderTop(C.ranges($("range").value, data.today));
    renderHealth();
    renderBreakdown();
  }

  /* ---------- session ---------- */
  function showError(msg) { $("err").textContent = msg; $("err").hidden = !msg; }
  function setBusy(b) {
    $("ref").disabled = $("range").disabled = b;
    $("ref").textContent = b ? "Đang tải…" : "Làm mới";
  }
  function view(signedIn) {
    $("login").hidden = signedIn;
    for (const id of ["dash", "upd", "ref", "out"]) $(id).hidden = !signedIn;
  }
  function loginMessage(msg) { $("loginerr").textContent = msg; $("loginerr").hidden = !msg; }
  function signOut(msg = "") {
    seq++; token = data = breakdown = null;
    store("monet-token", null);
    for (const id of ["earn", "metrics", "wl", "at", "ut", "bt", "fx"]) $(id).innerHTML = "";
    $("upd").textContent = "";
    setBusy(false); view(false); loginMessage(msg);
  }
  function start(accessToken, expiresIn) {
    token = accessToken;
    if (expiresIn) store("monet-token", JSON.stringify({ t: accessToken, until: Date.now() + (expiresIn - 60) * 1000 }));
    view(true); loginMessage(""); load();
  }

  window.Monet = {
    start,
    gisReady() {
      if (!window.MONET_CLIENT_ID) return loginMessage("Chưa cấu hình OAuth Client ID trong monet/config.js.");
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: window.MONET_CLIENT_ID, scope: SCOPE,
        callback: r => {
          if (r.error) return loginMessage("Đăng nhập không thành công: " + r.error);
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return loginMessage("Bạn chưa cấp quyền đọc AdMob.");
          start(r.access_token, Number(r.expires_in));
        },
        error_callback: e => loginMessage("Cửa sổ đăng nhập đã đóng hoặc bị chặn (" + e.type + ")."),
      });
      $("signin").disabled = false;
    },
    gisFailed() { loginMessage("Không tải được thư viện đăng nhập của Google."); },
  };

  $("signin").onclick = () => tokenClient.requestAccessToken();
  $("out").onclick = () => signOut();
  $("ref").onclick = () => load();
  $("range").onchange = async () => {
    if (!data) return;
    const my = ++seq;
    setBusy(true);
    try { await loadBreakdown(my); if (my === seq) render(); }
    catch (e) { if (my === seq && e.status === 401) signOut("Phiên đăng nhập đã hết hạn."); }
    finally { if (my === seq) setBusy(false); }
  };
  $("bs").onclick = e => { const b = e.target.closest("button"); if (b && breakdown) { tab = +b.dataset.i; renderBreakdown(); } };
  for (const id of ["ft", "wl"]) $(id).addEventListener("click", e => {
    const el = e.target.closest("[data-app]");
    if (el && data) { appFilter = el.dataset.app; renderHealth(); }
  });
  for (const k of Object.keys(C.DEFAULTS)) {
    const input = $("t-" + k);
    input.value = th[k];
    input.onchange = () => {
      const v = Number(input.value);
      th[k] = input.value !== "" && v >= 0 ? v : C.DEFAULTS[k];
      input.value = th[k];
      try { localStorage.setItem("monet-th", JSON.stringify(th)); } catch { /* private mode */ }
      if (data) { renderHealth(); renderBreakdown(); }
    };
  }

  try {
    const saved = JSON.parse(store("monet-token") || "null");
    if (saved && saved.until > Date.now()) start(saved.t);
  } catch { /* ignore a broken entry */ }
})();

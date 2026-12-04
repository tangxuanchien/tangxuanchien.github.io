/* Date range popup, laid out like AdMob's. Days are UTC day numbers (see calc.js). */
(function () {
  "use strict";
  const C = window.MonetCalc;
  const CMP = ["Kỳ trước", "Năm trước", "Tuỳ chỉnh"];
  const $ = id => document.getElementById(id);
  const text = n => { const p = C.dayParts(n); return `${p.day}/${p.month}/${p.year}`; };
  const parse = s => {
    const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(s);
    if (!m) return null;
    const n = C.fromParts(+m[3], +m[2], +m[1]);
    return text(n) === `${+m[1]}/${+m[2]}/${+m[3]}` ? n : null;
  };
  const state = { preset: 3, range: null, on: true, cmp: 0, custom: null };
  let draft = null, first = null, today = null, onApply = () => {};

  const cmpOf = s => C.compareRange(s.range, s.cmp, s.custom);
  function label() {
    const name = state.preset ? C.PRESETS[state.preset][0] : `${text(state.range[0])} – ${text(state.range[1])}`;
    const c = cmpOf(state);
    const against = state.cmp === 0 ? "kỳ trước" : state.cmp === 1 ? "năm trước" : `${text(c[0])} – ${text(c[1])}`;
    $("rbtn").textContent = name + (state.on ? " so với " + against : "") + " ▾";
  }

  function draw(scrollToRange) {
    const keep = $("cm").scrollTop;
    $("pre").innerHTML = C.PRESETS.map(([n], i) => `<button data-p="${i}" class="${i === draft.preset ? "on" : ""}">${n}</button>`).join("");
    $("cmpon").checked = draft.on;
    $("cmpm").innerHTML = draft.on ? CMP.map((n, i) => `<button data-c="${i}" class="${i === draft.cmp ? "on" : ""}">${n}</button>`).join("") : "";
    $("cmpbox").hidden = !draft.on;
    const c = cmpOf(draft);
    $("f").value = text(draft.range[0]); $("t").value = text(draft.range[1]); $("cf").value = text(c[0]); $("ct").value = text(c[1]);
    const now = C.dayParts(today);
    let html = "";
    for (let back = 24; back >= 0; back--) {
      const start = C.monthStart(today, back), p = C.dayParts(start), length = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
      const pad = (new Date(start * 864e5).getUTCDay() + 6) % 7;
      html += `<div class="mh">THG ${p.month} ${p.year}${p.month === now.month && p.year === now.year ? " (tháng này)" : ""}</div><div class="days">` + "<span></span>".repeat(pad);
      for (let i = 0; i < length; i++) {
        const n = start + i;
        let k = draft.on && n >= c[0] && n <= c[1] ? "cmp" : "";
        if (n >= draft.range[0] && n <= draft.range[1]) k = "sel";
        if (n === draft.range[0] || n === draft.range[1]) k = "edge";
        html += `<button data-d="${n}" class="${k}" ${n > today || n < today - 729 ? "disabled" : ""}>${i + 1}</button>`;
      }
      html += "</div>";
    }
    $("cm").innerHTML = html;
    if (scrollToRange) {
      const el = $("cm").querySelector(`[data-d="${draft.range[1]}"]`);
      $("cm").scrollTop = el ? el.offsetTop - $("cm").offsetTop - 120 : $("cm").scrollHeight;
    } else $("cm").scrollTop = keep;
  }

  function typed(ids, oldest, set) {
    const a = parse($(ids[0]).value), b = parse($(ids[1]).value);
    if (a != null && b != null && a <= b && b <= today && a >= oldest) set([a, b]);
    draw(true);
  }

  function open() {
    draft = { ...state, range: [...state.range], custom: state.custom && [...state.custom] };
    first = null;
    $("pop").classList.add("on");
    draw(true);
  }
  const close = () => $("pop").classList.remove("on");

  $("rbtn").onclick = () => { if (today == null) return; $("pop").classList.contains("on") ? close() : open(); };
  $("cmpon").onchange = () => { draft.on = $("cmpon").checked; draw(); };
  $("f").onchange = $("t").onchange = () => typed(["f", "t"], today - 729, r => { draft.range = r; draft.preset = 0; });
  $("cf").onchange = $("ct").onchange = () => typed(["cf", "ct"], today - 1459, r => { draft.custom = r; draft.cmp = 2; });
  $("pop").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.id === "px") return close();
    if (b.id === "ok") { Object.assign(state, draft); close(); label(); return onApply(); }
    if (b.dataset.p != null) {
      draft.preset = +b.dataset.p; first = null;
      if (C.PRESETS[draft.preset][1]) draft.range = C.PRESETS[draft.preset][1](today);
      draw(true);
    } else if (b.dataset.c != null) {
      if (+b.dataset.c === 2 && !draft.custom) draft.custom = cmpOf(draft);
      draft.cmp = +b.dataset.c; draw();
    } else if (b.dataset.d != null) {
      const n = +b.dataset.d;
      draft.preset = 0;
      if (first == null) { first = n; draft.range = [n, n]; } else { draft.range = [Math.min(first, n), Math.max(first, n)]; first = null; }
      draw();
    }
  });

  window.MonetPicker = {
    /* call once the account's "today" is known; presets move with it */
    init(day, apply) {
      today = day; onApply = apply;
      if (state.preset) state.range = C.PRESETS[state.preset][1](today);
      label();
    },
    get: () => ({ cur: [...state.range], prev: state.on ? cmpOf(state) : null }),
    close,
  };
})();

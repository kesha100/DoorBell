/* DoorBell mobile app: home, plan, basket (+ filling, done), history, profile, chat sheet.
   Same API (api.js) and saved state as the website (frontend/web/). */
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const view = $("#view");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ft = (n) => String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " Ft";
  const DAY = { Mon: "monday", Tue: "tuesday", Wed: "wednesday", Thu: "thursday", Fri: "friday", Sat: "saturday", Sun: "sunday" };
  const fmtDay = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const range = (a, b) => { const [d1, m1] = fmtDay(a).split(" "), [d2, m2] = fmtDay(b).split(" "); return m1 === m2 ? `${d1}–${d2} ${m2}` : `${d1} ${m1} – ${d2} ${m2}`; };
  const short = (n) => { const i = n.lastIndexOf(","); return i > 0 ? n.slice(0, i) : n; };
  const initials = (n) => (n || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const WOLT = "https://wolt.com/hu/hun/budapest/venue/wolt-market-lehel";
  const ICON_SWAP = `<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/></svg>`;

  // ── state (shared with the website) ──
  const KEY = "doorbell_state_v1";
  const state = Object.assign(
    { messages: [], quick: [], profile: null, chatDone: false, plan: null, basket: null, jobId: null, checkout: null, extras: {}, removed: [], qty: {}, seenWelcome: false },
    JSON.parse(localStorage.getItem(KEY) || "{}"));
  state.extras = state.extras || {}; state.removed = state.removed || []; state.qty = state.qty || {};
  const save = () => localStorage.setItem(KEY, JSON.stringify(state));
  let user = null, catalog = [], byId = {};

  function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2400); }
  function fail(e) { console.error(e); view.insertAdjacentHTML("afterbegin", `<div class="error">Something went wrong: ${esc(e.message)}</div>`); }
  const loading = (m) => (view.innerHTML = `<div class="loading"><div class="spinner"></div>${esc(m)}</div>`);
  const defaultAddress = () => (user?.addresses || []).find((a) => a.default) || (user?.addresses || [])[0];

  // ── basket maths: plan basket − removed, own qty changes, + extras added on the website ──
  function items() {
    const list = (state.basket?.items || []).filter((i) => !state.removed.includes(i.product_id)).map((i) => {
      const qty = state.qty[i.product_id] ?? i.qty;
      return { ...i, qty, line_total_ft: Math.round(i.price_ft * qty), image: i.image || byId[i.product_id]?.image };
    }).filter((i) => i.qty > 0);
    for (const [id, q] of Object.entries(state.extras)) {
      const p = byId[id]; if (!p || q <= 0) continue;
      list.push({ product_id: id, name: p.name, qty: q, price_ft: Math.round(p.price_ft), line_total_ft: Math.round(p.price_ft * q), url: p.url, image: p.image, extra: true });
    }
    return list;
  }
  function totals() {
    const list = items(), total = list.reduce((s, i) => s + i.line_total_ft, 0);
    const budget = state.basket?.budget_ft || state.profile?.budget_ft || user?.prefs?.budget_ft || 25000;
    return { list, total, budget, saved: Math.max(0, budget - total),
      checks: { under_budget: total <= budget, allergens_ok: state.basket ? state.basket.checks.allergens_ok : true, min_order_ok: total >= 4500 } };
  }
  function badge() { const n = state.basket && !state.checkout ? items().length : 0; const b = $("#badge"); b.hidden = !n; b.textContent = n; }

  // ── router ──
  const route = () => location.hash.slice(1) || "/";
  let rid = 0;
  async function render() {
    const id = ++rid, r = route();
    document.body.classList.toggle("hide-dock", r === "/welcome");
    document.querySelectorAll(".dock a").forEach((a) => a.classList.toggle("on", a.dataset.tab === "/" ? r === "/" : r.startsWith(a.dataset.tab)));
    view.className = ""; view.innerHTML = ""; window.scrollTo(0, 0);
    document.querySelectorAll(".summary-bar, .float-cta").forEach((e) => e.remove());
    try {
      if (r === "/welcome") welcome();
      else if (r === "/") await home(id);
      else if (r === "/plan") await planPage(id);
      else if (r === "/basket") await basketPage(id);
      else if (r === "/history") await historyPage(id);
      else if (r.startsWith("/history/")) await historyDetail(id, decodeURIComponent(r.slice(9)));
      else if (r === "/profile") profilePage();
      else location.hash = "#/";
    } catch (e) { fail(e); }
    badge();
  }
  window.addEventListener("hashchange", render);
  const go = (p) => { if (route() === p) render(); else location.hash = "#" + p; };

  // ── welcome (first open) ──
  function welcome() {
    view.innerHTML = `<div class="welcome">
      <img src="assets/logo.jpg" alt="DoorBell">
      <h1 class="serif">your weekly groceries, on autopilot</h1>
      <p>Tell us your budget and tastes. We plan the week with real Wolt prices and fill your cart. You just pay.</p>
      <button class="pill dark big wide" id="go">get started</button></div>`;
    $("#go").onclick = () => { state.seenWelcome = true; save(); go("/"); };
  }

  // ── home ──
  const chip = (dot, t) => `<div class="chip"><span class="dot">${esc(dot)}</span><span class="t">${esc(t)}</span></div>`;
  function orderRow(e) {
    return `<a class="order" href="#/history/${encodeURIComponent(e.id)}">
      <div class="thumbs">${e.items.slice(0, 3).map((i) => i.image ? `<img src="${esc(i.image)}" alt="">` : "").join("")}</div>
      <div class="grow"><div class="t">${esc(range(e.week_start, e.week_end))}</div>
        <div class="s">${esc(e.meals.slice(0, 3).map((m) => m.meal).join(" · "))}</div></div>
      <div class="r"><b class="price">${ft(e.total_ft)}</b><span class="tag">${esc(e.status)}</span></div></a>`;
  }
  async function home(id) {
    const [sum, hist] = await Promise.all([API.summary(), API.history()]);
    if (id !== rid) return;
    const m = sum.last_30_days, mb = user.monthly_budget_ft || m.budget_ft || 100000;
    const t = totals(), planned = !!state.plan;
    const pick = (re) => catalog.filter((p) => re.test(p.name) && p.image).slice(0, 3).map((p) => p.image);
    const pics = (a) => a.filter(Boolean).slice(0, 3).map((s) => `<img src="${esc(s)}" alt="">`).join("");
    const card = (color, idA, pp, chips, title, desc, left, right) => `<button class="week ${color}" id="${idA}">
        <div class="peek">${pics(pp)}</div><div class="chips">${chips.join("")}</div>
        <div class="body"><h3>${esc(title)}</h3><p class="desc">${esc(desc)}</p><div class="foot"><span>${esc(left)}</span><b class="price">${esc(right)}</b></div></div></button>`;
    view.innerHTML = `
      <div class="top"><a class="avatar" href="#/profile">${esc(initials(user.name))}</a>
        <div class="hello grow">good to see you<b>Hi, ${esc(user.name.split(" ")[0])}</b></div>
        <img class="logo" src="assets/logo.jpg" alt="DoorBell"></div>
      <div class="card month">
        <div class="row"><div class="grow"><div class="muted small">spent in the last 30 days</div><div class="big price">${ft(m.spent_ft)}</div></div>
          <div class="muted small price" style="text-align:right">of ${ft(mb)}<br>monthly budget</div></div>
        <div class="bar ${m.spent_ft > mb ? "over" : ""}"><div style="width:${Math.min(100, (m.spent_ft / mb) * 100)}%"></div></div>
        <div class="stats"><div class="stat"><b>${m.orders}</b><span>orders</span></div>
          <div class="stat"><b class="price">${ft(sum.saved_total_ft)}</b><span>saved vs budget</span></div>
          <div class="stat"><b class="price">${ft(sum.avg_per_meal_ft)}</b><span>per dinner</span></div></div>
      </div>
      <div class="sec"><h2 class="serif">my weeks</h2><a href="#/plan">open plan →</a></div>
      <div class="weeks">
        ${planned
          ? card("orange", "w1", t.list.length ? t.list.map((i) => i.image) : pick(/csirke|rizs|paradicsom/i), state.plan.days.slice(0, 3).map((d) => chip(d.day.slice(0, 2), d.meal)),
              "This week", state.checkout ? "Ordered. Pay in Wolt if you haven't yet." : `${state.plan.days.length} dinners for ${state.profile?.people || 2}`,
              state.basket ? `${t.list.length} items` : "7 of 7 days", state.basket ? ft(t.total) : "…")
          : card("orange", "w1", pick(/csirke|rizs|paradicsom/i), [chip("1", "Your budget & tastes"), chip("2", "7 dinners"), chip("3", "Wolt cart filled")],
              "This week", "Not planned yet. Tap to plan it in a minute.", "0 of 7 days", "—")}
        ${card("green", "w2", pick(/brokkoli|répa|uborka/i), [chip("A", "Autopilot on"), chip("⏰", user.notify || "Friday 18:00"), chip("Ft", "Same budget " + ft(user.prefs?.budget_ft))],
            "Next week", "Autopilot plans it for you with fresh prices (coming soon).", "0 of 7 days", "—")}
        ${card("red", "w3", pick(/kalács|croissant|kifli|sajt/i), [chip("8", "Saturday · 8 guests"), chip("🍲", "Gulyás & pogácsa"), chip("🥗", "Salads & bread")],
            "Party weekend", "A one-off menu for guests.", "0 of 12 items", "≈ 30 000 Ft")}
      </div>
      <div class="sec"><h2 class="serif">last orders</h2><a href="#/history">history & spending →</a></div>
      ${hist.slice(0, 3).map(orderRow).join("") || `<p class="muted">No orders yet.</p>`}`;
    $("#w1").onclick = () => (planned ? go(state.basket ? "/basket" : "/plan") : openChat());
    $("#w2").onclick = () => toast("Weekly autopilot is coming soon (mocked in the demo)");
    $("#w3").onclick = () => openChat("Party on Saturday for 8 people, 30 000 Ft budget");
  }

  // ── plan ──
  async function planPage(id) {
    if (!state.plan) {
      view.innerHTML = `<h1 class="serif">this week</h1><p class="muted">No plan yet. Press + and DoorBell builds 7 dinners from real Wolt Market products within your budget.</p>
        <button class="pill dark big wide" id="start">plan this week</button>`;
      $("#start").onclick = () => openChat(); return;
    }
    if (!state.basket) {
      loading("matching meals to Wolt Market products…");
      state.basket = await API.basket(state.profile, state.plan); save();
      if (id !== rid) return;
    }
    const est = state.plan.days.reduce((s, d) => s + d.price_per_portion_ft * d.servings, 0);
    view.innerHTML = `
      <h1 class="serif">this week</h1>
      <p class="muted small" style="margin:6px 2px 16px">${state.plan.days.length} dinners · ${state.profile?.people || 2} people · ingredients ≈ ${ft(est)} · tap a day to see its products</p>
      ${state.plan.days.map((d) => `
        <div class="day" data-day="${esc(d.day)}">
          <div class="head"><div class="d">${esc(d.day.slice(0, 2).toLowerCase())}</div>
            <div class="grow"><div class="n">${esc(DAY[d.day])} · ${esc(d.meal)}</div>
              <div class="m">${esc(d.servings)} servings · ${ft(d.price_per_portion_ft)}/portion · ${esc(d.cook_minutes)} min</div></div>
            <button class="swap" aria-label="Swap ${esc(DAY[d.day])}">${ICON_SWAP}</button></div>
          <div class="prods" hidden></div>
        </div>`).join("")}
      ${(state.basket.notices || []).map(notice).join("")}`;
    view.querySelectorAll(".day").forEach((el) => {
      const d = state.plan.days.find((x) => x.day === el.dataset.day);
      el.querySelector(".head").onclick = (e) => {
        if (e.target.closest(".swap")) return;
        const box = el.querySelector(".prods");
        if (box.hidden) {
          const names = d.ingredients.map((i) => i.name);
          const prods = items().filter((i) => names.includes(i.ingredient));
          box.innerHTML = prods.map((i) => `<div class="mini">${i.image ? `<img src="${esc(i.image)}" alt="">` : ""}
            <div class="n2">${esc(short(i.name))}</div><div class="p2 price">${i.qty}× ${ft(i.price_ft)}</div></div>`).join("") || `<span class="muted small">${esc(names.join(", "))}</span>`;
        }
        box.hidden = !box.hidden;
      };
      el.querySelector(".swap").onclick = async () => {
        el.classList.add("busy");
        try { state.plan = await API.swap(state.profile, state.plan, d.day); state.basket = null; state.qty = {}; save(); render(); }
        catch (e) { el.classList.remove("busy"); fail(e); }
      };
    });
    const cta = document.createElement("a");
    view.classList.add("has-cta");
    cta.className = "pill dark big float-cta"; cta.href = "#/basket"; cta.textContent = `see basket · ${ft(totals().total)} →`;
    document.body.append(cta);
  }
  function notice(n) { const [h, ...r] = n.split(":"); return `<div class="notice"><b>${esc(r.length ? h : "note")}</b>${esc(r.length ? r.join(":").trim() : n)}</div>`; }

  // ── basket → filling → done ──
  let pollToken = 0;
  async function basketPage(id) {
    if (state.checkout) return doneView();
    if (state.jobId) return fillingView(id);
    if (!state.plan) { view.innerHTML = `<h1 class="serif">basket</h1><p class="muted">Your bag is empty. Press + to plan a week.</p>`; return; }
    if (!state.basket) {
      loading("matching meals to Wolt Market products…");
      state.basket = await API.basket(state.profile, state.plan); save();
      if (id !== rid) return;
    }
    const draw = () => {
      const t = totals();
      view.className = "has-summary";
      view.innerHTML = `
        <div class="row" style="align-items:baseline"><h1 class="serif grow">basket (${t.list.length})</h1><span class="muted small">Wolt Market Lehel</span></div>
        ${(state.basket.notices || []).map(notice).join("")}
        <div class="tiles" style="margin-top:14px">${t.list.map((i) => `
          <div class="tile"><button class="rm" data-rm="${esc(i.product_id)}" aria-label="Remove">×</button>
            <div class="pic">${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy">` : ""}</div>
            <div class="nm">${esc(short(i.name))}</div><div class="pr price">${ft(i.price_ft)} each</div>
            <div class="rowq"><b class="price">${ft(i.line_total_ft)}</b>
              <span class="qty"><button data-dec="${esc(i.product_id)}" aria-label="Less">−</button><span>${i.qty}</span><button data-inc="${esc(i.product_id)}" aria-label="More">+</button></span></div>
          </div>`).join("")}</div>`;
      document.querySelectorAll(".summary-bar").forEach((e) => e.remove());
      const pct = Math.min(100, (t.total / t.budget) * 100);
      const chk = (ok, l) => `<span class="check ${ok ? "" : "bad"}">${ok ? "✓" : "✕"} ${l}</span>`;
      const ok = t.list.length && t.checks.under_budget && t.checks.allergens_ok && t.checks.min_order_ok;
      const bar = document.createElement("div"); bar.className = "summary-bar";
      bar.innerHTML = `<div class="row"><div class="tot grow price">${ft(t.total)}</div><div class="muted small price" style="text-align:right">of ${ft(t.budget)}<br><b style="color:var(--ok)">saved ${ft(t.saved)}</b></div></div>
        <div class="bar ${t.checks.under_budget ? "" : "over"}"><div style="width:${pct}%"></div></div>
        <div class="checks">${chk(t.checks.under_budget, "under budget")}${chk(t.checks.allergens_ok, "allergens ok")}${chk(t.checks.min_order_ok, "min order 4 500 Ft")}</div>
        <button class="pill dark big wide" id="approve" ${ok ? "" : "disabled"}>approve &amp; fill wolt cart</button>`;
      document.body.append(bar);
      $("#approve").onclick = approve;
      const setQty = (pid, d) => {
        if (state.extras[pid] !== undefined && !state.basket.items.some((i) => i.product_id === pid)) {
          state.extras[pid] = Math.max(0, state.extras[pid] + d); if (!state.extras[pid]) delete state.extras[pid];
        } else {
          const base = state.basket.items.find((i) => i.product_id === pid).qty;
          state.qty[pid] = Math.max(0, (state.qty[pid] ?? base) + d);
          if (state.qty[pid] === 0) { state.removed.push(pid); delete state.qty[pid]; }
        }
        save(); draw(); badge();
      };
      view.querySelectorAll("[data-inc]").forEach((b) => (b.onclick = () => setQty(b.dataset.inc, 1)));
      view.querySelectorAll("[data-dec]").forEach((b) => (b.onclick = () => setQty(b.dataset.dec, -1)));
      view.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => {
        const pid = b.dataset.rm;
        if (state.extras[pid] && !state.basket.items.some((i) => i.product_id === pid)) delete state.extras[pid]; else state.removed.push(pid);
        save(); draw(); badge(); toast("Removed from the basket");
      }));
    };
    draw();
  }
  async function approve() {
    const t = totals(), b = $("#approve"); b.disabled = true; b.textContent = "starting the bot…";
    try {
      const r = await API.approve({ ...state.basket, items: t.list, total_ft: t.total, saved_ft: t.saved, checks: t.checks }, state.plan, defaultAddress()?.line);
      state.jobId = r.job_id; save(); render();
    } catch (e) { b.disabled = false; b.textContent = "approve & fill wolt cart"; toast(e.message); }
  }
  async function fillingView(id) {
    const my = ++pollToken;
    view.innerHTML = `<h1 class="serif">filling your cart</h1>
      <p class="muted" style="margin:6px 2px 16px">The bot is adding everything to your Wolt cart. It takes about a minute.</p>
      <div class="card" style="padding:0"><ul class="progress" id="lines"></ul></div>`;
    let shown = 0;
    while (my === pollToken && id === rid) {
      const s = await API.status(state.jobId);
      if (my !== pollToken || id !== rid) return;
      s.lines.slice(shown).forEach((l) => $("#lines").insertAdjacentHTML("beforeend", `<li>${esc(l)}</li>`));
      shown = s.lines.length;
      if (s.done) {
        state.checkout = { url: s.checkout_url || WOLT, total_ft: s.total_ft ?? totals().total, at: new Date().toISOString() }; save();
        setTimeout(() => id === rid && render(), 600); return;
      }
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  function doneView() {
    const c = state.checkout, a = defaultAddress();
    view.innerHTML = `<div class="done"><div class="tick">✓</div>
      <h2 class="serif">your cart is ready in wolt</h2><div class="amount price">${ft(c.total_ft)}</div>
      <a class="pill dark big wide" href="${esc(c.url)}" target="_blank" rel="noopener">pay in wolt →</a>
      ${a ? `<p class="muted small" style="margin-top:14px">Delivering to <b>${esc(a.label)}</b>: ${esc(a.line)}. Check the address in Wolt before paying.</p>` : ""}
      <div class="safe-note">🔒 We never touch your money: you pay in Wolt.</div>
      <div class="row" style="margin-top:18px"><a class="pill grey wide" href="#/history">see history</a><button class="pill line wide" id="again">plan next week</button></div></div>`;
    $("#again").onclick = () => openChat();
  }

  // ── history ──
  function chartSvg(weeks) {
    const W = 340, H = 150, top = 12, bottom = 24, n = weeks.length || 1, slot = W / n;
    const max = Math.max(...weeks.map((w) => Math.max(w.spent_ft, w.budget_ft)), 1) * 1.08;
    const y = (v) => top + (H - top - bottom) * (1 - v / max);
    const bars = weeks.map((w, i) => {
      const x = i * slot + slot * 0.22, bw = slot * 0.56, over = w.spent_ft > w.budget_ft;
      return `<rect x="${x}" y="${y(w.spent_ft)}" width="${bw}" height="${H - bottom - y(w.spent_ft)}" rx="8" fill="${over ? "#D94C3D" : "#7E9A52"}"><title>${ft(w.spent_ft)}</title></rect>
        <line x1="${x - 4}" x2="${x + bw + 4}" y1="${y(w.budget_ft)}" y2="${y(w.budget_ft)}" stroke="#1d1a16" stroke-width="2" stroke-dasharray="4 3"/>
        <text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle">${esc(fmtDay(w.week_start))}</text>
        <text x="${x + bw / 2}" y="${y(w.spent_ft) - 4}" text-anchor="middle" style="font-weight:700;fill:#1d1a16">${Math.round(w.spent_ft / 1000)}k</text>`;
    }).join("");
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spending per week vs budget">${bars}</svg>`;
  }
  async function historyPage(id) {
    loading("loading your orders…");
    const [sum, hist] = await Promise.all([API.summary(), API.history()]);
    if (id !== rid) return;
    const m = sum.last_30_days;
    view.innerHTML = `
      <h1 class="serif">history</h1>
      <div class="card" style="margin-top:14px">
        <div class="row"><div class="grow"><div class="muted small">last 6 weeks</div><b style="font-size:18px">spent vs budget</b></div>
          <div class="legend"><span><i style="background:var(--green)"></i>spent</span><span><i style="background:none;border-top:2px dashed var(--ink);border-radius:0;height:0;width:12px"></i>budget</span></div></div>
        ${chartSvg(sum.weeks)}
        <div class="stats">
          <div class="stat"><b class="price">${ft(m.spent_ft)}</b><span>last 30 days</span></div>
          <div class="stat"><b class="price">${ft(sum.avg_per_meal_ft)}</b><span>avg per dinner</span></div>
          <div class="stat"><b class="price">${ft(sum.saved_total_ft)}</b><span>saved in total</span></div></div>
      </div>
      <div class="sec"><h2 class="serif">past weeks</h2><span class="muted small">${sum.orders_total} orders</span></div>
      ${hist.map((e) => `<a class="order" href="#/history/${encodeURIComponent(e.id)}" style="display:block">
          <div class="row"><div class="grow"><div class="t">${esc(range(e.week_start, e.week_end))}</div>
            <div class="s">${e.items.length} products · budget ${ft(e.budget_ft)} · saved ${ft(e.saved_ft)}</div></div>
            <div class="r"><b class="price">${ft(e.total_ft)}</b><span class="tag">${esc(e.status)}</span></div></div>
          <div class="mchips">${e.meals.slice(0, 4).map((x) => `<span>${esc(x.meal)}</span>`).join("")}${e.meals.length > 4 ? `<span>+${e.meals.length - 4}</span>` : ""}</div>
        </a>`).join("") || `<p class="muted">No orders yet.</p>`}`;
  }
  async function historyDetail(id, hid) {
    loading("loading…");
    const e = (await API.history()).find((x) => x.id === hid);
    if (id !== rid) return;
    if (!e) { view.innerHTML = `<a class="back" href="#/history">‹ history</a><p class="muted">Order not found.</p>`; return; }
    view.innerHTML = `
      <a class="back" href="#/history">‹ history</a>
      <h1 class="serif">${esc(range(e.week_start, e.week_end))}</h1>
      <p class="muted small" style="margin:6px 2px 14px"><span class="tag">${esc(e.status)}</span> ${e.address ? "· " + esc(e.address) : ""}</p>
      <div class="card"><div class="row"><div class="grow"><div class="muted small">total</div><b style="font-size:28px" class="price">${ft(e.total_ft)}</b></div>
        <div class="muted small price" style="text-align:right">budget ${ft(e.budget_ft)}<br><b style="color:var(--ok)">saved ${ft(e.saved_ft)}</b></div></div></div>
      <div class="sec"><h2 class="serif">meals</h2></div>
      <div class="card" style="padding:4px 18px">${e.meals.map((x) => `<div class="list-line"><span class="muted">${esc(DAY[x.day] || x.day)}</span><b style="text-align:right">${esc(x.meal)}</b></div>`).join("")}</div>
      <div class="sec"><h2 class="serif">products</h2><span class="muted small">${e.items.length}</span></div>
      <div class="card" style="padding:4px 18px">${e.items.map((i) => `<div class="list-line"><span>${i.qty}× ${esc(short(i.name))}</span><b class="price">${ft(i.line_total_ft)}</b></div>`).join("")}</div>
      <button class="pill dark big wide" id="repeat" style="margin-top:18px" ${e.plan ? "" : "disabled"}>repeat this week</button>`;
    $("#repeat").onclick = () => {
      Object.assign(state, { plan: e.plan, basket: null, jobId: null, checkout: null, removed: [], qty: {}, extras: {},
        profile: state.profile || user.prefs, chatDone: true });
      save(); toast("Same meals, fresh prices"); go("/basket");
    };
  }

  // ── profile ──
  const ALLERGIES = ["nuts", "lactose", "gluten", "fish", "eggs"];
  const DIETS = ["any", "vegetarian", "vegan", "high-protein"];
  const CUISINES = ["Hungarian", "Italian", "Asian", "Mexican", "Middle Eastern"];
  function profilePage() {
    const u = JSON.parse(JSON.stringify(user)); u.prefs = u.prefs || {};
    const toggles = (name, options, selected, single) => `<div class="toggles" data-group="${name}" ${single ? "data-single" : ""}>${options.map((o) =>
      `<button type="button" class="toggle ${selected.includes(o) ? "on" : ""}" data-v="${esc(o)}">${esc(o)}</button>`).join("")}</div>`;
    const addrHtml = () => u.addresses.map((a, i) => `<label class="addr"><input type="radio" name="addr" value="${i}" ${a.default ? "checked" : ""}>
        <div class="grow"><div class="l">${esc(a.label)}${a.default ? '<span class="tag">default</span>' : ""}</div><div class="x2">${esc(a.line)}${a.note ? " · " + esc(a.note) : ""}</div></div>
        <button type="button" class="pill grey" data-del="${i}" style="min-height:32px;padding:0 10px">remove</button></label>`).join("");
    view.innerHTML = `
      <div class="prof-head"><div class="avatar big">${esc(initials(u.name))}</div><b>${esc(u.name)}</b>
        <span class="muted small">${esc(u.email || "")}</span></div>
      <div class="sec"><h2 class="serif">account</h2></div>
      <div class="card">
        <label class="field"><span>Name</span><input id="f-name" value="${esc(u.name)}" autocomplete="name"></label>
        <div class="two"><label class="field"><span>Email</span><input id="f-email" type="email" value="${esc(u.email)}" autocomplete="email"></label>
          <label class="field"><span>Phone</span><input id="f-phone" type="tel" value="${esc(u.phone)}" autocomplete="tel" placeholder="+36…"></label></div>
        <div class="link-row" style="border:0;padding-bottom:0">Wolt account <span>${u.wolt_connected ? "connected (demo) ✓" : "not connected"}</span></div>
      </div>
      <div class="sec"><h2 class="serif">delivery addresses</h2></div>
      <div class="card"><div id="addrs">${addrHtml()}</div>
        <details style="margin-top:12px"><summary class="pill grey" style="list-style:none;cursor:pointer">+ add address</summary>
          <div style="margin-top:12px"><div class="two"><label class="field"><span>Label</span><input id="a-label" placeholder="Work"></label>
            <label class="field"><span>Floor / door</span><input id="a-note" placeholder="2nd floor, door 5"></label></div>
            <label class="field"><span>Street, postcode, city</span><input id="a-line" placeholder="Váci út 10, 1132 Budapest" autocomplete="street-address"></label>
            <button type="button" class="pill dark" id="a-add">add</button></div></details>
        <p class="muted small" style="margin:12px 4px 0">The default address is sent with the Wolt order.</p></div>
      <div class="sec"><h2 class="serif">household & budget</h2></div>
      <div class="card">
        <div class="row" style="margin-bottom:14px"><span class="grow" style="font-weight:700">People</span>
          <div class="stepper"><button type="button" id="p-dec">−</button><b id="p-n">${u.prefs.people || 2}</b><button type="button" id="p-inc">+</button></div></div>
        <div class="two"><label class="field"><span>Weekly budget (Ft)</span><input id="f-week" type="number" inputmode="numeric" step="1000" value="${u.prefs.budget_ft || 25000}"></label>
          <label class="field"><span>Monthly budget (Ft)</span><input id="f-month" type="number" inputmode="numeric" step="5000" value="${u.monthly_budget_ft || 100000}"></label></div>
        <label class="field"><span>Cooking time on weekdays</span><select id="f-cook">${[15, 30, 45, 60].map((m) => `<option value="${m}" ${+u.prefs.cook_minutes === m ? "selected" : ""}>up to ${m} min</option>`).join("")}</select></label>
      </div>
      <div class="sec"><h2 class="serif">food</h2></div>
      <div class="card">
        <div class="field"><span>Diet</span>${toggles("diet", DIETS, [u.prefs.diet || "any"], true)}</div>
        <div class="field"><span>Allergies</span>${toggles("allergies", ALLERGIES, u.prefs.allergies || [])}</div>
        <div class="field"><span>Favourite cuisines</span>${toggles("cuisines", CUISINES, u.cuisines || [])}</div>
        <label class="field" style="margin:0"><span>Don't like (comma separated)</span><input id="f-dislikes" value="${esc((u.dislikes || []).join(", "))}" placeholder="mushrooms, olives"></label>
      </div>
      <div class="sec"><h2 class="serif">more</h2></div>
      <div class="card" style="padding:4px 18px">
        <label class="link-row">Plan reminder<select id="f-notify" style="border:0;background:none;font-weight:600;color:var(--muted)">${["Friday 18:00", "Saturday 10:00", "Sunday 10:00", "off"].map((o) => `<option ${u.notify === o ? "selected" : ""}>${o}</option>`).join("")}</select></label>
        <a class="link-row" href="#/history">History & spending <span>→</span></a>
        <a class="link-row" href="web/">Desktop website <span>→</span></a>
        <button class="link-row" id="reset" style="width:100%;color:var(--bad)">Reset demo data <span>↺</span></button>
      </div>
      <p class="muted small" style="text-align:center;margin:14px 0 0">${API.MOCK ? "Demo mode: saved only on this device." : "Saved to your DoorBell account."}</p>`;
    // live bits
    let people = u.prefs.people || 2;
    $("#p-dec").onclick = () => { people = Math.max(1, people - 1); $("#p-n").textContent = people; };
    $("#p-inc").onclick = () => { people = Math.min(12, people + 1); $("#p-n").textContent = people; };
    view.querySelectorAll(".toggles").forEach((g) => g.querySelectorAll(".toggle").forEach((b) => (b.onclick = () => {
      if (g.hasAttribute("data-single")) g.querySelectorAll(".toggle").forEach((x) => x.classList.remove("on"));
      b.classList.toggle("on", g.hasAttribute("data-single") ? true : !b.classList.contains("on"));
    })));
    const bindAddr = () => {
      view.querySelectorAll("#addrs input[type=radio]").forEach((r) => (r.onchange = () => { u.addresses.forEach((a, i) => (a.default = i === +r.value)); $("#addrs").innerHTML = addrHtml(); bindAddr(); }));
      view.querySelectorAll("[data-del]").forEach((b) => (b.onclick = (e) => {
        e.preventDefault(); if (u.addresses.length <= 1) return toast("Keep at least one address");
        const wasDefault = u.addresses[+b.dataset.del].default; u.addresses.splice(+b.dataset.del, 1);
        if (wasDefault) u.addresses[0].default = true; $("#addrs").innerHTML = addrHtml(); bindAddr();
      }));
    };
    bindAddr();
    $("#a-add").onclick = () => {
      const line = $("#a-line").value.trim(); if (!line) return toast("Enter the street address");
      u.addresses.push({ id: "a" + Date.now(), label: $("#a-label").value.trim() || "Address", line, note: $("#a-note").value.trim(), default: false });
      $("#addrs").innerHTML = addrHtml(); bindAddr(); $("#a-line").value = $("#a-label").value = $("#a-note").value = ""; toast("Address added. Press save.");
    };
    $("#reset").onclick = () => {
      ["doorbell_state_v1", "doorbell_mock_user_v1", "doorbell_mock_history_v1"].forEach((k) => localStorage.removeItem(k));
      location.hash = "#/welcome"; location.reload();
    };
    // sticky save
    view.classList.add("has-cta");
    const bar = document.createElement("div"); bar.className = "float-cta";
    bar.innerHTML = `<button class="pill dark big wide" id="save">save profile</button>`;
    document.body.append(bar);
    $("#save").onclick = async () => {
      const sel = (g) => [...view.querySelectorAll(`[data-group="${g}"] .toggle.on`)].map((b) => b.dataset.v);
      u.name = $("#f-name").value.trim() || "Me"; u.email = $("#f-email").value.trim(); u.phone = $("#f-phone").value.trim();
      u.monthly_budget_ft = +$("#f-month").value || 100000; u.notify = $("#f-notify").value;
      u.cuisines = sel("cuisines"); u.dislikes = $("#f-dislikes").value.split(",").map((s) => s.trim()).filter(Boolean);
      u.prefs = { ...u.prefs, people, budget_ft: +$("#f-week").value || 25000, cook_minutes: +$("#f-cook").value, diet: sel("diet")[0] || "any", allergies: sel("allergies"),
        likes: u.prefs.likes?.length ? u.prefs.likes : u.cuisines.map((c) => c.toLowerCase()) };
      try { user = await API.saveProfile(u); toast("Saved ✓"); render(); } catch (e) { toast(e.message); }
    };
  }

  // ── chat sheet (+) ──
  const sheet = $("#sheet"), chat = $("#chat"), composer = $("#composer");
  function openChat(prefill) {
    pollToken++;
    Object.assign(state, { messages: [], quick: [], profile: null, chatDone: false, plan: null, basket: null, jobId: null, checkout: null, extras: {}, removed: [], qty: {} });
    save(); badge();
    sheet.hidden = false; drawChat();
    if (prefill) send(prefill); else ask();
  }
  const closeChat = () => { sheet.hidden = true; render(); };
  $("#sheet-x").onclick = closeChat;
  $("#plus").onclick = () => openChat();
  composer.onsubmit = (e) => { e.preventDefault(); const v = $("#msg").value.trim(); if (v) send(v); };
  function drawChat() {
    chat.innerHTML = state.messages.map((m) => `<div class="bubble ${m.role === "user" ? "me" : "ai"}">${esc(m.content)}</div>`).join("");
    composer.style.display = state.chatDone ? "none" : "";
    if (state.chatDone && state.profile) {
      const p = state.profile, l = (a) => (a && a.length ? a.join(", ") : "none");
      chat.insertAdjacentHTML("beforeend", `<div class="psum"><div class="serif" style="font-size:24px">this week</div>
        <dl><dt>Budget</dt><dd>${ft(p.budget_ft)} / week</dd><dt>People</dt><dd>${esc(p.people)}</dd><dt>Meals</dt><dd>${esc(l(p.meals))}</dd>
          <dt>Allergies</dt><dd>${esc(l(p.allergies))}${p.diet && p.diet !== "any" ? " · " + esc(p.diet) : ""}</dd><dt>Likes</dt><dd>${esc(l(p.likes))}</dd>
          <dt>Cooking</dt><dd>up to ${esc(p.cook_minutes)} min</dd><dt>Deliver to</dt><dd>${esc(defaultAddress()?.label || "—")}</dd></dl>
        <div class="row"><button class="pill line big grow" id="edit">change something</button><button class="pill dark big grow" id="yes">yes, plan it</button></div></div>`);
      $("#yes").onclick = makePlan;
      $("#edit").onclick = () => { state.chatDone = false; state.quick = ["Budget 30 000 Ft", "3 people", "No fish", "Vegetarian"];
        state.messages.push({ role: "assistant", content: "Sure. What's different this week?" }); save(); drawChat(); $("#msg").focus(); };
    } else if (state.quick?.length) {
      chat.insertAdjacentHTML("beforeend", `<div class="quick">${state.quick.map((q) => `<button class="pill">${esc(q)}</button>`).join("")}</div>`);
      chat.querySelectorAll(".quick .pill").forEach((b) => (b.onclick = () => send(b.textContent)));
    }
    chat.scrollTop = chat.scrollHeight;
  }
  async function ask() {
    chat.insertAdjacentHTML("beforeend", `<div class="typing">DoorBell is typing…</div>`); chat.scrollTop = chat.scrollHeight;
    try {
      const r = await API.chat(state.messages, user?.prefs);
      state.messages.push({ role: "assistant", content: r.reply }); state.quick = r.quick_replies || [];
      if (r.profile) state.profile = r.profile; state.chatDone = !!r.done; save();
    } catch (e) { state.messages.push({ role: "assistant", content: "Sorry, I couldn't reach the server: " + e.message }); }
    drawChat();
  }
  function send(text) { state.messages.push({ role: "user", content: text }); state.quick = []; save(); $("#msg").value = ""; drawChat(); ask(); }
  async function makePlan() {
    const b = $("#yes"); b.disabled = true; b.textContent = "building your week…";
    try {
      state.plan = await API.plan(state.profile); state.basket = null; save();
      // remember changed preferences for next time
      user = await API.saveProfile({ ...user, prefs: { ...user.prefs, ...state.profile } });
      sheet.hidden = true; go("/plan");
    } catch (e) { b.disabled = false; b.textContent = "yes, plan it"; toast(e.message); }
  }

  // ── start ──
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
  Promise.all([API.getProfile().then((u) => (user = u)), API.catalog().then((c) => { catalog = c; byId = Object.fromEntries(c.map((p) => [p.id, p])); }).catch(() => {})])
    .then(() => { if (!state.seenWelcome && route() === "/") location.hash = "#/welcome"; render(); })
    .catch((e) => { fail(e); });
})();

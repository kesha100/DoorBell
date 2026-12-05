/* DoorBell website: dashboard ("my weeks"), plan + basket, catalogue browsing, chat modal.
   Same API (../api.js) and the same saved state as the phone app. */
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const main = $("#main"), panel = $("#panel"), win = $("#window"), nav = $("#nav");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ft = (n) => String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " Ft";
  const DAY = { Mon: "monday", Tue: "tuesday", Wed: "wednesday", Thu: "thursday", Fri: "friday", Sat: "saturday", Sun: "sunday" };
  const CATS = [
    ["vegetables", "Zöldség"], ["meat & fish", "Hús, hal"], ["dairy & eggs", "Tej, tejtermék, tojás"],
    ["bread", "Pékáru"], ["pasta & rice", "Tészta, rizs, hüvelyes"],
  ];
  const WOLT_VENUE = "https://wolt.com/hu/hun/budapest/venue/wolt-market-lehel";

  // ── state: shared with the phone app ──
  const KEY = "doorbell_state_v1";
  const state = Object.assign(
    { messages: [], quick: [], profile: null, chatDone: false, plan: null, basket: null, jobId: null, checkout: null, extras: {}, removed: [] },
    JSON.parse(localStorage.getItem(KEY) || "{}"));
  state.extras = state.extras || {}; state.removed = state.removed || [];
  const save = () => localStorage.setItem(KEY, JSON.stringify(state));

  let catalog = [], byId = {};
  $("#mode").textContent = API.MOCK ? "demo data" : "live";

  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600);
  }
  function fail(e) { console.error(e); main.insertAdjacentHTML("afterbegin", `<div class="error">Something went wrong: ${esc(e.message)}</div>`); }

  // ── basket maths (plan basket − removed + extras) ──
  function items() {
    const list = (state.basket?.items || []).filter((i) => !state.removed.includes(i.product_id))
      .map((i) => ({ ...i, image: i.image || byId[i.product_id]?.image }));
    for (const [id, qty] of Object.entries(state.extras)) {
      const p = byId[id]; if (!p || qty <= 0) continue;
      const ex = list.find((i) => i.product_id === id);
      if (ex) { ex.qty += qty; ex.line_total_ft = Math.round(ex.price_ft * ex.qty); continue; }
      list.push({ product_id: id, name: p.name, qty, price_ft: Math.round(p.price_ft), line_total_ft: Math.round(p.price_ft * qty), url: p.url, image: p.image, extra: true });
    }
    return list;
  }
  function totals() {
    const list = items();
    const total = list.reduce((s, i) => s + i.line_total_ft, 0);
    const budget = state.basket?.budget_ft || state.profile?.budget_ft || 25000;
    return { list, total, budget, saved: Math.max(0, budget - total),
      checks: { under_budget: total <= budget, allergens_ok: state.basket ? state.basket.checks.allergens_ok : true, min_order_ok: total >= 4500 } };
  }

  // ── router ──
  const route = () => (location.hash.slice(1) || "/");
  let rid = 0;
  async function render() {
    rid++;
    const r = route();
    win.classList.toggle("home", r === "/");
    drawNav(r);
    main.scrollTop = 0;
    try {
      if (r === "/") await home();
      else if (r === "/plan") await planPage(rid);
      else if (r.startsWith("/browse")) browsePage(r);
      else if (r === "/how") howPage();
      else location.hash = "#/";
      if (r !== "/") drawPanel();
    } catch (e) { fail(e); }
  }
  window.addEventListener("hashchange", render);

  function drawNav(r) {
    const cat = decodeURIComponent((r.match(/^\/browse\/([^?]+)/) || [])[1] || "");
    nav.innerHTML = `
      <a href="#/" class="${r === "/" ? "on" : ""}">my weeks</a>
      <a href="#/plan" class="${r === "/plan" ? "on" : ""}">this week</a>
      <a href="#/browse" class="${r.startsWith("/browse") ? "on" : ""}">wolt market ${r.startsWith("/browse") ? "·" : ""}</a>
      <div class="sub">${CATS.map(([k]) => `<a href="#/browse/${encodeURIComponent(k)}" class="${cat === k ? "on" : ""}">${k}</a>`).join("")}</div>
      <a href="#/how" class="${r === "/how" ? "on" : ""}">how it works</a>`;
  }

  // ── home: "my weeks" dashboard ──
  async function home() {
    const t = totals();
    const pics = (arr) => arr.filter(Boolean).slice(0, 3).map((src) => `<img src="${esc(src)}" alt="">`).join("");
    const pick = (re) => catalog.filter((p) => re.test(p.name) && p.image).map((p) => p.image);
    const chip = (dot, txt) => `<div class="chip"><span class="dot">${esc(dot)}</span><span class="txt">${esc(txt)}</span><span class="more">⋮</span></div>`;
    const planned = !!state.plan;
    const thisWeek = planned
      ? { chips: state.plan.days.slice(0, 3).map((d) => chip(d.day.slice(0, 2), d.meal)),
          desc: `${state.plan.days.length} dinners for ${state.profile?.people || 2} · Wolt Market Lehel`,
          count: state.basket ? `${t.list.length} items` : "7 of 7 days", total: state.basket ? ft(t.total) : "…",
          pics: t.list.length ? t.list.map((i) => i.image) : pick(/csirke|rizs|paradicsom/i) }
      : { chips: [chip("1", "Tell me your budget"), chip("2", "Get 7 dinners"), chip("3", "Fill the Wolt cart")],
          desc: "Not planned yet. Tap to tell DoorBell your budget and tastes.", count: "0 of 7 days", total: "—",
          pics: pick(/csirke|rizs|paradicsom/i) };
    main.innerHTML = `
      <div class="home-wrap">
        <div class="home-title"><h1>My Weeks</h1><p>Plan your meals, stay within budget, let the bot fill your Wolt cart</p></div>
        <form class="toolbar" id="search">
          <button type="button" class="pill">Active ▾</button>
          <label class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
            <input id="q" placeholder="Search Wolt Market products"><button class="go" aria-label="Search"><svg viewBox="0 0 24 24"><path d="M4 6h16M7 12h10M10 18h4"/></svg></button></label>
          <button type="button" class="pill">Sort by ▾</button>
        </form>
        <div class="weeks">
          ${weekCard("yellow", "w-this", thisWeek.pics, thisWeek.chips, "This week", thisWeek.desc, thisWeek.count, thisWeek.total)}
          ${weekCard("blue", "w-next", pick(/brokkoli|répa|uborka|gomba/i),
            [chip("A", "Autopilot on"), chip("☀", "Sunday 10:00"), chip("Ft", `Same budget ${ft(state.profile?.budget_ft || 25000)}`)],
            "Next week", "Autopilot will plan it every Sunday with fresh prices (coming soon).", "0 of 7 days", "—")}
          ${weekCard("pink", "w-party", pick(/croissant|kalács|pogácsa|kifli|sajt/i),
            [chip("8", "Saturday · 8 guests"), chip("🍲", "Gulyás & pogácsa"), chip("🥗", "Salads & bread")],
            "Party Weekend", "A one-off menu for guests. Tap to plan it with DoorBell.", "0 of 12 items", "≈ 30 000 Ft")}
        </div>
      </div>`;
    $("#search").onsubmit = (e) => { e.preventDefault(); location.hash = "#/browse?q=" + encodeURIComponent($("#q").value.trim()); };
    $("#w-this").onclick = () => (planned ? (location.hash = "#/plan") : openChat(true));
    $("#w-next").onclick = () => toast("Weekly autopilot is coming soon (mocked for the demo)");
    $("#w-party").onclick = () => openChat(true, "Party on Saturday for 8 people, 30 000 Ft budget");
    function weekCard(color, id, pp, chips, title, desc, count, total) {
      return `<button class="week ${color}" id="${id}">
        <div class="peek">${pics(pp)}</div>
        <div class="chips">${chips.join("")}</div>
        <div class="body"><h3>${esc(title)}</h3><p class="desc">${esc(desc)}</p>
          <div class="foot"><span class="count">${esc(count)}</span><span class="total">${esc(total)}</span></div></div>
      </button>`;
    }
  }

  // ── product tile ──
  function tile(p, pillHtml) {
    const [name, size] = splitName(p.name);
    const unit = p.unit_price_ft && p.unit_price_per ? `${ft(p.unit_price_ft)} per ${p.unit_price_per.replace(/^1\s*/, "")}` : "";
    return `<div class="tile">
      <div class="pic">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : ""}</div>
      <div class="bottom"><div class="name" title="${esc(p.name)}">${esc(name)}</div>
        <div class="row2"><div class="price grow" title="${esc(unit)}">${ft(p.price_ft)}${size ? " · " + esc(size) : ""}</div>${pillHtml}</div></div>
    </div>`;
  }
  const splitName = (n) => { const i = n.lastIndexOf(","); return i > 0 ? [n.slice(0, i), n.slice(i + 1).trim()] : [n, ""]; };

  // ── plan page ──
  async function planPage(id) {
    if (!state.plan) {
      main.innerHTML = `<h2 class="serif">no plan yet</h2><p class="meta">Tell DoorBell your budget and tastes; it builds 7 dinners from real Wolt Market products.</p>
        <button class="pill dark big" id="start">plan this week</button>`;
      $("#start").onclick = () => openChat(true);
      return;
    }
    if (!state.basket) {
      main.innerHTML = `<div class="loading">matching your meals to Wolt Market products…</div>`;
      state.basket = await API.basket(state.profile, state.plan); save();
      if (id !== rid) return;
    }
    const all = state.basket.items;
    const daysHtml = state.plan.days.map((d) => {
      const names = d.ingredients.map((i) => i.name);
      const prods = all.filter((i) => names.includes(i.ingredient));
      return `<section class="section">
        <div class="section-head"><h2 class="serif">${esc(DAY[d.day] || d.day)} · ${esc(d.meal)}</h2>
          <span class="meta">${esc(d.servings)} servings · ${ft(d.price_per_portion_ft)}/portion · ${esc(d.cook_minutes)} min</span>
          <button class="pill grey" data-swap="${esc(d.day)}">↻ swap</button></div>
        <div class="tiles">${prods.length ? prods.map((i) => {
          const p = { ...byId[i.product_id], ...i, image: i.image || byId[i.product_id]?.image };
          const out = state.removed.includes(i.product_id);
          return tile(p, out ? `<button class="pill" data-back="${esc(i.product_id)}">+ add</button>`
                             : `<span class="pill">${esc(i.qty)} × pack</span>`);
        }).join("") : `<p class="meta">${esc(names.join(", "))}</p>`}</div>
      </section>`;
    }).join("");
    main.innerHTML = `
      ${daysHtml}
      ${(state.basket.notices || []).length ? `<section class="section"><div class="section-head"><h2 class="serif">swaps that saved you money</h2></div>
        <div class="tiles" style="grid-template-columns:1fr">${state.basket.notices.map(notice).join("")}</div></section>` : ""}
      <section class="section"><div class="section-head"><h2 class="serif">anything else?</h2>
        <span class="meta">add extras from the whole Wolt Market</span></div>
        <a class="pill dark" href="#/browse">browse wolt market →</a></section>`;
    main.querySelectorAll("[data-swap]").forEach((b) => (b.onclick = async () => {
      b.disabled = true; b.textContent = "swapping…";
      try { state.plan = await API.swap(state.profile, state.plan, b.dataset.swap); state.basket = null; save(); render(); }
      catch (e) { fail(e); }
    }));
    main.querySelectorAll("[data-back]").forEach((b) => (b.onclick = () => {
      state.removed = state.removed.filter((x) => x !== b.dataset.back); save(); render();
    }));
  }
  function notice(n) {
    const [h, ...rest] = n.split(":");
    return `<div class="notice"><b>${esc(rest.length ? h : "note")}</b>${esc(rest.length ? rest.join(":").trim() : n)}</div>`;
  }

  // ── catalogue ──
  function browsePage(r) {
    const cat = decodeURIComponent((r.match(/^\/browse\/([^?]+)/) || [])[1] || "");
    const q = new URLSearchParams(r.split("?")[1] || "").get("q") || "";
    const huCat = (CATS.find(([k]) => k === cat) || [])[1];
    let list = catalog.filter((p) => p.available);
    if (huCat) list = list.filter((p) => p.category === huCat);
    if (q) list = list.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
    const title = q ? `“${q}”` : cat || "new at wolt market";
    if (!cat && !q) list = list.filter((p) => p.original_price_ft && p.original_price_ft > p.price_ft).concat(list).slice(0, 24);
    list = [...new Map(list.map((p) => [p.id, p])).values()];
    main.innerHTML = `
      <div class="section-head"><h2 class="serif">${esc(title)}</h2><span class="meta">${list.length} products · real prices from Wolt Market Lehel</span></div>
      <div class="tiles">${list.map((p) => {
        const n = state.extras[p.id] || 0;
        return tile(p, `<button class="pill" data-add="${esc(p.id)}">${n ? `in bag · ${n}` : "+ add"}</button>`);
      }).join("") || `<p class="meta">Nothing found.</p>`}</div>`;
    main.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.add;
      state.extras[id] = (state.extras[id] || 0) + 1; save();
      b.textContent = `in bag · ${state.extras[id]}`; drawPanel();
    }));
  }

  function howPage() {
    main.innerHTML = `
      <h2 class="serif">how it works</h2>
      <div class="tiles" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">
        ${[["1", "tell us", "Budget, people, allergies, what you like and how long you can cook."],
           ["2", "get a plan", "7 dinners built from real Wolt Market products and live prices, within budget."],
           ["3", "check the basket", "Swap meals, remove products or add extras. Allergens and the 4 500 Ft minimum are checked."],
           ["4", "bot fills the cart", "A browser bot adds everything to your Wolt cart in about a minute."],
           ["5", "you pay in wolt", "Delivery in about 30–60 minutes. DoorBell never touches your money."]]
          .map(([n, h, t]) => `<div class="tile" style="min-height:0"><div class="serif" style="font-size:44px">${n}</div>
            <div class="serif" style="font-size:24px;margin:4px 0">${h}</div><div class="meta" style="font-size:14px;line-height:1.45">${t}</div></div>`).join("")}
      </div>
      <h2 class="serif" style="margin-top:34px">mocked in the demo</h2>
      <p class="meta" style="font-size:14px;line-height:1.6">Weekly autopilot schedule · your own Wolt login · checkout and payment · other shops (Auchan, Tesco).</p>`;
  }

  // ── right panel: basket / filling / done ──
  let pollToken = 0;
  function drawPanel() {
    if (state.checkout) return panelDone();
    if (state.jobId) return panelFilling();
    const t = totals();
    const pct = Math.min(100, (t.total / t.budget) * 100);
    const chk = (ok, l) => `<span class="check ${ok ? "" : "bad"}">${ok ? "✓" : "✕"} ${l}</span>`;
    const ok = t.list.length && t.checks.under_budget && t.checks.allergens_ok && t.checks.min_order_ok;
    panel.innerHTML = `
      <div class="panel-head">
        <h2 class="serif">basket (${t.list.length})</h2>
        <div class="right"><div class="big">${ft(t.total)}</div>
          <button class="pill dark" id="approve" ${ok ? "" : "disabled"}>approve &amp; fill wolt cart</button></div>
      </div>
      <div class="bar ${t.checks.under_budget ? "" : "over"}"><div style="width:${pct}%"></div></div>
      <div class="budget-row"><span>budget ${ft(t.budget)}</span>${t.list.length ? `<b>saved ${ft(t.saved)}</b>` : ""}</div>
      ${t.list.length ? `<div class="checks">${chk(t.checks.under_budget, "under budget")}${chk(t.checks.allergens_ok, "allergens ok")}${chk(t.checks.min_order_ok, "min order 4 500 Ft")}</div>` : ""}
      <div class="bag"><div class="handle"></div>
        ${t.list.length ? `<div class="body">${t.list.slice(0, 4).map((i) => i.image ? `<img src="${esc(i.image)}" alt="">` : "").join("")}</div>`
                        : `<div class="body"></div><div class="empty">your bag is empty.<br>press + to plan a week</div>`}</div>
      <div class="minis">${t.list.map((i) => `
        <div class="mini">${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy">` : ""}
          <button class="rm" data-rm="${esc(i.product_id)}" aria-label="Remove">×</button>
          <div class="n">${esc(splitName(i.name)[0])}</div>
          <div class="p">${ft(i.line_total_ft)}<span>${esc(i.qty)}×</span></div></div>`).join("")}</div>`;
    panel.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.rm;
      if (state.extras[id]) delete state.extras[id]; else state.removed.push(id);
      save(); drawPanel(); if (route() === "/plan") render();
    }));
    $("#approve").onclick = approve;
  }

  async function approve() {
    const t = totals();
    const b = $("#approve"); b.disabled = true; b.textContent = "starting the bot…";
    try {
      const r = await API.approve({ ...state.basket, items: t.list, total_ft: t.total, saved_ft: t.saved, checks: t.checks });
      state.jobId = r.job_id; save(); drawPanel();
    } catch (e) { fail(e); drawPanel(); }
  }

  async function panelFilling() {
    const my = ++pollToken;
    panel.innerHTML = `<div class="panel-head"><h2 class="serif">filling your cart</h2></div>
      <p class="meta">The bot is adding everything to your Wolt cart. It takes about a minute.</p>
      <ul class="progress" id="lines"></ul>`;
    let shown = 0;
    while (my === pollToken) {
      let s;
      try { s = await API.status(state.jobId); } catch (e) { fail(e); return; }
      if (my !== pollToken) return;
      const ul = $("#lines");
      if (!ul) return;
      s.lines.slice(shown).forEach((l) => ul.insertAdjacentHTML("beforeend", `<li>${esc(l)}</li>`));
      shown = s.lines.length;
      if (s.done) {
        state.checkout = { url: s.checkout_url || WOLT_VENUE, total_ft: s.total_ft ?? totals().total };
        save(); setTimeout(() => my === pollToken && drawPanel(), 600); return;
      }
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  function panelDone() {
    const c = state.checkout;
    panel.innerHTML = `<div class="done-box">
        <div class="tick">✓</div>
        <div class="serif" style="font-size:28px">your cart is ready in wolt</div>
        <div class="amount">${ft(c.total_ft)}</div>
        <a class="pill dark big" href="${esc(c.url)}" target="_blank" rel="noopener">pay in wolt →</a>
        <p class="safe" style="margin-top:18px">🔒 We never touch your money: you pay in Wolt.</p>
        <button class="pill grey" id="again" style="margin-top:6px">plan next week</button>
      </div>`;
    $("#again").onclick = () => openChat(true);
  }

  // ── chat modal ──
  const modal = $("#modal"), chat = $("#chat"), composer = $("#composer");
  function openChat(fresh, prefill) {
    if (fresh) {
      pollToken++;
      Object.assign(state, { messages: [], quick: [], profile: null, chatDone: false, plan: null, basket: null, jobId: null, checkout: null, extras: {}, removed: [] });
      save();
    }
    modal.hidden = false;
    drawChat();
    if (prefill) send(prefill);
    else if (!state.messages.length) ask();
    setTimeout(() => $("#msg").focus(), 50);
  }
  const closeChat = () => { modal.hidden = true; };
  $("#modal-x").onclick = closeChat;
  modal.onclick = (e) => { if (e.target === modal) closeChat(); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !modal.hidden) closeChat(); });
  composer.onsubmit = (e) => { e.preventDefault(); const v = $("#msg").value.trim(); if (v) send(v); };

  function drawChat() {
    chat.innerHTML = state.messages.map((m) => `<div class="bubble ${m.role === "user" ? "me" : "ai"}">${esc(m.content)}</div>`).join("");
    composer.style.display = state.chatDone ? "none" : "";
    if (state.chatDone && state.profile) {
      const p = state.profile, l = (a) => (a && a.length ? a.join(", ") : "none");
      chat.insertAdjacentHTML("beforeend", `<div class="summary"><div class="serif" style="font-size:24px">your week</div>
        <dl><dt>Budget</dt><dd>${ft(p.budget_ft)} / week</dd><dt>People</dt><dd>${esc(p.people)}</dd>
          <dt>Meals</dt><dd>${esc(l(p.meals))}</dd><dt>Allergies</dt><dd>${esc(l(p.allergies))}${p.diet && p.diet !== "any" ? " · " + esc(p.diet) : ""}</dd>
          <dt>Likes</dt><dd>${esc(l(p.likes))}</dd><dt>Cooking</dt><dd>up to ${esc(p.cook_minutes)} min</dd></dl>
        <div class="meta" style="margin-bottom:10px">Correct?</div>
        <div class="row"><button class="pill big" id="edit" style="border:1.5px solid var(--ink)">edit</button><button class="pill dark big" id="yes">yes, plan my week</button></div></div>`);
      $("#yes").onclick = makePlan;
      $("#edit").onclick = () => {
        state.chatDone = false; state.messages.push({ role: "assistant", content: "Sure. What would you like to change?" }); save(); drawChat();
      };
    } else if (state.quick?.length) {
      chat.insertAdjacentHTML("beforeend", `<div class="quick">${state.quick.map((q) => `<button class="pill">${esc(q)}</button>`).join("")}</div>`);
      chat.querySelectorAll(".quick .pill").forEach((b) => (b.onclick = () => send(b.textContent)));
    }
    chat.scrollTop = chat.scrollHeight;
  }
  async function ask() {
    chat.insertAdjacentHTML("beforeend", `<div class="typing">DoorBell is typing…</div>`); chat.scrollTop = chat.scrollHeight;
    try {
      const r = await API.chat(state.messages);
      state.messages.push({ role: "assistant", content: r.reply });
      state.quick = r.quick_replies || []; if (r.profile) state.profile = r.profile; state.chatDone = !!r.done; save();
    } catch (e) { state.messages.push({ role: "assistant", content: "Sorry, I couldn't reach the server: " + e.message }); }
    drawChat();
  }
  function send(text) {
    state.messages.push({ role: "user", content: text }); state.quick = []; save();
    $("#msg").value = ""; drawChat(); ask();
  }
  async function makePlan() {
    const b = $("#yes"); b.disabled = true; b.textContent = "building your week…";
    try {
      state.plan = await API.plan(state.profile); state.basket = null; save();
      closeChat(); if (route() === "/plan") render(); else location.hash = "#/plan";
    } catch (e) { b.disabled = false; b.textContent = "yes, plan my week"; toast(e.message); }
  }

  // ── dock ──
  $("#d-new").onclick = () => openChat(true);
  $("#d-plan").onclick = () => (location.hash = "#/plan");
  $("#d-browse").onclick = () => (location.hash = "#/browse");
  $("#d-bell").onclick = () => toast(state.checkout ? "Your Wolt cart is ready to pay" : "No notifications yet");
  $("#d-settings").onclick = () => toast(API.MOCK ? "Demo data. Add ?mock=0 to the URL for the live backend." : `Live backend: ${API.API_BASE}`);

  // ── start ──
  API.catalog().then((c) => { catalog = c; byId = Object.fromEntries(c.map((p) => [p.id, p])); })
    .catch((e) => console.warn("catalogue not loaded", e))
    .finally(render);
})();

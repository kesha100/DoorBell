/* DoorBell front end: tiny hash router + 6 screens. All data goes through window.API (api.js). */
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const view = $("#view"), bar = $("#bottombar"), title = $("#title"), back = $("#back"), topbar = $("#topbar");
  const ft = (n) => String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " Ft";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const DAY_NAMES = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };

  // ── state (kept in localStorage so a reload doesn't lose progress) ──
  const KEY = "doorbell_state_v1";
  const state = Object.assign({ messages: [], quick: [], profile: null, chatDone: false, plan: null, basket: null, jobId: null },
    JSON.parse(localStorage.getItem(KEY) || "{}"));
  const save = () => localStorage.setItem(KEY, JSON.stringify(state));
  const reset = () => { localStorage.removeItem(KEY); location.hash = "#/"; location.reload(); };

  $("#mode").textContent = API.MOCK ? "demo data" : "live";

  // ── router ──
  const ROUTES = {
    "/": { title: "DoorBell", parent: null, render: welcome },
    "/chat": { title: "Your preferences", parent: "/", render: chat },
    "/plan": { title: "Meal plan", parent: "/chat", render: plan },
    "/basket": { title: "Basket", parent: "/plan", render: basket },
    "/filling": { title: "Filling your cart", parent: null, render: filling },
    "/done": { title: "Done", parent: null, render: done },
  };
  const go = (path) => { location.hash = "#" + path; };
  // Back always goes to the screen's logical parent (predictable, also after a reload or deep link).
  back.onclick = () => { const r = ROUTES[current()]; if (r.parent) go(r.parent); };
  const current = () => (location.hash.slice(1) || "/").split("?")[0];
  let renderId = 0;
  function route() {
    const path = ROUTES[current()] ? current() : "/";
    const r = ROUTES[path];
    renderId++;
    title.textContent = r.title;
    back.hidden = !r.parent;
    topbar.classList.toggle("hidden", path === "/");
    view.innerHTML = ""; bar.innerHTML = "";
    window.scrollTo(0, 0);
    Promise.resolve(r.render(renderId)).catch(showError);
  }
  window.addEventListener("hashchange", route);

  function showError(e) {
    console.error(e);
    view.insertAdjacentHTML("beforeend", `<div class="error">Something went wrong: ${esc(e.message)}</div>`);
  }
  const loading = (msg) => { view.innerHTML = `<div class="loading"><div class="spinner"></div>${esc(msg)}</div>`; };
  const button = (label, onClick, cls = "btn") => {
    const b = document.createElement("button"); b.className = cls; b.innerHTML = label; b.onclick = onClick; bar.append(b); return b;
  };

  // ── 1. Welcome ──
  function welcome() {
    view.innerHTML = `
      <div class="welcome">
        <img src="../icon.svg" alt="">
        <h2>DoorBell</h2>
        <p>Your weekly groceries on autopilot, within budget</p>
        <div class="card steps">
          <div class="row"><span class="num">1</span><span>Tell me what you like and your budget</span></div>
          <div class="row"><span class="num">2</span><span>Get a 7-day meal plan with real Wolt prices</span></div>
          <div class="row"><span class="num">3</span><span>I fill your Wolt cart, you just pay</span></div>
        </div>
      </div>`;
    if (state.plan) button("Start over", reset, "btn secondary");
    button(state.plan ? "Continue" : "Start", () => go(state.plan ? "/plan" : "/chat"));
  }

  // ── 2. Preferences chat ──
  async function chat(id) {
    view.innerHTML = `<div class="chat" id="chat"></div>`;
    const box = $("#chat");
    const draw = () => {
      box.innerHTML = state.messages.map((m) => `<div class="bubble ${m.role === "user" ? "me" : "ai"}">${esc(m.content)}</div>`).join("");
      if (state.chatDone && state.profile) box.insertAdjacentHTML("beforeend", summaryCard(state.profile));
      else if (state.quick?.length)
        box.insertAdjacentHTML("beforeend", `<div class="chips">${state.quick.map((q) => `<button class="chip">${esc(q)}</button>`).join("")}</div>`);
      box.querySelectorAll(".chip").forEach((c) => (c.onclick = () => send(c.textContent)));
      $("#yes")?.addEventListener("click", () => { state.plan = null; state.basket = null; save(); go("/plan"); });
      $("#edit")?.addEventListener("click", () => {
        state.chatDone = false; state.quick = [];
        state.messages.push({ role: "assistant", content: "Sure. What would you like to change?" });
        save(); draw(); composer();
      });
      window.scrollTo(0, document.body.scrollHeight);
    };
    const composer = () => {
      bar.innerHTML = "";
      if (state.chatDone) return;
      const f = document.createElement("form"); f.className = "composer";
      f.innerHTML = `<input id="msg" autocomplete="off" placeholder="e.g. 2 of us, 25 000 Ft a week, no nuts"><button class="btn" aria-label="Send">↑</button>`;
      f.onsubmit = (e) => { e.preventDefault(); const v = $("#msg").value.trim(); if (v) send(v); };
      bar.append(f);
    };
    async function ask() {
      box.insertAdjacentHTML("beforeend", `<div class="typing">DoorBell is typing…</div>`);
      const res = await API.chat(state.messages);
      if (id !== renderId) return;
      state.messages.push({ role: "assistant", content: res.reply });
      state.quick = res.quick_replies || [];
      if (res.profile) state.profile = res.profile;
      state.chatDone = !!res.done;
      save(); draw(); composer();
    }
    function send(text) {
      state.messages.push({ role: "user", content: text });
      state.quick = []; save(); draw();
      $("#msg") && ($("#msg").value = "");
      ask().catch(showError);
    }
    draw(); composer();
    if (!state.messages.length) await ask();
  }

  function summaryCard(p) {
    const list = (a) => (a && a.length ? a.join(", ") : "none");
    return `<div class="card summary">
      <b>Your week</b>
      <dl>
        <dt>Budget</dt><dd>${ft(p.budget_ft)} / week</dd>
        <dt>People</dt><dd>${esc(p.people)}</dd>
        <dt>Meals</dt><dd>${esc(list(p.meals))}</dd>
        <dt>Allergies</dt><dd>${esc(list(p.allergies))}${p.diet && p.diet !== "any" ? ` · ${esc(p.diet)}` : ""}</dd>
        <dt>Likes</dt><dd>${esc(list(p.likes))}</dd>
        <dt>Cooking</dt><dd>up to ${esc(p.cook_minutes)} min</dd>
      </dl>
      <div class="muted" style="margin-bottom:12px">Correct?</div>
      <div class="row"><button class="btn secondary" id="edit">Edit</button><button class="btn" id="yes">Yes</button></div>
    </div>`;
  }

  // ── 3. Meal plan ──
  async function plan(id) {
    if (!state.profile) return go("/chat");
    if (!state.plan) {
      loading("Building your week with real Wolt prices…");
      state.plan = await API.plan(state.profile);
      if (id !== renderId) return;
      save();
    }
    const draw = () => {
      const total = state.plan.days.reduce((s, d) => s + d.price_per_portion_ft * d.servings, 0);
      view.innerHTML = `
        <div class="card total-head">
          <div><div class="muted">Ingredients used this week</div><div class="big price">${ft(total)}</div></div>
          <div class="muted price">budget ${ft(state.profile.budget_ft)}</div>
        </div>
        <div class="muted" style="font-size:13px;margin:8px 4px 0">The basket buys whole packs, so it costs a bit more; leftovers stay in your pantry.</div>
        <div class="section-title">7 dinners</div>
        <div class="stack">${state.plan.days.map((d) => `
          <div class="card day" data-day="${esc(d.day)}">
            <div class="dname">${esc(d.day)}</div>
            <div class="spacer">
              <div class="meal">${esc(d.meal)}</div>
              <div class="meta">${esc(d.servings)} servings · ${ft(d.price_per_portion_ft)}/portion · ${esc(d.cook_minutes)} min</div>
            </div>
            <button class="swap" aria-label="Swap ${esc(DAY_NAMES[d.day] || d.day)}">↻ Swap</button>
          </div>`).join("")}
        </div>`;
      view.querySelectorAll(".day").forEach((card) => {
        card.querySelector(".swap").onclick = async () => {
          card.classList.add("busy");
          try { state.plan = await API.swap(state.profile, state.plan, card.dataset.day); state.basket = null; save(); }
          catch (e) { showError(e); }
          draw();
        };
      });
    };
    draw();
    button("See basket →", () => go("/basket"));
  }

  // ── 4. Basket ──
  async function basket(id) {
    if (!state.plan) return go("/plan");
    if (!state.basket) {
      loading("Matching ingredients to Wolt Market products…");
      state.basket = await API.basket(state.profile, state.plan);
      if (id !== renderId) return;
      save();
    }
    const b = state.basket;
    const pct = Math.min(100, (b.total_ft / b.budget_ft) * 100);
    const chk = (ok, label) => `<span class="check ${ok ? "" : "bad"}">${ok ? "✓" : "✕"} ${label}</span>`;
    view.innerHTML = `
      <div class="card">
        <div class="total-head">
          <div><div class="muted">Basket total</div><div class="big price">${ft(b.total_ft)}</div></div>
          <div class="muted price">of ${ft(b.budget_ft)}</div>
        </div>
        <div class="budget-bar ${b.checks.under_budget ? "" : "over"}"><div style="width:${pct}%"></div></div>
        <div class="row"><span class="muted">${b.items.length} products · Wolt Market Lehel</span><span class="spacer"></span>
          <b class="price" style="color:var(--green-dark)">${b.saved_ft > 0 ? "saved " + ft(b.saved_ft) : ""}</b></div>
      </div>
      <div class="checks" style="margin-top:12px">
        ${chk(b.checks.under_budget, "Under budget")}
        ${chk(b.checks.allergens_ok, "Allergens OK")}
        ${chk(b.checks.min_order_ok, "Min order 4 500 Ft")}
      </div>
      ${(b.notices || []).map((n) => {
        const [head, ...rest] = n.split(":");
        return `<div class="notice" style="margin-top:12px"><b>${esc(rest.length ? head : "Note")}</b>${esc(rest.length ? rest.join(":").trim() : n)}</div>`;
      }).join("")}
      <div class="section-title">Products</div>
      <div class="card" style="padding:4px 16px">
        ${b.items.map((it) => `
          <div class="item">
            ${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy">` : ""}
            <div class="spacer">
              <div class="name">${esc(it.name)}</div>
              <div class="sub price">${esc(it.qty)} × ${ft(it.price_ft)}</div>
            </div>
            <div class="line price">${ft(it.line_total_ft)}</div>
          </div>`).join("")}
      </div>`;
    const ok = b.checks.under_budget && b.checks.allergens_ok && b.checks.min_order_ok;
    const btn = button("Approve & fill my Wolt cart", async () => {
      btn.disabled = true;
      try { const r = await API.approve(b); state.jobId = r.job_id; save(); go("/filling"); }
      catch (e) { btn.disabled = false; showError(e); }
    });
    btn.disabled = !ok;
  }

  // ── 5. Filling the cart (polls /status) ──
  async function filling(id) {
    if (!state.jobId) return go("/basket");
    view.innerHTML = `
      <div class="card"><div class="row"><div class="spinner" style="margin:0" id="spin"></div>
        <div><b>The bot is filling your Wolt cart</b><div class="muted" style="font-size:14px">Keep this open, it takes about a minute.</div></div></div></div>
      <div class="section-title">Progress</div>
      <ul class="progress card" id="lines" style="padding:4px 16px"></ul>`;
    let shown = 0;
    while (id === renderId) {
      const s = await API.status(state.jobId);
      if (id !== renderId) return;
      const ul = $("#lines");
      s.lines.slice(shown).forEach((l) => ul.insertAdjacentHTML("beforeend", `<li>${esc(l)}</li>`));
      shown = s.lines.length;
      if (s.done) {
        state.checkout = { url: s.checkout_url, total_ft: s.total_ft ?? state.basket?.total_ft };
        save();
        $("#spin").style.visibility = "hidden";
        setTimeout(() => id === renderId && go("/done"), 700);
        return;
      }
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  // ── 6. Done ──
  function done() {
    const c = state.checkout || {};
    view.innerHTML = `
      <div class="done">
        <div class="tick">✓</div>
        <div class="muted">Your cart is ready in Wolt</div>
        <div class="big price">${ft(c.total_ft)}</div>
        <div class="safe">🔒 We never touch your money: you pay in Wolt.</div>
      </div>`;
    button("New week", reset, "btn secondary");
    const a = document.createElement("a");
    a.className = "btn"; a.textContent = "Pay in Wolt →"; a.target = "_blank"; a.rel = "noopener";
    a.href = c.url || "https://wolt.com/";
    bar.append(a);
  }

  // ── service worker (offline shell + installable) ──
  if ("serviceWorker" in navigator && location.protocol.startsWith("http"))
    navigator.serviceWorker.register("../sw.js").catch(() => {});

  route();
})();

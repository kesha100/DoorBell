/* DoorBell website: chat → meals → products → receipt → pay in Wolt, plus My Bags and Account.
   Talks only to window.API (api.js), so it runs on mock.js now and on the real backend with ?mock=0. */
{
const $ = (s, r = document) => r.querySelector(s);
const view = $("#view");
const LOGO = "../assets/logo.jpg";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ft = (n) => String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " Ft";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COLORS = ["var(--light)", "var(--lemon)", "var(--lgreen)", "var(--pumpkin)", "var(--lettuce)", "var(--chilli)", "var(--farm)"];
const DARK = new Set(["var(--lettuce)", "var(--chilli)", "var(--farm)"]);
const plateFor = (name, i) => {
  const n = name.toLowerCase();
  const map = [[/paprik|csirke|chicken.*rice/, "paprikash"], [/bolog|spaghetti|spagetti/, "bolognese"], [/roast|potato|sült/, "roast"], [/fusilli|pasta|tészta|penne/, "fusilli"],
    [/salmon|fish|lazac|tuna/, "salmon"], [/omelet|egg|tojás|pancake/, "omelette"], [/stew|pörkölt|gulyás|goulash|soup|leves|chili/, "porkolt"]];
  const hit = map.find(([r]) => r.test(n));
  return hit ? hit[1] : Object.keys(PLATE)[i % 7];
};
const toast = (t) => { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 2200); };
function confetti() {
  const c = document.createElement("div"); c.className = "confetti";
  const cols = ["#1E5C48", "#2E9F4D", "#A9CC45", "#F3C21E", "#F0913C", "#BE1E42"];
  c.innerHTML = Array.from({ length: 90 }, (_, i) => `<i style="left:${Math.random() * 100}%;background:${cols[i % 6]};animation-delay:${Math.random() * .6}s;transform:rotate(${Math.random() * 180}deg)"></i>`).join("");
  document.body.append(c); setTimeout(() => c.remove(), 3400);
}

let user = null;
API.getProfile().then((u) => { user = u; $("#av").textContent = (u.name || "A")[0]; const a = (u.addresses || []).find((x) => x.default) || (u.addresses || [])[0]; if (a) $("#addr").textContent = "📍 " + a.label; }).catch(() => {});

/* ───────────── chat start ───────────── */
const CARDS = [
  ["Big family of 4", "7 dinners + school lunches", "≈ 38 000 Ft / week", "var(--lettuce)", "#fff", "family", "Weekly meal prep for a family of 4, lunch and dinner, about 38000 Ft"],
  ["Repeat last week", "same products, fresh prices", "one tap", "var(--lemon)", "var(--ink)", "repeat", "__repeat"],
  ["New Year's Eve", "party for 10: snacks, mains, drinks", "≈ 32 000 Ft", "var(--farm)", "var(--lemon)", "newyear", "New Year's Eve party for 10 people, dinner, about 32000 Ft"],
  ["Birthday party", "cake, finger food for 8", "≈ 24 000 Ft", "var(--chilli)", "#fff", "cake", "Birthday party for 8 people, dinner, about 24000 Ft"],
];
const EXAMPLES = ["Dinners for 2 this week, about 25 000 Ft, no nuts", "Cheap week for 1 under 15 000 Ft", "High-protein dinners for 2, 30 min max", "Party snacks for 8 on Saturday"];
function startView() {
  view.className = "start";
  const h = "What are we ordering?".split(" ");
  view.innerHTML = `<div class="bg">
      <div class="bagw" style="left:4%;top:96px;transform:scale(.95)">${bag(0, -0.2)}</div>
      <div class="bagw" style="right:5%;top:80px;transform:scale(.8)">${bag(1, -2.6)}</div>
      <div class="bagw" style="left:3%;top:590px;transform:scale(1.05)">${bag(2, -5.6)}</div>
      <div class="bagw" style="right:4%;top:580px;transform:scale(1.15)">${bag(3, -1.2)}</div><div class="fade"></div></div>
    <div class="hero"><h1>${h.map((w, i) => `<span style="animation-delay:${i * .07}s">${w}</span>`).join(" ")}</h1>
      <p>Tell me who's eating and your budget. I'll plan it, pick real Wolt products and fill your cart.</p>
      <form class="ask" id="ask"><textarea id="q" rows="1" placeholder="${esc(EXAMPLES[0])}"></textarea>
        <div class="row"><span class="mono">esc clear · ↵ ask</span><div class="mic" title="voice (soon)">🎙</div><button class="send" aria-label="Ask">↑</button></div></form>
      <div class="gal">${CARDS.map(([t, s, pr, bg, fg, ic], i) => `<div class="gc" data-i="${i}" style="background:${bg};color:${fg}"><div class="gi">${ICON[ic]}</div><b>${t}</b><span>${s}</span><em>${pr}</em><i class="ga">→</i></div>`).join("")}</div>
      <div class="more2">or try: <u data-q="Cheap week for 1 under 15000 Ft, dinner">cheap week under 15 000 Ft</u> · <u data-q="High-protein dinners for 2, chicken and fish, 25000 Ft">high-protein week</u> · <u data-q="Restock the basics for 2: milk, eggs, bread, rice, 10000 Ft">restock the basics</u></div></div>
    <div class="foot">Real Wolt Market prices · you check every product · you pay in Wolt, DoorBell never touches your money</div>`;
  const q = $("#q");
  let k = 0; const rot = setInterval(() => { if (!document.body.contains(q)) return clearInterval(rot); q.placeholder = EXAMPLES[++k % EXAMPLES.length]; }, 3200);
  q.focus();
  q.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(q.value || q.placeholder); } if (e.key === "Escape") q.value = ""; });
  $("#ask").addEventListener("submit", (e) => { e.preventDefault(); go(q.value || q.placeholder); });
  view.querySelectorAll(".gc").forEach((c) => c.addEventListener("click", () => { if (c.classList.contains("off")) return; const card = CARDS[+c.dataset.i]; card[6] === "__repeat" ? repeatLast() : go(card[6], card[0]); }));
  view.querySelectorAll(".more2 u").forEach((u) => u.addEventListener("click", () => go(u.dataset.q, u.textContent)));
  // Nothing to repeat yet -> grey out the card instead of letting it start some other order.
  API.history().then((h) => {
    const rc = view.querySelector(`.gc[data-i="${CARDS.findIndex((c) => c[6] === "__repeat")}"]`);
    if (!rc || h.some(repeatable)) return;        // card gone (user navigated away) or there is a past order
    rc.classList.add("off"); rc.setAttribute("aria-disabled", "true");
    rc.querySelector("span").textContent = "no past orders yet"; rc.querySelector("em").textContent = "";
  }).catch(() => {});                              // can't tell: leave it enabled, repeatLast() explains
}
const repeatable = (e) => !!e?.plan?.days?.length;
async function go(text, label) {
  view.classList.add("leave"); await sleep(380);
  S = { title: label || "New order", msgs: [], profile: null, plan: null, basket: null, step: 1 };
  convView(); send(text, label);
}
async function repeatLast() {
  let h = null;
  try { h = await API.history(); } catch (e) { /* handled below */ }
  const last = h?.find(repeatable);
  view.classList.add("leave"); await sleep(380);
  if (!last) {                                     // never invent an order: say why there's nothing to repeat
    S = { title: "Repeat last week", msgs: [], profile: null, plan: null, basket: null, step: 1 };
    convView();
    add(me("Repeat last week"));
    await typing(500);
    add(ai(h ? "You don't have any past orders yet, so there's nothing to repeat. What do you need this week?"
             : "I couldn't load your past orders. Try again in a moment, or tell me what you need this week."));
    chips(EXAMPLES.slice(0, 3), (c) => send(c), 0);
    return;
  }
  S = { title: "Repeat last week", msgs: [], profile: { budget_ft: last.budget_ft, people: last.plan.days[0].servings || 2 }, plan: last.plan, basket: null, step: 2 };   // meals step: step 3 needs a basket
  convView();
  add(me("Repeat last week"));
  await typing(600);
  add(ai(`Here's last week again with today's prices: <b>${last.meals.length} meals</b>.`));
  showMeals();
}

/* ───────────── conversation ───────────── */
let S = null;
const ai = (t) => `<div class="msg ai"><img src="${LOGO}" alt=""><div class="b">${t}</div></div>`;
const me = (t) => `<div class="msg me"><div class="b">${esc(t)}</div></div>`;
function convView() {
  view.className = "conv";
  view.innerHTML = `<section class="main"><div class="chat" id="chat"></div>
      <form class="composer" id="comp"><input id="ci" placeholder="Type an answer or ask for a change…" autocomplete="off"><span class="mono" style="font-size:12px;color:#aaa79d">↵ send</span><div class="mic">🎙</div><button type="button" class="send" aria-label="Send">↑</button></form></section>
    <aside class="panel" id="panel"></aside>`;
  // Enter while DoorBell is thinking does nothing (one request at a time); the button is Stop then
  $("#comp").addEventListener("submit", (e) => { e.preventDefault(); if (inflight) return; const v = $("#ci").value.trim(); if (!v) return; $("#ci").value = ""; onFree(v); });
  $("#comp .send").addEventListener("click", () => (inflight ? stopRequest() : $("#comp").requestSubmit()));
  $("#ci").addEventListener("keydown", (e) => { if (e.key === "Escape" && inflight) { e.preventDefault(); stopRequest(); } });
  panel();
}
// once the user has left the conversation (My Bags, new order…) late answers have nowhere to go: drop them
const add = (html) => { const c = $("#chat"); if (!c) return document.createElement("div"); c.insertAdjacentHTML("beforeend", html); const el = c.lastElementChild; requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "end" })); return el; };
const DOTS = `<div class="msg ai typing"><img src="${LOGO}" alt=""><div class="b"><i></i><i></i><i></i></div></div>`;
async function typing(ms = 700) { const t = add(DOTS); await sleep(ms); t.remove(); }

/* one Claude request at a time, which the user can stop (■ button or Esc); the backend then stops Claude too */
const STOPPED = Symbol("stopped");
let inflight = null;                                  // AbortController of the running request
function setBusy(on) {
  const b = $("#comp .send"); if (!b) return;
  b.classList.toggle("stop", on); b.textContent = on ? "■" : "↑";
  b.setAttribute("aria-label", on ? "Stop" : "Send"); b.title = on ? "Stop (Esc)" : "";
}
const stopRequest = () => inflight?.abort();
// No overlapping requests: a second one would interleave with the first. Returns false (and says so) while busy.
const idle = () => !inflight || (toast("Still working on it. Press ■ to stop it first."), false);
// Runs start(signal) with typing dots (at least `min` ms, so quick answers feel natural; a plan takes 10-50 s).
// Resolves to the result, or STOPPED if the user stopped it; real errors still throw.
async function busy(start, { min = 700, dots = true } = {}) {
  const ctl = new AbortController(); inflight = ctl; setBusy(true);
  const t = dots ? add(DOTS) : null;
  // Stop ends the wait at once, also when the answer already came and only the minimum dots time is left
  const stopped = new Promise((res) => ctl.signal.addEventListener("abort", () => res(STOPPED), { once: true }));
  const work = Promise.all([start(ctl.signal), sleep(min)]).then(([r]) => r);
  work.catch(() => {});                               // after a Stop nobody waits for it
  try {
    const r = await Promise.race([work, stopped]);
    return ctl.signal.aborted ? STOPPED : r;
  } catch (e) {
    if (ctl.signal.aborted) return STOPPED;
    throw e;
  } finally {
    t?.remove();
    if (inflight === ctl) { inflight = null; setBusy(false); }
  }
}
const markStopped = (bubble) => bubble.classList.add("stopped");

// onPick returning false means "that didn't happen" (stopped or failed): the chips can be tapped again
function chips(arr, onPick, go = 1) {
  const el = add(`<div class="sug">${arr.map((s, i) => `<button class="chip ${i < go ? "go" : ""}">${esc(s)}</button>`).join("")}</div>`);
  const all = () => el.querySelectorAll(".chip");
  all().forEach((b, i) => b.addEventListener("click", async () => {
    if (!idle()) return;
    all().forEach((x) => x.classList.add("used"));
    if (await onPick(arr[i]) === false) all().forEach((x) => x.classList.remove("used"));
  }));
  return el;
}
async function onFree(v) {
  if (!idle()) return;
  if (S.step <= 1) return send(v);
  add(me(v));
  if (S.step === 2) { const m = v.match(/(mon|tue|wed|thu|fri|sat|sun)/i); if (/swap|change|instead|no /i.test(v) && m) return swapDay(m[1][0].toUpperCase() + m[1].slice(1, 3).toLowerCase()); return send(v); }
  await typing(500); add(ai("Use the + and − next to each product, or tap a suggestion below. I'll keep the total in check."));
}
async function send(text, label, { chip = false } = {}) {
  if (!idle()) return false;
  const bubble = add(me(label || text));
  S.msgs.push({ role: "user", content: text });
  let r;
  try { r = await busy((signal) => API.chat(S.msgs, S.profile || undefined, { signal })); }
  catch (e) { return add(ai("I couldn't reach the server. Try again in a moment.")); }
  if (r === STOPPED) {
    // forget the message (Claude never answered it) and hand it back for editing; a tapped chip can be tapped again
    S.msgs.pop(); markStopped(bubble);
    const ci = $("#ci"); if (ci && !chip) { ci.value = text; ci.focus(); }
    return false;
  }
  S.msgs.push({ role: "assistant", content: r.reply });
  S.profile = r.profile || S.profile;
  if (!r.done) { add(ai(esc(r.reply))); if (r.quick_replies?.length) chips(r.quick_replies, (c) => send(c, undefined, { chip: true }), 0); return; }
  const p = S.profile || {};
  add(ai(`${esc(r.reply)} <b>${p.people || 2} people</b>, <b>${ft(p.budget_ft || 25000)}</b>${p.allergies?.length ? `, no ${esc(p.allergies.join(", "))}` : ""}${p.cook_minutes ? `, up to ${p.cook_minutes} min` : ""}. Planning your meals…`));
  return planWeek();
}
async function planWeek() {
  if (!idle()) return false;
  let plan;
  try { plan = await busy((signal) => API.plan(S.profile, { signal }), { min: 900 }); }
  catch (e) { add(ai("Planning failed. Try again.")); chips(["Plan my week →"], planWeek); return; }
  if (plan === STOPPED) { add(ai("Stopped. Tap <b>Plan my week</b> when you're ready, or tell me what to change.")); chips(["Plan my week →"], planWeek); return; }
  S.plan = plan; showMeals();
}
function mealsHTML() {
  return S.plan.days.map((d, i) => { const c = COLORS[i % 7], off = S.off?.has(d.day);
    return `<div class="meal ${DARK.has(c) ? "dark" : ""} ${off ? "off" : ""} ${i >= 4 && !S.allMeals ? "more-h" : ""}" data-day="${esc(d.day)}" style="background:${c};animation-delay:${i * .06}s"><button class="sw">↻ swap</button><button class="tk">✓</button>
      <div class="pl">${plate(plateFor(d.meal, i))}</div><div class="d">${esc(d.day).toUpperCase()}</div><div class="n">${esc(d.meal)}</div>
      <div class="m">${d.servings} servings · ${ft(d.price_per_portion_ft)}/portion · ${d.cook_minutes} min</div></div>`; }).join("");
}
function showMeals() {
  S.step = 2; S.off = S.off || new Set();
  const est = S.plan.days.reduce((s, d) => s + d.price_per_portion_ft * d.servings, 0);
  add(ai(`Here are <b>${S.plan.days.length} meals</b> for about <b>${ft(est)}</b> in ingredients. Untick any you don't want, or swap one.`));
  const g = add(`<div class="meals" id="meals">${mealsHTML()}</div>`);
  bindMeals(g);
  if (S.plan.days.length > 4 && !S.allMeals) { const lm = add(`<button class="loadmore">Load more meals (+${S.plan.days.length - 4})</button>`);
    lm.addEventListener("click", () => { S.allMeals = true; g.querySelectorAll(".more-h").forEach((m, i) => { m.classList.remove("more-h"); m.style.animationDelay = i * .08 + "s"; }); lm.remove(); }); }
  chips(["Looks good, show products →", "Make it cheaper", "More vegetarian"], (c) => c.startsWith("Looks") ? showProducts() : tweak(c));
  panel();
}
function bindMeals(g) {
  g.querySelectorAll(".meal").forEach((m) => {
    m.querySelector(".tk").addEventListener("click", (e) => { e.stopPropagation(); const d = m.dataset.day; S.off.has(d) ? S.off.delete(d) : S.off.add(d); m.classList.toggle("off"); panel(); });
    m.querySelector(".sw").addEventListener("click", (e) => { e.stopPropagation(); swapDay(m.dataset.day); });
  });
}
async function swapDay(day) {
  if (!idle()) return;
  const m = document.querySelector(`#meals .meal[data-day="${day}"]`); m?.classList.add("swapping");
  let plan;
  try { plan = await busy((signal) => API.swap(S.profile, S.plan, day, { signal }), { min: 0, dots: false }); }   // the card spins instead
  catch (e) { m?.classList.remove("swapping"); return toast("Couldn't swap that one, try again"); }   // don't say "Swapped"
  if (plan === STOPPED) { m?.classList.remove("swapping"); return toast("Swap stopped"); }
  S.plan = plan;
  const g = $("#meals"); if (!g) return;
  g.innerHTML = mealsHTML(); bindMeals(g); panel(); toast(`Swapped ${day}`);
}
async function tweak(c) {
  if (!idle()) return false;
  add(me(c));
  const next = { ...S.profile };              // only keep the change if the new plan arrives
  if (/cheaper/i.test(c)) next.budget_ft = Math.round((next.budget_ft || 25000) * .8);
  if (/vegetarian/i.test(c)) next.diet = "vegetarian";
  let plan;
  try { plan = await busy((signal) => API.plan(next, { signal })); }
  catch (e) { add(ai("I couldn't update the plan. Try again in a moment.")); return false; }
  if (plan === STOPPED) { add(ai("Stopped. I kept your current plan.")); return false; }
  S.plan = plan; S.profile = next; showMeals();
}
async function showProducts() {
  if (!idle()) return false;
  add(me("Looks good, show products →"));
  const days = S.plan.days.filter((d) => !S.off.has(d.day));
  // plan.shopping = the products the planner picked for the whole week; with it /basket just prices them (instant).
  // If meals were unticked those products no longer fit, so send only the days and the backend picks products for them.
  const plan = days.length === S.plan.days.length && S.plan.shopping?.length ? { ...S.plan, days } : { days };
  let b0;
  try { b0 = await busy((signal) => API.basket(S.profile, plan, { signal }), { min: 900 }); }
  catch (e) { add(ai("I couldn't build the basket. Try again.")); return false; }
  if (b0 === STOPPED) { add(ai("Stopped. Your meals are still here; tap <b>Looks good</b> when you're ready.")); return false; }
  S.basket = b0; S.plan2 = plan; S.step = 3;
  const b = S.basket;
  add(ai(`Here's exactly what goes into your Wolt cart: <b>${b.items.length} products, ${ft(b.total_ft)}</b>. Change any amount, the total updates live.`));
  (b.notices || []).forEach((n) => add(`<div class="notice">${esc(n)}</div>`));
  const t = add(`<div class="pt"><div class="pr h"><span></span><span>PRODUCT</span><span>AMOUNT</span><span>QTY</span><span style="text-align:right">PRICE</span></div>${b.items.map((x, i) => rowHTML(x, i)).join("")}${b.items.length > 8 ? `<button class="loadmore" id="lmp" style="margin:10px auto">Show all ${b.items.length} products (+${b.items.length - 8})</button>` : ""}</div>`);
  t.querySelector("#lmp")?.addEventListener("click", (e) => { e.stopPropagation(); S.allProd = true; t.querySelectorAll(".more-h").forEach((r) => r.classList.remove("more-h")); e.target.remove(); });
  t.addEventListener("click", (e) => { const s = e.target.closest("[data-d]"); if (!s) return; const i = +s.closest(".pr").dataset.i, it = S.basket.items[i];
    it.qty = Math.max(0, it.qty + +s.dataset.d); it.line_total_ft = it.qty * it.price_ft;
    // patch the row's numbers in place: replacing the element would replay its entry animation on every click
    const row = s.closest(".pr"); row.classList.toggle("gone", !it.qty);
    $(".stp span", row).textContent = it.qty; $(".am b", row).textContent = amountText(it); $(".lt", row).innerHTML = lineHTML(it);
    recalc(i); });
  chips(["See receipt →", "Remove leftovers", "Add drinks & snacks"], (c) => c.startsWith("See") ? showReceipt() : (add(me(c)), typing(500).then(() => add(ai("Noted. In the full version I'll redo the basket for that; for now adjust amounts with + and −.")))));
  panel(true);
}
const rowHTML = (x, i) => `<div class="pr ${x.qty ? "" : "gone"} ${i >= 8 && !S.allProd ? "more-h" : ""}" data-i="${i}" style="animation-delay:${Math.min(i, 12) * .03}s">${x.image ? `<img src="${esc(x.image)}" alt="">` : "<span></span>"}<div><div class="nm">${esc(x.name.split(",")[0])}</div><div class="for">${x.ingredient ? "for " + esc(x.ingredient) : ""}</div></div>
  <div class="am"><b>${esc(amountText(x))}</b></div><div><span class="stp"><i data-d="-1">−</i><span>${x.qty}</span><i data-d="1">+</i></span></div>
  <div class="lt">${lineHTML(x)}</div></div>`;
const amountText = (x) => `${x.qty} × ${x.name.split(",").slice(1).join(",").trim() || "pack"}`;   // plain text: set via textContent or esc()
const lineHTML = (x) => `${ft(x.line_total_ft)}<span>${ft(x.price_ft)} each</span>`;
function recalc(i) {
  const b = S.basket; b.total_ft = b.items.reduce((s, x) => s + x.line_total_ft, 0); b.saved_ft = (b.budget_ft || 0) - b.total_ft;
  b.checks = { ...b.checks, under_budget: b.total_ft <= b.budget_ft, min_order_ok: b.total_ft >= 4500 };
  updateBasketPanel(i);
}
// a + / − click: change only the numbers and the one product card in the right panel, so nothing else re-animates
function updateBasketPanel(i) {
  const el = $("#panel"), minis = el && $(".minis", el);
  if (!minis || S.step !== 3) return panel(true);                  // panel not showing the basket: draw it fully
  const b = S.basket, c = b.checks, over = b.total_ft > b.budget_ft;
  $(".ph h3", el).textContent = `Basket (${b.items.filter((x) => x.qty).length})`;
  const big = $(".ph .big", el); big.textContent = ft(b.total_ft);
  big.classList.remove("flash"); void big.offsetWidth; big.classList.add("flash");      // forcing a reflow restarts the flash
  $(".ph .of", el).textContent = `of ${ft(b.budget_ft)} budget`;
  const bar = $(".bar i", el); bar.style.width = `${Math.min(100, b.total_ft / b.budget_ft * 100)}%`; bar.style.background = over ? "var(--chilli)" : "";
  const sv = $(".prow2 b", el); sv.textContent = b.saved_ft < 0 ? "over by " + ft(-b.saved_ft) : "saved " + ft(b.saved_ft); sv.style.color = b.saved_ft < 0 ? "var(--chilli)" : "";
  const [ub, al, mo] = el.querySelectorAll(".checks .chk");
  ub.textContent = `${c.under_budget ? "✓" : "✕"} under budget`; ub.style.cssText = c.under_budget ? "" : "background:#F9D9DF;color:var(--chilli)";
  al.textContent = `${c.allergens_ok === false ? "✕" : "✓"} allergens ok`; mo.textContent = `${c.min_order_ok ? "✓" : "✕"} min order`;
  if (i == null) return;
  const x = b.items[i], card = minis.querySelector(`.mini[data-i="${i}"]`);
  if (!x.qty) return card?.remove();
  if (card) { $(".p", card).innerHTML = miniPrice(x); return; }
  const next = [...minis.querySelectorAll(".mini")].find((m) => +m.dataset.i > i);   // keep basket order; only this card pops in
  if (next) next.insertAdjacentHTML("beforebegin", miniHTML(x, i, 0)); else minis.insertAdjacentHTML("beforeend", miniHTML(x, i, 0));
}
async function showReceipt() {
  S.step = 4; panel(true);
  add(me("See receipt →")); await typing(500);
  const m = add(ai(`Your receipt is ready: <b>${S.basket.items.filter((x) => x.qty).length} products, ${ft(S.basket.total_ft)}</b>. <button class="chip go" style="margin-left:6px">Open receipt →</button>`));
  m.querySelector("button").addEventListener("click", openReceipt);
  openReceipt();
}
function openReceipt() {
  document.querySelector(".rpage")?.remove();
  const b = S.basket, items = b.items.filter((x) => x.qty), a = (user?.addresses || []).find((x) => x.default) || {}, now = new Date();
  const w = document.createElement("div"); w.className = "rpage";
  w.innerHTML = `<div class="rtop"><button class="ghost" id="edit">← Edit basket</button><div><h1>Your receipt</h1><p>Check it once more. Pay in Wolt and my bot fills your Wolt cart with exactly these products.</p></div></div>
    <div class="rw"><div class="rc"><img src="${LOGO}" alt=""><div class="c"><b>DOORBELL</b><br>Wolt Market · Budapest<br>${now.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} · ${now.toTimeString().slice(0, 5)} · ${S.profile?.people || 2} people<br>${esc(S.title)}</div><div class="hr"></div>
      ${items.map((x, i) => `<div class="l" style="animation-delay:${.3 + i * .03}s"><span>${x.qty}× ${esc(x.name.split(",")[0].slice(0, 34).toLowerCase())}</span><span>${ft(x.line_total_ft)}</span></div>`).join("")}<div class="hr"></div>
      <div class="l"><span>products (${items.length})</span><span>${ft(b.total_ft)}</span></div><div class="l"><span>delivery fee</span><span>shown in Wolt</span></div><div class="hr"></div>
      <div class="l tot"><span>TOTAL</span><span>${ft(b.total_ft)}</span></div><div class="l"><span>budget</span><span>${ft(b.budget_ft)}</span></div><div class="l"><span>${b.saved_ft < 0 ? "over budget" : "saved"}</span><span>${ft(Math.abs(b.saved_ft))}</span></div>
      <div class="hr"></div><div class="c">deliver to: ${esc(a.line || "your default address")}<br>${b.checks?.allergens_ok === false ? "✕" : "✓"} allergens checked · ${b.checks?.min_order_ok ? "✓" : "✕"} min order<br><br>thank you · köszönjük</div></div>
    <div class="pb"><button class="pay" id="pay">Pay in Wolt · ${ft(b.total_ft)} →</button><button class="ghost" id="edit2">Edit basket</button><div id="prog"></div>
      <div style="font-size:12.5px;color:var(--mut);text-align:center">🔒 You pay in Wolt. DoorBell never touches your money.</div></div></div>`;
  document.body.append(w); document.body.style.overflow = "hidden";
  const close = () => { w.classList.add("bye"); document.body.style.overflow = ""; setTimeout(() => w.remove(), 350); S.step = 3; panel(); document.querySelector(".pt")?.scrollIntoView({ behavior: "smooth" }); };
  $("#edit", w).addEventListener("click", close); $("#edit2", w).addEventListener("click", close);
  $("#pay", w).addEventListener("click", () => {
    if ($("#pay", w).classList.contains("busy")) return;   // one bot run at a time (busy also stays on after success)
    $("#edit2", w)?.remove(); pay(w, items, a);              // ?. : "Try again" runs after #edit2 is gone
  });
}
async function pay(w, items, a) {
  const btn = $("#pay", w); btn.classList.add("busy"); btn.textContent = "Filling your Wolt cart…";
  const prog = $("#prog", w); prog.innerHTML = `<div class="card"><b>Filling your Wolt cart…</b><ul class="prog" id="pl"></ul></div>`;
  // save the products actually ordered as the plan's shopping list, so "repeat" re-prices the same products
  const plan = { ...S.plan2, shopping: items.filter((x) => x.qty).map((x) => ({ product_id: x.product_id, qty: x.qty, ingredient: x.ingredient })) };
  let job; try { job = await API.approve({ ...S.basket, items }, plan, a.line); } catch (e) { btn.classList.remove("busy"); btn.textContent = "Try again"; return toast("The bot couldn't start"); }
  let st, shown = 0, misses = 0;
  const fail = (msg) => { btn.classList.remove("busy"); btn.textContent = "Try again"; prog.insertAdjacentHTML("beforeend", `<div class="notice">${esc(msg)}</div>`); };
  for (;;) {
    try { st = await API.status(job.job_id); misses = 0; }
    catch (e) { if (++misses >= 5) return fail("Lost contact with the cart bot. Check your Wolt cart, or try again."); await sleep(1000); continue; }
    const ul = $("#pl", w); st.lines.slice(shown).forEach((l) => ul.insertAdjacentHTML("beforeend", `<li>${esc(l)}</li>`)); shown = st.lines.length; ul.lastElementChild?.scrollIntoView({ block: "nearest" });
    if (st.done) break;
    await sleep(350);
  }
  if (st.error) return fail("The bot stopped before the cart was full. Nothing was paid. Try again.");   // no fake success
  S.step = 5; panel(true);
  if (API.MOCK) {          // demo: mock.js made those lines up; don't pretend a real cart exists
    btn.textContent = "Demo finished";
    prog.insertAdjacentHTML("beforeend", `<div class="notice" style="margin-top:12px"><b>Demo mode:</b> no bot ran and no Wolt cart was filled. To run the real bot, switch to <a href="?mock=0" style="font-weight:600;text-decoration:underline">live mode</a> (needs the backend).</div>`);
    return;
  }
  confetti(); btn.textContent = "Cart ready ✓";
  const url = /^https:\/\/wolt\.com\//.test(st.checkout_url || "") ? st.checkout_url : "https://wolt.com/";   // only ever open Wolt
  // A button, not an automatic window.open(): browsers block pop-ups that aren't a direct click (Brave did, silently)
  prog.insertAdjacentHTML("beforeend", `<div class="redir" style="margin-top:12px"><span class="ring">✓</span><span>Your cart is ready in the Wolt window the bot opened. Pay there, or:<br>
    <a class="cta" href="${esc(url)}" target="_blank" rel="noopener" style="display:inline-block;margin-top:8px;padding:8px 14px;font-size:13.5px">Open Wolt to pay →</a></span></div>`);
  // Our prices are a saved copy of Wolt's, so compare with what the bot read back from Wolt's cart, and say so plainly
  const diffs = [...(st.skipped || []).map((n) => `${n}: not on Wolt right now, not added`), ...(st.changes || [])];
  const off = st.receipt_total_ft != null && st.total_ft != null && Math.abs(st.total_ft - st.receipt_total_ft) >= 1;
  if (diffs.length || off) {
    prog.insertAdjacentHTML("beforeend", `<div class="wcheck warn"><b>Wolt's cart: ${ft(st.total_ft)}</b>${off ? ` (your receipt said ${ft(st.receipt_total_ft)})` : ""}. Wolt's price is what you pay.
      ${diffs.length ? `<ul>${diffs.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}<span>Check the cart in Wolt before paying.</span></div>`);
  } else if (st.receipt_total_ft != null) {
    prog.insertAdjacentHTML("beforeend", `<div class="wcheck ok">Wolt's cart matches your receipt ✓ (${ft(st.total_ft)})</div>`);
  }
}

/* right panel: steps, budget bar, filling bag, products */
function panel(flash) {
  const el = $("#panel"); if (!el) return;
  const steps = `<div class="steps">${["chat", "meals", "products", "receipt", "pay"].map((s, i) => `<div class="${i < S.step ? "on" : ""}"><i></i>${s}</div>`).join("")}</div>`;
  const budget = S.profile?.budget_ft || 25000;
  if (S.step < 3) {
    const days = S.plan?.days || [], est = days.filter((d) => !S.off?.has(d.day)).reduce((s, d) => s + d.price_per_portion_ft * d.servings, 0);
    el.innerHTML = `<div class="ph"><h3>${esc(S.title)}</h3><div><div class="big">${days.length ? "≈ " + ft(est) : "0 Ft"}</div><div class="of">${days.length ? "ingredients estimate" : "tell me what you need"}</div></div></div>
      <div class="bar"><i style="width:${Math.min(100, est / budget * 100)}%"></i></div><div class="prow2"><span>budget ${ft(budget)}</span><b style="${est > budget ? "color:var(--chilli)" : ""}">${!days.length ? "" : est > budget ? "over by " + ft(est - budget) : ft(budget - est) + " to spare"}</b></div>${steps}
      ${days.length ? `<div class="week">${days.map((d, i) => `<div style="${S.off?.has(d.day) ? "opacity:.35;text-decoration:line-through" : ""}"><span><i style="background:${COLORS[i % 7]}"></i><b style="font-size:11px;color:var(--mut);margin-right:6px">${esc(d.day).toUpperCase()}</b>${esc(d.meal)}</span><b>${ft(d.price_per_portion_ft)}</b></div>`).join("")}</div>` : ""}
      <div class="bigbag" style="margin-top:auto">${bag(0, -0.9).replace('width="200" height="230"', 'width="170" height="196"')}</div>
      ${days.length ? `<button class="cta" id="pc">Show products →</button>` : `<div class="card" style="font-size:13px;color:var(--mut)">1 · chat: who, budget, what you don't eat<br>2 · pick meals<br>3 · check products &amp; amounts<br>4 · receipt → pay in Wolt</div>`}`;
    $("#pc", el)?.addEventListener("click", showProducts);
    return;
  }
  const b = S.basket, n = b.items.filter((x) => x.qty).length, c = b.checks || {};
  el.innerHTML = `<div class="ph"><h3>Basket (${n})</h3><div><div class="big ${flash ? "flash" : ""}">${ft(b.total_ft)}</div><div class="of">of ${ft(b.budget_ft)} budget</div></div></div>
    <div class="bar"><i style="width:${Math.min(100, b.total_ft / b.budget_ft * 100)}%;${b.total_ft > b.budget_ft ? "background:var(--chilli)" : ""}"></i></div>
    <div class="prow2"><span>Wolt Market</span><b style="${b.saved_ft < 0 ? "color:var(--chilli)" : ""}">${b.saved_ft < 0 ? "over by " + ft(-b.saved_ft) : "saved " + ft(b.saved_ft)}</b></div>
    <div class="checks"><span class="chk" style="${c.under_budget ? "" : "background:#F9D9DF;color:var(--chilli)"}">${c.under_budget ? "✓" : "✕"} under budget</span><span class="chk">${c.allergens_ok === false ? "✕" : "✓"} allergens ok</span><span class="chk">${c.min_order_ok ? "✓" : "✕"} min order</span></div>${steps}
    <div class="minis">${b.items.map((x, i) => [x, i]).filter(([x]) => x.qty).map(([x, i], k) => miniHTML(x, i, Math.min(k, 9) * .04)).join("")}</div>
    ${S.step === 3 ? `<button class="cta" id="pr" style="margin-top:auto">See receipt →</button>` : ""}`;
  $("#pr", el)?.addEventListener("click", showReceipt);
}
const miniPrice = (x) => `${ft(x.line_total_ft)}<span style="color:var(--mut)">${x.qty}×</span>`;
const miniHTML = (x, i, delay) => `<div class="mini" data-i="${i}" style="animation-delay:${delay}s">${x.image ? `<img src="${esc(x.image)}" alt="">` : ""}<div class="n">${esc(x.name.split(",")[0])}</div><div class="p">${miniPrice(x)}</div></div>`;

/* ───────────── My Bags ───────────── */
const BANDS = [["var(--farm)", "var(--lgreen)"], ["var(--chilli)", "var(--light)"], ["var(--lettuce)", "var(--light)"], ["var(--lgreen)", "var(--farm)"], ["var(--lemon)", "var(--chilli)"], ["var(--pumpkin)", "var(--chilli)"]];
const fmtD = (s) => new Date(s + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
async function bagsView() {
  view.className = "pg bagsp"; view.innerHTML = `<div class="mbh"><div><h1 style="font-size:54px;font-weight:700;letter-spacing:-.045em;line-height:1">My Bags</h1><p>Manage your shopping lists and track your purchases</p></div></div>`;
  let h, sm; const my = viewSeq;
  try { [h, sm] = await Promise.all([API.history(), API.summary()]); } catch (e) { h = null; }
  if (my !== viewSeq) return;                      // the user went elsewhere meanwhile: don't paint over that page
  if (!h?.length) {                                // nothing to show yet (or the server is down): no crash on h[0]
    view.insertAdjacentHTML("beforeend", `<div class="card" style="max-width:460px;margin:40px auto;text-align:center;padding:28px">
      <div style="width:150px;margin:0 auto 10px">${bag(0, -0.9)}</div>
      <h3 style="margin:0 0 6px">${h ? "No bags yet" : "Couldn't load your bags"}</h3>
      <p style="color:var(--mut);margin:0 0 18px">${h ? "Your orders show up here once DoorBell has filled a Wolt cart for you." : "Check that the DoorBell server is running, then try again."}</p>
      <button class="cta" id="bstart">${h ? "Start an order →" : "Try again"}</button></div>`);
    $("#bstart").addEventListener("click", () => (h ? (location.hash = "#chat") : bagsView()));
    return;
  }
  let mode = "monthly", sel = 0;
  const draw = () => {
    const spent = mode === "monthly" ? sm.last_30_days.spent_ft : (sm.weeks.at(-1)?.spent_ft || 0);
    const bud = mode === "monthly" ? sm.last_30_days.budget_ft : (sm.weeks.at(-1)?.budget_ft || 25000);
    const maxW = Math.max(...sm.weeks.map((w) => w.spent_ft), 1), e = h[sel];
    view.innerHTML = `<div class="mbh"><div><h1>My Bags</h1><p>Manage your shopping lists and track your purchases</p></div>
      <span class="seg"><b data-m="weekly" class="${mode === "weekly" ? "on" : ""}">Weekly</b><b data-m="monthly" class="${mode === "monthly" ? "on" : ""}">Monthly</b></span></div>
      <div class="mbg"><div class="fan">${h.slice(0, 6).map((x, i) => { const [bg, fg] = BANDS[i % 6];
        return `<div class="band ${i === sel ? "sel" : ""}" data-i="${i}" style="top:${i * 96 + (i > sel ? 44 : 0)}px;background:${bg};color:${fg};--a:${i % 2 ? 0 : 3}%;--b:${[10, 4, 0, 10, 2, 8][i]}%;--c:${[0, 4, 2, 6, 0, 5][i]}%;z-index:${i === sel ? 9 : i};transform:rotate(${[-1.2, .8, -.6, 1, -.8, .6][i]}deg);animation-delay:${i * .07}s">
          <h4>Weekly meal prep</h4><div class="s">${fmtD(x.week_start)}–${fmtD(x.week_end)} · ${x.items.length} products</div>${i === sel ? `<span class="tg">${x.meals.length} meals · saved ${ft(x.saved_ft)}</span>` : ""}<span class="num">${String(Math.round(x.total_ft)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")}<span style="font-size:20px"> Ft</span></span></div>`; }).join("")}</div>
      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="stat"><div class="k">Spent ${mode === "monthly" ? "in the last 30 days" : "this week"}</div><div class="v">${ft(spent)}</div><div class="bar" style="margin-top:10px"><i style="width:${Math.min(100, spent / bud * 100)}%"></i></div><div class="prow2" style="margin-top:6px"><span>budget ${ft(bud)}</span><b style="${spent > bud ? "color:var(--chilli)" : ""}">${spent > bud ? "over by " + ft(spent - bud) : ft(bud - spent) + " left"}</b></div></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px"><div class="stat" style="animation-delay:.08s"><div class="k">Orders</div><div class="v">${mode === "monthly" ? sm.last_30_days.orders : 1}</div></div><div class="stat" style="animation-delay:.12s"><div class="k">Per meal</div><div class="v">${String(sm.avg_per_meal_ft)}<span style="font-size:22px"> Ft</span></div></div></div>
        <div class="stat" style="animation-delay:.16s"><div class="k">Last 6 weeks</div><div class="mbar">${sm.weeks.map((w, i) => `<div><i style="height:${w.spent_ft / maxW * 110}px;background:${COLORS[(i + 2) % 7]};animation-delay:${i * .07}s"></i>${fmtD(w.week_start)}</div>`).join("")}</div></div>
        <div class="stat" style="animation-delay:.2s"><div class="k">Money kept under budget</div><div class="v" style="color:var(--lettuce)">${ft(sm.saved_total_ft)}</div><div class="prow2" style="margin-top:4px"><span>across your last ${h.length} orders: what you didn't spend of each week's budget</span></div></div></div>
      <div class="flipw"><div class="flip"><div class="face front" style="background:${BANDS[sel % 6][0]};color:${BANDS[sel % 6][1]}"><h3>Weekly meal prep</h3><div class="s">${fmtD(e.week_start)}–${fmtD(e.week_end)}</div><div class="fbig">${ft(e.total_ft)}</div><div class="s">${e.items.length} products · ${e.meals.length} meals</div></div>
        <div class="face back" style="background:${BANDS[sel % 6][0]};color:#fff"><h3>Weekly meal prep</h3><div class="s">${fmtD(e.week_start)}–${fmtD(e.week_end)} · ${e.items.length} products · ${ft(e.total_ft)}</div>
          <span class="seg ftab"><b data-t="meals" class="on">Meals</b><b data-t="receipt">Receipt</b></span><div class="fbody" id="fbody"></div>
          <div class="bt"><div style="background:rgba(255,255,255,.18);cursor:pointer" id="rep">Repeat order</div><div style="background:#fff;color:var(--ink);cursor:pointer" id="cp">Copy list</div></div></div></div></div></div>`;
    const fb = (tab) => { $("#fbody").innerHTML = tab === "meals"
        ? e.meals.map((m, i) => `<div class="fm" style="animation-delay:${i * .05}s"><span class="fp">${plate(plateFor(m.meal, i))}</span><b>${esc(m.day).toUpperCase()}</b><span>${esc(m.meal)}</span></div>`).join("")
        : `<div class="frc">${e.items.map((x) => `<div class="l"><span>${x.qty}× ${esc(x.name.split(",")[0].slice(0, 26).toLowerCase())}</span><span>${ft(x.line_total_ft)}</span></div>`).join("")}<div class="hr"></div><div class="l tot"><span>TOTAL</span><span>${ft(e.total_ft)}</span></div><div class="l"><span>saved</span><span>${ft(e.saved_ft)}</span></div></div>`;
      view.querySelectorAll(".ftab b").forEach((x) => x.classList.toggle("on", x.dataset.t === tab)); };
    fb("meals"); view.querySelectorAll(".ftab b").forEach((x) => x.addEventListener("click", () => fb(x.dataset.t)));
    view.querySelectorAll(".band").forEach((b) => b.addEventListener("click", () => { sel = +b.dataset.i; draw(); }));
    view.querySelectorAll(".mbh .seg b").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.m; draw(); }));
    $("#cp").addEventListener("click", () => { navigator.clipboard?.writeText(e.items.map((x) => `${x.qty}× ${x.name} — ${ft(x.line_total_ft)}`).join("\n")).then(() => toast("List copied"), () => toast("Couldn't copy")); });
    $("#rep").addEventListener("click", async () => { if (!repeatable(e)) return toast("This order has no saved meal plan to repeat"); location.hash = "#chat"; await sleep(50); S = { title: "Repeat order", msgs: [], profile: { budget_ft: e.budget_ft, people: 2 }, plan: e.plan, step: 2 }; convView(); add(me("Repeat this order")); showMeals(); });
  };
  draw();
}

/* ───────────── Account ───────────── */
async function accountView() {
  view.className = "pg";
  let u; const my = viewSeq;
  try { u = user = await API.getProfile(); }
  catch (e) { if (my !== viewSeq) return; view.innerHTML = `<div class="card" style="max-width:460px;margin:60px auto;text-align:center;padding:28px"><h3 style="margin:0 0 6px">Couldn't load your account</h3><p style="color:var(--mut);margin:0 0 18px">Check that the DoorBell server is running.</p><button class="cta" id="aretry">Try again</button></div>`; $("#aretry").addEventListener("click", accountView); return; }
  if (my !== viewSeq) return;                      // the user went elsewhere meanwhile: don't paint over that page
  const p = u.prefs || {};
  const tags = (arr, cls) => (arr || []).map((t) => `<span class="tag ${cls}">${esc(t)}</span>`).join("");
  view.innerHTML = `<div class="accp">
    <div class="prof" style="grid-row:span 3"><div class="big">${esc((u.name || "A")[0])}</div><h2>${esc(u.name)}</h2><div class="l">${u.wolt_connected ? "Wolt connected ✓" : "Wolt not connected"}</div>
      <label class="field">Name<input id="f-name" value="${esc(u.name)}"></label><label class="field">Email<input id="f-email" value="${esc(u.email)}"></label><label class="field">Phone<input id="f-phone" value="${esc(u.phone)}"></label>
      <div style="margin-top:auto;display:grid;place-items:center">${bag(1, -1.6).replace('width="200" height="230"', 'width="150" height="172"')}</div></div>
    <div class="sec"><h3>Delivery addresses</h3>${(u.addresses || []).map((a, i) => `<div class="addr"><div class="ic" style="background:${["var(--light)", "#FDE8C9", "#F9D9DF"][i % 3]}">${["⌂", "W", "♥"][i % 3]}</div><div class="t"><b>${esc(a.label)}</b><span>${esc(a.line)}${a.note ? " · " + esc(a.note) : ""}</span></div>${a.default ? `<span class="def">default</span>` : `<button class="chip" data-def="${i}" style="padding:5px 10px;font-size:12px">make default</button>`}</div>`).join("")}</div>
    <div class="sec"><h3>Budget</h3><label class="field">Weekly groceries (Ft)<input id="f-wb" type="number" value="${p.budget_ft || 25000}"></label><label class="field">Monthly limit (Ft)<input id="f-mb" type="number" value="${u.monthly_budget_ft || 100000}"></label></div>
    <div class="sec"><h3>Household &amp; food</h3><label class="field">People<input id="f-pp" type="number" value="${p.people || 2}"></label><label class="field">Max cooking time (min)<input id="f-cm" type="number" value="${p.cook_minutes || 40}"></label>
      <div style="font-size:12.5px;font-weight:700;color:var(--mut);margin:6px 0">Never buy</div><div class="tags">${tags(p.allergies, "no") || `<span class="tag">nothing yet</span>`}</div>
      <div style="font-size:12.5px;font-weight:700;color:var(--mut);margin:12px 0 6px">We love</div><div class="tags">${tags(u.cuisines?.length ? u.cuisines : p.likes, "yes")}</div></div>
    <div class="sec"><h3>Notifications</h3><div class="kvrow"><span>Weekly plan reminder</span><b>${esc(u.notify || "Friday 18:00")}</b></div><div class="kvrow"><span>When the Wolt cart is ready</span><span class="tog"></span></div><div class="kvrow"><span>Monthly spending summary</span><span class="tog off" id="tg"></span></div>
      <button class="cta save" id="save" style="width:100%">Save changes</button></div></div>`;
  $("#tg").addEventListener("click", (e) => e.target.classList.toggle("off"));
  view.querySelectorAll("[data-def]").forEach((b) => b.addEventListener("click", async () => { u.addresses.forEach((a, i) => (a.default = i === +b.dataset.def)); try { user = await API.saveProfile(u); } catch (e) { return toast("Couldn't save, try again"); } toast("Default address changed"); accountView(); }));
  $("#save").addEventListener("click", async () => {
    Object.assign(u, { name: $("#f-name").value, email: $("#f-email").value, phone: $("#f-phone").value, monthly_budget_ft: +$("#f-mb").value });
    u.prefs = { ...p, budget_ft: +$("#f-wb").value, people: +$("#f-pp").value, cook_minutes: +$("#f-cm").value };
    try { user = await API.saveProfile(u); } catch (e) { return toast("Couldn't save your changes, try again"); }
    $("#av").textContent = (u.name || "A")[0]; toast("Saved ✓");
  });
}

/* ───────────── routing ───────────── */
let viewSeq = 0;                                      // bumped on every page change; slow pages check it
function route() {
  viewSeq++;
  stopRequest();                                      // leaving the conversation: don't let Claude keep working
  const r = (location.hash || "#chat").slice(1);
  document.querySelectorAll(".top [data-r]").forEach((a) => a.classList.toggle("on", a.dataset.r === r));
  window.scrollTo(0, 0);
  if (r === "bags") bagsView(); else if (r === "account") accountView(); else startView();
}
addEventListener("hashchange", route); route();
}
document.querySelector('.top [data-r="chat"]').addEventListener("click", () => { if ((location.hash || "#chat") === "#chat") setTimeout(() => dispatchEvent(new HashChangeEvent("hashchange")), 0); });

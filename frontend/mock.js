/*
 * Mock backend, used when API.MOCK is true. Follows the contract in api.js.
 * Basket prices are real: products are looked up in ../data/wolt_market_catalog.json.
 */
(function () {
  // resolved from this script's own location, so it works from frontend/ and frontend/site/
  const CATALOG_URL = new URL("../data/wolt_market_catalog.json", document.currentScript.src).href;
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ── Chat: rebuilds the profile from all user messages each turn (stateless, like the API) ──
  const QUESTIONS = [
    ["people", "How many people am I shopping for?", ["Just me", "2 people", "3 people", "4 people"]],
    ["budget_ft", "What's your weekly grocery budget?", ["15 000 Ft", "25 000 Ft", "35 000 Ft", "50 000 Ft"]],
    ["meals", "Which meals should I plan?", ["Dinner only", "Lunch + dinner", "All three"]],
    // several answers are common here and a chip sends just one, so no chips: the user types the list
    ["allergies", "Any allergies or diet? List all that apply (e.g. nuts, lactose, vegetarian), or say none.", []],
    ["likes", "Anything you love to eat? List as many as you like.", []],
    ["cook_minutes", "How much time for cooking on a weekday?", ["15 min", "30 min", "45 min", "1 hour"]],
  ];

  function parseProfile(messages) {
    const p = {};
    const asked = [];
    let lastQ = null;
    for (const m of messages) {
      if (m.role === "assistant") {
        lastQ = QUESTIONS.find((q) => m.content.includes(q[1]));
        continue;
      }
      const t = m.content.toLowerCase();
      // budget: "25000", "25 000 ft", "25k"
      const b = t.match(/(\d[\d\s.]{2,})\s*(ft|huf|forint)?/) || t.match(/(\d+)\s*k\b/);
      if (b) {
        let n = parseInt(b[1].replace(/[\s.]/g, ""), 10);
        if (/\d+\s*k\b/.test(t) && n < 1000) n *= 1000;
        if (n >= 3000) p.budget_ft = n;
      }
      const ppl = t.match(/(\d+)\s*(people|persons?|of us|adults?)/) || (/just me|alone|myself/.test(t) && ["", "1"]);
      if (ppl) p.people = parseInt(ppl[1], 10);
      if (/all three|breakfast/.test(t)) p.meals = ["breakfast", "lunch", "dinner"];
      else if (/lunch/.test(t)) p.meals = ["lunch", "dinner"];
      else if (/dinner/.test(t)) p.meals = ["dinner"];
      const alg = ["nuts", "lactose", "gluten", "fish", "eggs"].filter((a) => t.includes(a.replace(/s$/, "")));
      if (alg.length) p.allergies = alg;
      if (/vegetarian|vegan/.test(t)) { p.diet = /vegan/.test(t) ? "vegan" : "vegetarian"; p.allergies = p.allergies || []; }
      if (/\bnone\b|no allerg|nothing/.test(t) && lastQ && lastQ[0] === "allergies") p.allergies = [];
      const min = t.match(/(\d+)\s*(min|minutes)/) || (/1 hour|an hour/.test(t) && ["", "60"]);
      if (min) p.cook_minutes = parseInt(min[1], 10);
      const likes = ["chicken", "pasta", "hungarian", "fish", "pork", "rice", "soup", "anything"].filter((l) => t.includes(l));
      if (likes.length) p.likes = likes;
      // a plain number answers the question just asked
      if (lastQ && /^\s*\d+\s*$/.test(t)) {
        const n = parseInt(t, 10);
        if (lastQ[0] === "people") p.people = n;
        if (lastQ[0] === "budget_ft") p.budget_ft = n;
        if (lastQ[0] === "cook_minutes") p.cook_minutes = n;
      }
      if (lastQ) asked.push(lastQ[0]);
    }
    return p;
  }

  // body.profile (optional) = the saved preferences; the chat only asks for what is missing/changed
  function chat({ messages, profile: saved }) {
    const profile = Object.assign({}, saved || {}, parseProfile(messages));
    profile.diet = profile.diet || "any";
    const missing = QUESTIONS.find(([k]) => profile[k] === undefined);
    if (missing) {
      const first = !messages.some((m) => m.role === "assistant");
      return {
        reply: (first ? "Hi! I'm DoorBell 🔔 I'll plan your week and fill your Wolt cart. " : "") + missing[1],
        quick_replies: missing[2],
        profile,
        done: false,
      };
    }
    const fresh = !messages.some((m) => m.role === "user");
    return { reply: fresh ? "Welcome back! Same as usual this week?" : "Great, here's what I understood:", profile, done: true };
  }

  // ── Plan ──
  const MEALS = [
    { meal: "Chicken paprikash with rice", cook_minutes: 40, price_per_portion_ft: 780,
      ingredients: [["chicken legs", 0.4, "kg"], ["rice", 100, "g"], ["red onion", 1, "pc"], ["sour cream", 80, "g"]] },
    { meal: "Spaghetti bolognese", cook_minutes: 30, price_per_portion_ft: 690,
      ingredients: [["minced pork", 250, "g"], ["spaghetti", 125, "g"], ["tomatoes", 150, "g"], ["garlic", 1, "clove"]] },
    { meal: "Chicken breast, roast potatoes & carrots", cook_minutes: 35, price_per_portion_ft: 820,
      ingredients: [["chicken breast", 200, "g"], ["potatoes", 250, "g"], ["carrots", 150, "g"]] },
    { meal: "Cabbage pasta (káposztás tészta)", cook_minutes: 25, price_per_portion_ft: 340,
      ingredients: [["white cabbage", 400, "g"], ["farfalle", 125, "g"], ["red onion", 0.5, "pc"]] },
    { meal: "Salmon, rice & cucumber salad", cook_minutes: 20, price_per_portion_ft: 1450,
      ingredients: [["salmon fillet", 160, "g"], ["rice", 80, "g"], ["cucumber", 0.5, "pc"], ["sour cream", 40, "g"]] },
    { meal: "Mushroom omelette with toast", cook_minutes: 15, price_per_portion_ft: 520,
      ingredients: [["eggs", 3, "pc"], ["mushrooms", 125, "g"], ["toast bread", 2, "slices"]] },
    { meal: "Pork & potato stew (pörkölt)", cook_minutes: 60, price_per_portion_ft: 760,
      ingredients: [["diced pork", 250, "g"], ["potatoes", 250, "g"], ["red onion", 1, "pc"], ["hot pepper", 0.5, "pc"]] },
  ];
  const ALT_MEALS = [
    { meal: "Tomato & garlic fusilli", cook_minutes: 20, price_per_portion_ft: 420,
      ingredients: [["fusilli", 125, "g"], ["tomatoes", 200, "g"], ["garlic", 2, "clove"]] },
    { meal: "Chicken & mushroom rice", cook_minutes: 30, price_per_portion_ft: 760,
      ingredients: [["chicken breast", 150, "g"], ["mushrooms", 125, "g"], ["rice", 90, "g"]] },
    { meal: "Potato paprikash with eggs", cook_minutes: 35, price_per_portion_ft: 380,
      ingredients: [["potatoes", 300, "g"], ["red onion", 0.5, "pc"], ["eggs", 1, "pc"], ["hot pepper", 0.5, "pc"]] },
  ];
  const mk = (m, day, servings) => ({
    day, servings, meal: m.meal, cook_minutes: m.cook_minutes, price_per_portion_ft: m.price_per_portion_ft,
    ingredients: m.ingredients.map(([name, qty, unit]) => ({ name, qty: +(qty * servings).toFixed(2), unit })),
  });

  function plan({ profile }) {
    const s = profile.people || 2;
    return { days: DAYS.map((d, i) => mk(MEALS[i], d, s)) };
  }

  let swapN = 0;
  function swap({ profile, plan, day }) {
    const s = profile.people || 2;
    const used = new Set(plan.days.map((d) => d.meal));
    const pool = [...ALT_MEALS, ...MEALS].filter((m) => !used.has(m.meal));
    const pick = pool[swapN++ % pool.length];
    return { days: plan.days.map((d) => (d.day === day ? mk(pick, day, s) : d)) };
  }

  // ── Basket: ingredient -> real Wolt product (regex on catalog names), packs needed ──
  const PRODUCT_FOR = {
    "chicken legs": [/csirke alsócomb/i, 0.75, "kg"],
    "chicken breast": [/csirkemell filé \(vákuum/i, 800, "g"],
    "minced pork": [/darált sertéshús, 500/i, 500, "g"],
    "diced pork": [/kockára vágott sertéscomb/i, 500, "g"],
    "salmon fillet": [/norvég lazacfilé, 160/i, 160, "g"],
    rice: [/hosszúszemű rizs/i, 1000, "g"],
    spaghetti: [/Gyermelyi spagetti/i, 500, "g"],
    farfalle: [/Farfalle/i, 500, "g"],
    fusilli: [/Fusilli/i, 500, "g"],
    tomatoes: [/^Paradicsom, 300/i, 300, "g"],
    potatoes: [/Parázs burgonya/i, 500, "g"],
    carrots: [/^Sárgarépa, 500/i, 500, "g"],
    "red onion": [/Lilahagyma, 500/i, 5, "pc"],
    garlic: [/^Fokhagyma/i, 8, "clove"],
    "white cabbage": [/Fejes káposzta/i, 1600, "g"],
    cucumber: [/Kígyóuborka/i, 1, "pc"],
    "sour cream": [/tejföl 20%, 330/i, 330, "g"],
    eggs: [/Farm Prémium GMO mentes farm tojás M, 10/i, 10, "pc"],
    mushrooms: [/Csiperke gomba fehér, 500/i, 500, "g"],
    "toast bread": [/^Ceres toastkenyér, 500/i, 20, "slices"],
    "hot pepper": [/Hegyes erős paprika/i, 1, "pc"],
  };

  let catalog = null;
  async function loadCatalog() {
    if (!catalog) catalog = (await (await fetch(CATALOG_URL)).json()).products;
    return catalog;
  }

  async function basket({ profile, plan }) {
    const products = await loadCatalog();
    const need = {};
    for (const d of plan.days)
      for (const ing of d.ingredients) {
        let q = ing.qty;
        if (ing.unit === "kg" && PRODUCT_FOR[ing.name]?.[2] === "g") q *= 1000;
        need[ing.name] = (need[ing.name] || 0) + q;
      }
    const items = [];
    for (const [name, qty] of Object.entries(need)) {
      const spec = PRODUCT_FOR[name];
      const p = spec && products.find((x) => spec[0].test(x.name) && x.available);
      if (!p) continue;
      const packs = Math.max(1, Math.ceil(qty / spec[1] - 0.05));
      items.push({ product_id: p.id, ingredient: name, name: p.name, qty: packs, price_ft: Math.round(p.price_ft),
                   line_total_ft: Math.round(p.price_ft * packs), url: p.url, image: p.image });
    }
    const total_ft = items.reduce((s, i) => s + i.line_total_ft, 0);
    const budget_ft = profile.budget_ft || 25000;
    const allergies = profile.allergies || [];
    const notices = [];
    if (allergies.includes("nuts"))
      notices.push("Blocked: walnut kernels (Tisztított dióbél) contain nuts, swapped to cucumber salad.");
    else notices.push("Swapped: cherry tomatoes → regular tomatoes (Paradicsom, 300 g), same recipe, 300 Ft cheaper.");
    return {
      items, total_ft, budget_ft, saved_ft: Math.max(0, budget_ft - total_ft),
      checks: { under_budget: total_ft <= budget_ft, allergens_ok: true, min_order_ok: total_ft >= 4500 },
      notices,
    };
  }

  // ── Cart filling job (the real one is the Playwright bot in bot/wolt_cart.py) ──
  const jobs = {};
  function approve({ basket, plan, address }) {
    const id = "job_" + Math.random().toString(36).slice(2, 8);
    jobs[id] = { basket, plan, address, started: Date.now() };
    return { job_id: id };
  }

  function status(id) {
    const job = jobs[id];
    if (!job) return { lines: ["Unknown job"], done: true };
    const items = job.basket.items;
    const n = Math.min(items.length + 2, Math.floor((Date.now() - job.started) / 450));
    const lines = ["Opening Wolt Market Lehel… ✓"];
    items.slice(0, Math.max(0, n - 1)).forEach((it) => lines.push(`Adding ${it.qty}× ${short(it.name)}… ✓`));
    const done = n >= items.length + 2;
    if (done && !job.saved) { job.saved = true; addHistory(job); }
    if (n > items.length) lines.push("Checking the cart total… ✓");
    return { lines, done, total_ft: job.basket.total_ft,
             checkout_url: done ? "https://wolt.com/hu/hun/budapest/venue/wolt-market-lehel" : undefined };
  }
  const short = (s) => s.split(",")[0];

  // ── Profile, history, summary (stored in this browser's localStorage in demo mode) ──
  const UKEY = "doorbell_mock_user_v1", HKEY = "doorbell_mock_history_v1";
  const DEMO_USER = {
    name: "Anna", email: "anna@example.com", phone: "",
    addresses: [{ id: "a1", label: "Home", line: "Lehel utca 1, 1134 Budapest", note: "3rd floor, door 12", default: true }],
    prefs: { people: 2, budget_ft: 25000, meals: ["dinner"], allergies: [], diet: "any", likes: ["chicken", "hungarian"], cook_minutes: 30 },
    monthly_budget_ft: 100000, dislikes: ["mushrooms"], cuisines: ["Hungarian", "Italian"],
    wolt_connected: true, notify: "Friday 18:00",
  };
  const getUser = () => JSON.parse(localStorage.getItem(UKEY) || "null") || DEMO_USER;
  function putUser({ user }) { localStorage.setItem(UKEY, JSON.stringify(user)); return user; }

  const iso = (d) => d.toISOString().slice(0, 10);
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));

  async function loadHistory() {
    const saved = JSON.parse(localStorage.getItem(HKEY) || "null");
    if (saved) return saved;
    const pool = [...MEALS, ...ALT_MEALS], h = [];
    const thisMonday = mondayOf(new Date());
    for (let w = 6; w >= 1; w--) {
      const start = addDays(thisMonday, -7 * w);
      const p = { days: DAYS.map((d, i) => mk(pool[(i + w * 3) % pool.length], d, 2)) };
      const b = await basket({ profile: { budget_ft: 25000 }, plan: p });
      h.unshift(entry(start, p, b.items, 25000, DEMO_USER.addresses[0].line));
    }
    localStorage.setItem(HKEY, JSON.stringify(h));
    return h;
  }
  function entry(start, p, items, budget, address) {
    const total = items.reduce((s, i) => s + i.line_total_ft, 0);
    return { id: "wk_" + iso(start) + "_" + Math.random().toString(36).slice(2, 5), week_start: iso(start), week_end: iso(addDays(start, 6)),
      meals: (p?.days || []).map((d) => ({ day: d.day, meal: d.meal })), plan: p,
      items: items.map(({ product_id, name, qty, price_ft, line_total_ft, image, url }) => ({ product_id, name, qty, price_ft, line_total_ft, image, url })),
      total_ft: total, budget_ft: budget, saved_ft: Math.max(0, budget - total), status: "delivered", address };
  }
  async function addHistory(job) {
    const h = await loadHistory();
    h.unshift(entry(mondayOf(new Date()), job.plan, job.basket.items, job.basket.budget_ft || 25000, job.address));
    localStorage.setItem(HKEY, JSON.stringify(h));
  }
  async function summary() {
    const h = await loadHistory();
    const last6 = h.slice(0, 6).reverse();
    const cutoff = iso(addDays(new Date(), -30));
    const month = h.filter((e) => e.week_end >= cutoff);
    const spent = (arr) => arr.reduce((s, e) => s + e.total_ft, 0);
    const meals = h.reduce((s, e) => s + (e.meals.length || 7), 0);
    return {
      weeks: last6.map((e) => ({ week_start: e.week_start, spent_ft: e.total_ft, budget_ft: e.budget_ft })),
      last_30_days: { spent_ft: spent(month), orders: month.length, budget_ft: getUser().monthly_budget_ft || 100000 },
      avg_per_meal_ft: meals ? Math.round(spent(h) / meals) : 0,
      saved_total_ft: h.reduce((s, e) => s + e.saved_ft, 0),
      orders_total: h.length,
    };
  }

  async function handle(method, path, body) {
    await sleep(path.startsWith("/status") ? 120 : 450); // feel like a network
    if (path === "/profile") return method === "PUT" ? putUser(body) : getUser();
    if (path === "/history") return loadHistory();
    if (path === "/summary") return summary();
    if (path === "/chat") return chat(body);
    if (path === "/plan") return plan(body);
    if (path === "/plan/swap") return swap(body);
    if (path === "/basket") return basket(body);
    if (path === "/approve") return approve(body);
    if (path.startsWith("/status/")) return status(decodeURIComponent(path.slice(8)));
    throw new Error("Mock: no handler for " + method + " " + path);
  }

  window.Mock = { handle, CATALOG_URL, loadCatalog };
})();

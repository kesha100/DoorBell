/*
 * DoorBell API client.
 *
 * MOCK = true  -> everything is answered by mock.js in the browser (no backend needed).
 * MOCK = false -> real calls to API_BASE (the FastAPI backend).
 * Override without editing: add ?mock=0 and/or ?api=http://192.168.1.20:8000 to the URL
 * (remembered in localStorage; ?mock=1 switches back).
 * chat/plan/swap/basket accept an optional last argument { signal } to stop a request (Stop button);
 * the backend notices the closed connection and stops the Claude call.
 *
 * ── API CONTRACT (backend must match this; all bodies are JSON) ─────────────────────────
 *
 * POST /chat
 *   req  { messages: [{ role: "user"|"assistant", content: string }],
 *          profile?: Profile }               // saved preferences: only ask what is missing/changed
 *   res  { reply: string,                 // next AI message (a follow-up question or summary)
 *          quick_replies?: string[],      // optional tap suggestions for the user
 *          profile?: Profile,             // fields understood so far
 *          done: boolean }                // true when all fields are known -> show summary card
 *
 *   Profile = { budget_ft: number, people: number, meals: string[],   // e.g. ["dinner"]
 *               allergies: string[], diet: string, likes: string[], cook_minutes: number }
 *
 * POST /plan
 *   req  { profile: Profile }
 *   res  Plan = { days: [ { day: "Mon", meal: string, servings: number,
 *                           ingredients: [{ name, qty, unit }],
 *                           price_per_portion_ft: number, cook_minutes: number } ] }   // 7 days
 *
 * POST /plan/swap
 *   req  { profile: Profile, plan: Plan, day: "Mon" }
 *   res  Plan                                // same plan, that day replaced
 *
 * POST /basket
 *   req  { profile: Profile, plan: Plan }
 *   res  { items: [{ product_id, name, qty, price_ft, line_total_ft, url,
 *                    image?, ingredient? }],   // optional: photo URL, plan ingredient it covers
 *          total_ft, budget_ft, saved_ft,
 *          checks: { under_budget: bool, allergens_ok: bool, min_order_ok: bool },
 *          notices: string[] }              // e.g. "Blocked: … contains nuts, swapped to …"
 *
 * POST /approve
 *   req  { basket, plan?, address? }         // basket from /basket (after user edits), the plan, delivery address line
 *   res  { job_id: string }                  // the bot starts filling the Wolt cart
 *
 * GET  /status/{job_id}
 *   res  { lines: string[],                  // e.g. "Adding Mizo milk… ✓"
 *          done: boolean,
 *          checkout_url?: string,            // Wolt cart/venue link when done
 *          total_ft?: number,                // Wolt's own cart total when done (what the user pays)
 *          receipt_total_ft?: number,        // what the receipt said
 *          skipped?: string[],               // products no longer on Wolt, so not added
 *          changes?: string[] }              // Wolt's cart vs the receipt: price changes, short quantities
 *
 * ── optional account endpoints (mobile app; mocked in localStorage in demo mode) ──
 *
 * GET  /profile   res  User
 * PUT  /profile   req  { user: User }   res  User
 *   User = { name, email, phone,
 *            addresses: [{ id, label, line, note, default: bool }],     // default one is used for the Wolt order
 *            prefs: Profile,                                            // what the chat/plan use
 *            monthly_budget_ft, dislikes: string[], cuisines: string[],
 *            wolt_connected: bool, notify: "Friday 18:00" }
 *
 * GET  /history   res  [ { id, week_start: "2026-11-24", week_end, meals: [{ day, meal }], plan: Plan,
 *                          items: [basket items], total_ft, budget_ft, saved_ft, status: "delivered", address } ]  // newest first
 *
 * GET  /summary   res  { weeks: [{ week_start, spent_ft, budget_ft }],   // last 6, oldest first
 *                        last_30_days: { spent_ft, orders, budget_ft },
 *                        avg_per_meal_ft, saved_total_ft, orders_total }
 * ─────────────────────────────────────────────────────────────────────────────────────────
 */
(function () {
  const qs = new URLSearchParams(location.search);
  if (qs.has("mock")) localStorage.setItem("db_mock", qs.get("mock"));
  // ?api= is remembered, so a crafted link could send all your data to someone else's server for good.
  // Accept only this computer or a local-network address (e.g. the backend on another laptop on the same Wi-Fi).
  const localApi = (v) => {
    try {
      const u = new URL(v);
      return /^https?:$/.test(u.protocol) && /^(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9-]+\.local)$/i.test(u.hostname);
    } catch (e) { return false; }
  };
  if (qs.has("api") && localApi(qs.get("api"))) localStorage.setItem("db_api", qs.get("api"));

  const MOCK = (localStorage.getItem("db_mock") ?? "1") !== "0";
  const saved = localStorage.getItem("db_api");
  const API_BASE = saved && localApi(saved) ? saved.replace(/\/+$/, "") : "http://localhost:8000";

  // Stop: rejects with an AbortError as soon as `signal` fires (the demo mock can't be aborted itself)
  const abortable = (p, signal) => !signal ? p : new Promise((resolve, reject) => {
    const stop = () => reject(new DOMException("Stopped", "AbortError"));
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    p.then(resolve, reject);
  });

  async function call(method, path, body, signal) {
    if (MOCK) return abortable(window.Mock.handle(method, path, body), signal);
    const res = await fetch(API_BASE + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal,   // aborting closes the connection, and the backend then stops the Claude call
    });
    if (!res.ok) throw new Error(`${method} ${path} -> HTTP ${res.status}`);
    return res.json();
  }

  window.API = {
    MOCK,
    API_BASE,
    // the Claude-backed calls take an optional last argument { signal } (an AbortController's) for a Stop button
    chat: (messages, profile, opts) => call("POST", "/chat", profile ? { messages, profile } : { messages }, opts?.signal),
    plan: (profile, opts) => call("POST", "/plan", { profile }, opts?.signal),
    swap: (profile, plan, day, opts) => call("POST", "/plan/swap", { profile, plan, day }, opts?.signal),
    basket: (profile, plan, opts) => call("POST", "/basket", { profile, plan }, opts?.signal),
    approve: (basket, plan, address) => call("POST", "/approve", { basket, plan, address }),
    getProfile: () => call("GET", "/profile"),
    saveProfile: (user) => call("PUT", "/profile", { user }),
    history: () => call("GET", "/history"),
    summary: () => call("GET", "/summary"),
    status: (jobId) => call("GET", `/status/${encodeURIComponent(jobId)}`),
    // Static Wolt catalogue (data/wolt_market_catalog.json), same in both modes. Used for browsing.
    catalog: () => window.Mock.loadCatalog(),
  };
})();

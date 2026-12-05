/*
 * DoorBell API client.
 *
 * MOCK = true  -> everything is answered by mock.js in the browser (no backend needed).
 * MOCK = false -> real calls to API_BASE (the FastAPI backend).
 * Override without editing: add ?mock=0 and/or ?api=http://192.168.1.20:8000 to the URL
 * (remembered in localStorage; ?mock=1 switches back).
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
 *          total_ft?: number }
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
  if (qs.has("api")) localStorage.setItem("db_api", qs.get("api"));

  const MOCK = (localStorage.getItem("db_mock") ?? "1") !== "0";
  const API_BASE = localStorage.getItem("db_api") || "http://localhost:8000";

  async function call(method, path, body) {
    if (MOCK) return window.Mock.handle(method, path, body);
    const res = await fetch(API_BASE + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${method} ${path} -> HTTP ${res.status}`);
    return res.json();
  }

  window.API = {
    MOCK,
    API_BASE,
    chat: (messages, profile) => call("POST", "/chat", profile ? { messages, profile } : { messages }),
    plan: (profile) => call("POST", "/plan", { profile }),
    swap: (profile, plan, day) => call("POST", "/plan/swap", { profile, plan, day }),
    basket: (profile, plan) => call("POST", "/basket", { profile, plan }),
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

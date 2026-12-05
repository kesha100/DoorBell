# DoorBell: the idea

**One line:** DoorBell is an AI grocery autopilot. It plans your week of meals within your budget, prices them with real Wolt Market prices, and fills your Wolt cart for you. You just check it and pay.

## The problem

Every week the same chore: *what do we eat, what do we need to buy, and can we afford it?*
- Planning meals takes time and mental energy, so people end up ordering takeaway or buying random things.
- Budgets get blown because you only see the total at checkout.
- Diets, allergies and dislikes make planning even harder.
- Even when you have a list, adding 15–25 items to an online cart one by one is tedious.

## How it works

1. **Chat with the AI about your preferences.** Number of people, weekly budget, diet (vegetarian, high-protein and so on), allergies, foods you dislike, cooking time, meals per day.
2. **Get a weekly meal plan.** Breakfast, lunch and dinner for 7 days. Ingredients are reused across meals so little goes to waste.
3. **Every ingredient is a real Wolt Market product with a live price.** The plan shows the total and stays under your budget. If it goes over, the AI swaps in cheaper products or recipes.
4. **Tweak it.** "No fish on Tuesday", "make it cheaper", "swap this dinner". The AI updates the plan and the price.
5. **One tap: the bot fills your Wolt cart** with exactly those products and quantities (about 1–2 minutes).
6. **You open Wolt, check the cart and pay.** Delivery takes about 30–60 minutes. DoorBell never touches your payment.

## Features (demo today)

- AI preference interview (Claude)
- Budget-constrained weekly meal plan with recipes
- Real product catalog and prices from Wolt Market (287 products)
- Shopping list with the total cost and the cost per meal
- Edit and regenerate the plan by chatting
- Bot that adds the whole list to the Wolt cart
- Auchan vs Wolt price comparison (Auchan's own site, same basket 17% cheaper); Tesco blocked bots

**Mocked for the demo:** automatic weekly schedule, user's own Wolt login, checkout/payment, other shops.

## How it's different

| | Meal-plan apps | Meal-kit boxes | Wolt / grocery apps | **DoorBell** |
|---|---|---|---|---|
| Plans your meals | ✓ | ✓ (fixed menu) | ✗ | ✓ personalised by AI |
| Real local prices | ✗ | own pricing, expensive | ✓ | ✓ |
| Stays within your budget | ✗ | ✗ | ✗ | ✓ |
| Fills the cart for you | ✗ | n/a | ✗ (you add items one by one) | ✓ |
| Fast delivery from a regular shop | ✗ | scheduled box | ✓ | ✓ (via Wolt) |

The difference: other apps do **only one step** (plan, *or* shop, *or* deliver). DoorBell connects all of them: **preferences → plan → real prices within budget → filled cart**, so the weekly grocery chore takes a couple of minutes.

## Next steps after the hackathon

Automatic weekly runs, linking the user's own Wolt account, more shops (Auchan, Tesco) with the cheapest-shop choice, pantry tracking (what you already have at home), and family profiles.

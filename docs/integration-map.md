# Integration map

Each chain below runs as **one database transaction** in `src/services/chain.js`. If any step fails, every step is rolled back. The web pages and the seed script call the same functions.

## Chain 1 – Confirm booking

Trigger: user presses **Confirm booking** on the New booking form (manager or staff).

| # | From module | To module | Data passed | Trigger event |
|---|---|---|---|---|
| 1a | Bookings (form) | Equipment / Inventory | item ids, quantities, start/end dates → availability check (total − units in Confirmed/Out bookings per day) | Confirm booking |
| 1b | Bookings (form) | Bookings | customer id, event type, location, dates, status = Confirmed; booking_items with qty, days, price snapshot, line total | Availability check passed |
| 1c | Bookings | Equipment / Inventory | reserved units for the date range (derived from the booking's status) | Booking saved as Confirmed |
| 1d | Bookings | Invoices (Billing) | subtotal = Σ qty × daily rate × days; VAT 15%; total; deposit = 30% of subtotal rounded to the nearest 10 SAR; status Unpaid; deposit Held | Booking saved |
| 1e | Bookings | Logistics | task *Delivery & setup* on start date; task *Pickup* on end date; status Pending | Booking saved |
| 1f | Bookings + Invoices + Customers + Equipment | Notifications | booking number (first), customer, dates, items (Arabic or English names), invoice total, deposit → WhatsApp confirmation (Queued) in the customer's `preferred_language` | Invoice created |
| 1g | All of the above | Dashboard | revenue, outstanding, active bookings, pending tasks, deposits held, low availability (computed live) | Next dashboard load |

## Chain 2 – Mark returned

Trigger: staff/manager presses **Mark returned** on a booking that is *Out*, entering the damage amount (default 0).

| # | From module | To module | Data passed | Trigger event |
|---|---|---|---|---|
| 2a | Bookings | Bookings | status Out → **Returned** | Mark returned |
| 2b | Bookings | Equipment / Inventory | units released (Returned no longer counts as reserved) | Status = Returned |
| 2c | Bookings | Logistics | *Pickup* task → **Done**, completed_at | Mark returned |
| 2d | Bookings (damage form) | Invoices | damage = 0 → deposit **Refunded**. damage > 0 → damage_amount and total + damage, amount_paid + deduction from deposit, deposit **Deducted**, payment status recalculated | Damage amount entered |
| 2e | Invoices | Payments | payment row "Deposit deduction" (when damage > 0) | Deposit deducted |
| 2f | Bookings + Invoices | Notifications | return confirmation with deposit refund / deduction and remaining balance | Return processed |
| 2g | All of the above | Dashboard | deposits held ↓, active bookings ↓, utilization ↓, pending tasks ↓ | Next dashboard load |

## Other integrated events

| From module | To module | Data passed | Trigger event |
|---|---|---|---|
| Bookings **or** Logistics (*Delivered ✓* on a Delivery task) | Bookings, Logistics, Notifications | status → Out; Delivery task → Done; "delivered & set up" message | Mark out |
| Invoices | Invoices, Payments, Notifications, Dashboard | amount, method → amount_paid, payment status; payment row; receipt message; outstanding ↓ | Record payment |
| Bookings | Bookings, Equipment, Logistics, Invoices, Notifications | status → Cancelled; units released; pending tasks → Cancelled; deposit → Refunded; cancellation message | Cancel booking |
| Bookings + Invoices | Bookings | status Returned → Closed (only if balance = 0) | Close booking |
| Users | Logistics | active users → *Assigned staff* dropdown (server rejects other names); deactivated users cannot sign in | Assign task / activate–deactivate user |
| Notifications | WhatsApp (external) | customer phone 05… → 9665…, URL-encoded message via `https://wa.me/…?text=…`; status → Sent | Send via WhatsApp |
| Invoices / Bookings / Equipment | Excel (external) | CSV, UTF-8 with BOM; English and Arabic item names; equipment catalogue in the import format | Export (manager) |
| Excel / CSV file (external) | Equipment | `name,name_ar,category,total_qty,daily_rate,condition_notes`; validated rows added; rejected rows reported with reasons | Import equipment (manager) |

All customer messages (confirmation, delivered, payment, returned, cancelled) are built in `src/services/messages.js`: Arabic by default, English when the customer prefers it, booking number first, amounts like `5,865.00 ر.س`.

## Before → after

| Before (silos) | After (integrated) |
|---|---|
| Availability guessed from a WhatsApp chat and an Excel sheet | Calculated live from bookings, so a booking is rejected when there are not enough units |
| Invoice retyped from the order | Invoice generated from the booking lines |
| Delivery and pickup remembered in a paper notebook | Tasks created automatically on the right dates |
| Deposits forgotten | Deposit (30% of the subtotal) Held, then Refunded or Deducted when the equipment comes back |
| Customer message typed by hand | Message composed from the booking data and sent through wa.me in one click |
| No idea of utilization | Dashboard KPIs and a low-availability list |

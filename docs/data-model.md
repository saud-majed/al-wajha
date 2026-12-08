# Data model

All modules share **one database** (SQLite locally, PostgreSQL on Replit). The schema is in `migrations/20260101000000_init.js`.

## Tables

| Table | Purpose | Key columns |
|---|---|---|
| **users** | Login accounts and roles | `id`, `username` (unique), `password_hash` (bcrypt), `full_name`, `role` (`manager` / `staff`), `active` (inactive users cannot sign in or be assigned tasks) |
| **sessions** | Login sessions (so they survive restarts) | `sid` (PK), `sess` (JSON), `expires` |
| **customers** | Customer master data | `id`, `name`, `company` (optional), `phone` (05XXXXXXXX), `email`, `city`, `preferred_language` (`ar` default / `en`, language of WhatsApp messages), `created_at` |
| **equipment** | Inventory master data | `id`, `name` (English, unique), `name_ar` (Arabic), `category`, `total_qty`, `daily_rate` (SAR), `condition_notes` |
| **bookings** | Rental orders | `id`, `customer_id` → customers, `event_type`, `event_location`, `start_date`, `end_date`, `status` (Confirmed / Out / Returned / Closed / Cancelled), `notes`, `created_by` → users |
| **booking_items** | Lines of a booking | `id`, `booking_id` → bookings, `equipment_id` → equipment, `qty`, `days`, `daily_rate` (*price snapshot*), `line_total` |
| **invoices** | Billing, one per booking | `id`, `booking_id` → bookings (unique), `issue_date`, `subtotal`, `vat_amount` (15%), `damage_amount`, `total`, `deposit_amount` (30% of subtotal, rounded to the nearest 10 SAR), `amount_paid`, `payment_status` (Unpaid / Partially paid / Paid), `deposit_status` (Held / Refunded / Deducted) |
| **payments** | Payment history for an invoice | `id`, `invoice_id` → invoices, `amount`, `method` (Bank transfer, Mada card, Cash, STC Pay, Deposit deduction), `note`, `paid_at` |
| **logistics_tasks** | Warehouse and field work | `id`, `booking_id` → bookings, `type` (Delivery & setup / Pickup), `scheduled_date`, `assigned_staff` (full name of an active user), `status` (Pending / Done / Cancelled), `completed_at` |
| **notifications** | Customer messages | `id`, `customer_id` → customers, `booking_id` → bookings, `message`, `channel` (WhatsApp), `status` (Queued / Sent), `created_at`, `sent_at` |

### Derived (not stored) values

- **Availability** of an item for a date range = `total_qty` − the largest number of units reserved on any single day in the range. Only bookings with status **Confirmed** or **Out** count. Returned, Closed and Cancelled bookings release their units automatically.
- **Utilization today** = units reserved today ÷ all units owned.
- **Booking number / invoice number** are formatted from the id (`BK-0001`, `INV-0001`).
- **Equipment name shown** = `name_ar` in Arabic mode (falls back to `name`), `name` in English mode (`localName()` in `src/i18n/index.js`).

### Design choices

- `booking_items` stores the price **at booking time**. A later price change in Equipment does not change existing invoices.
- The deposit is a business rule on the whole booking, not a property of each item: `deposit_amount = round(subtotal × 0.30 / 10) × 10` (`depositFor()` in `src/services/chain.js`). It is stored on the invoice when the booking is confirmed. The old `deposit_per_unit` columns were removed; a CSV file that still has that column is accepted and the column ignored.
- Staff never receive invoice amounts on the booking page: `routes/bookings.js` strips prices, totals, payments and deposit figures before rendering, and masks amounts in the message text.
- `invoices.booking_id` is unique, so each booking has exactly one invoice.
- Deleting a customer or equipment item that is used in a booking is blocked (`RESTRICT`). Child rows (items, invoice, tasks, notifications) cascade with their booking.

## ER diagram

```mermaid
erDiagram
    USERS ||--o{ BOOKINGS : "creates"
    CUSTOMERS ||--o{ BOOKINGS : "places"
    CUSTOMERS ||--o{ NOTIFICATIONS : "receives"
    BOOKINGS ||--|{ BOOKING_ITEMS : "contains"
    EQUIPMENT ||--o{ BOOKING_ITEMS : "is reserved in"
    BOOKINGS ||--|| INVOICES : "is billed by"
    INVOICES ||--o{ PAYMENTS : "is settled by"
    BOOKINGS ||--|{ LOGISTICS_TASKS : "generates"
    BOOKINGS ||--o{ NOTIFICATIONS : "triggers"

    USERS {
        int id PK
        string username UK
        string password_hash
        string full_name
        string role
        boolean active
    }
    CUSTOMERS {
        int id PK
        string name
        string company
        string phone
        string email
        string city
        string preferred_language
        timestamp created_at
    }
    EQUIPMENT {
        int id PK
        string name UK
        string name_ar
        string category
        int total_qty
        decimal daily_rate
        text condition_notes
    }
    BOOKINGS {
        int id PK
        int customer_id FK
        string event_type
        string event_location
        date start_date
        date end_date
        string status
        int created_by FK
    }
    BOOKING_ITEMS {
        int id PK
        int booking_id FK
        int equipment_id FK
        int qty
        int days
        decimal daily_rate
        decimal line_total
    }
    INVOICES {
        int id PK
        int booking_id FK,UK
        date issue_date
        decimal subtotal
        decimal vat_amount
        decimal damage_amount
        decimal total
        decimal deposit_amount
        decimal amount_paid
        string payment_status
        string deposit_status
    }
    PAYMENTS {
        int id PK
        int invoice_id FK
        decimal amount
        string method
        timestamp paid_at
    }
    LOGISTICS_TASKS {
        int id PK
        int booking_id FK
        string type
        date scheduled_date
        string assigned_staff
        string status
    }
    NOTIFICATIONS {
        int id PK
        int customer_id FK
        int booking_id FK
        text message
        string channel
        string status
        timestamp created_at
    }
```

(The `sessions` table is technical and has no relationships, so it is left out of the diagram.)

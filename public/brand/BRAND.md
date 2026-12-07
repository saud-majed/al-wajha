# Al-Wajha · الواجهة — brand identity

**Al-Wajha Event Rentals** (الواجهة لتأجير مستلزمات المناسبات) rents chairs, tables, tents, LED screens, sound, lighting, stages and AC units for weddings, conferences, exhibitions and corporate events in Riyadh. This identity is used by the integrated booking app built for the MIS 354 course project "From Silos to Systems", and by everything the business sends to customers.

*Al-Wajha* means "the façade": the first thing guests see when they arrive. The brand promise follows from the name. **Every event starts at the façade, and we make sure it is ready on time.**

## Personality

| We are | We are not |
| --- | --- |
| Reliable: dates, quantities and deposits are exact | Flashy or "luxury" for its own sake |
| Hospitable: Saudi warmth, clear and polite | Casual, slangy or full of emoji |
| Organised: one system, one version of the truth | Paper notebooks and lost WhatsApp threads |

## Voice

- **Arabic first, English second.** Customer messages, the interface default and signage are Arabic; English sits beside it for corporate clients and the course deliverables.
- Short sentences. Lead with what the customer needs: the booking number, the dates, the amount.
- Numbers are always exact and formatted: `5,865.00 ر.س`, `14 ديسمبر 2026`, `BK-0012`.
- Polite closing, no exclamation marks in system text.

Examples:

- ✅ «تم تأكيد حجزك BK-0012. التوصيل والتركيب يوم 14 ديسمبر، والإجمالي 5,865.00 ر.س شامل الضريبة.»
- ✅ "Booking BK-0012 is confirmed. Delivery and setup on 14 Dec; total SAR 5,865.00 incl. VAT."
- ❌ "Yaaay your booking is DONE!!! 🎉🎉"

## Logo

The mark is an **event marquee**: a peaked roof with a scalloped valance (the tent every Saudi wedding and exhibition knows), two posts, and an arched door: the "façade" of the name. It sits on a Najdi Terracotta tile with a saffron roof with corners at 25% of its size.

| File | Use |
| --- | --- |
| `wajha-lockup.svg` | Primary logo: mark + Arabic wordmark + English line, on light surfaces |
| `wajha-lockup-reversed.svg` | Same, on `brand` or dark backgrounds |
| `wajha-mark.svg` | App icon, favicon, sidebar, WhatsApp profile picture, invoice header |
| `wajha-mark-mono.svg` | One colour (`currentColor`): stamps, watermarks, embossing, single-colour print |

Rules:

- Clear space around the logo = the height of the door arch (¼ of the tile).
- Minimum size: mark 24px; lockup 120px wide.
- The wordmark is outlined (Readex Pro Bold); never retype it in another font.
- Don't recolour the roof, stretch the tile, add shadows or put the colour mark on a busy photo; use the mono mark instead.

## Colour

A warm Najdi palette: the terracotta of Riyadh's mud-brick walls, saffron from Saudi coffee and the wedding tent, palm green, and sand.

| Role | Token | Light | Share of a layout |
| --- | --- | --- | --- |
| Najdi Terracotta | `brand` | `#9a3b20` | ~25%: sidebar, headers, primary buttons |
| Saffron | `gold` | `#e0a22b` | ~5%: one highlight per view, KPI icons, the tent roof |
| Palm Green | `brand-bright` | `#2f7a5a` | links, charts, active states |
| Clay tint | `brand-soft` | `#f6e4dc` | selected rows, info panels |
| Saffron tint | `gold-soft` | `#fbf0d9` | invoice and deposit panels |
| Sand / white | `surface` / `surface-raised` | `#f7f3ec` / `#ffffff` | ~60% |
| Date-brown ink | `ink` | `#2a1d17` | text |

Status colours (`success`, `warning`, `danger`, `info`) only ever mean a state: Paid, Partially paid, Cancelled, Confirmed. Never decorate with them. Because terracotta and danger red are close in hue, a danger message always carries its word or icon, never colour alone.

Accessibility: body text is `ink` or `ink-muted` on `surface` or `surface-raised` (5.3:1 and up). Saffron is a fill, not a text colour; small saffron text uses `gold-deep`. Every token's note gives its contrast.

## Typography

Two free Google Fonts, both with matching Arabic and Latin:

- **Readex Pro** for the wordmark, headings and KPI numbers: geometric, modern, confident.
- **Tajawal** for body text, tables and forms: very readable Arabic at small sizes.

Scale: Display 40/48 bold · KPI number 28/32 semibold (tabular figures) · H1 26/36 bold · H2 20/28 semibold · Body 16/26 · Label 14/20 bold · Caption 13/20 medium.

## Shapes, spacing and icons

- Corners: `radius-md` (14px) for cards and buttons, `radius-pill` for status badges.
- Spacing on a 4px base: `space-2` inside badges, `space-6` card padding, `space-8` between sections.
- Separation by hairlines (`line`) and the single soft `shadow-card`, never heavy shadows.
- Icons: 24px outline icons, 1.75px stroke, rounded ends, coloured `ink-muted`, or `gold` inside KPI tiles. Recommended set: Lucide.
- Motif: the **arch** from the door of the mark. Use it as a repeated arcade on covers, slide dividers and the login screen; never as a picture of a building.

## Where the identity appears

| Touchpoint | How |
| --- | --- |
| The app | Sidebar in `brand` with the mark; cards on `surface-raised` over sand; KPI icons in `gold` on `gold-soft` |
| WhatsApp messages | Mark as the profile photo; Arabic text in the voice above; booking number first |
| Invoice (PDF/print) | Lockup top right, `gold-soft` totals panel, VAT 15% line, deposit line |
| Delivery crew | Terracotta polo with the mono mark in saffron on the chest |
| Demo video and report | Cover in `brand` with the arcade motif, lockup reversed |

## For Claude Code (applying it to the app)

Use the tokens as CSS variables with the same names (`--brand`, `--gold`, `--surface-raised` …), load Readex Pro (headings) and Tajawal (body) from Google Fonts, and use `wajha-mark.svg` in the sidebar and as the favicon. Keep RTL layout for Arabic.

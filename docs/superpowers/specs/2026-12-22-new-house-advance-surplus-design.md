# New house: return the extra advance (short design)

Status: replaced by 2026-12-25-simpler-advance-return-design.md

## Why
In Move house → New house, a member may hand over more advance than the landlord keeps. Today the whole number is saved as their advance and the surplus sits there unnoticed. The extra belongs to the member and must be handed back, with a record.

## Goals
- The New house form separates what the member paid from what the landlord keeps.
- Any surplus is shown live, recorded as a returned advance (audit line + receipt), and never stored as advance.

## Non-goals
- No change to Replace member, Collect/change, or the monthly rent flow.
- No new table or SQL migration.

## Approaches
- A: warn only. Smallest, but the surplus is still stored and easy to forget.
- **B (chosen): two boxes per member, "Paid by member" and "Landlord keeps" (prefilled with their rent, editable).** Surplus = paid − keeps.
- C: always cap at rent. Wrong when the landlord takes more than one month.

## Design
- Each member row in `openNewHouse` gets: Rent, Paid by member, Landlord keeps. "Landlord keeps" defaults to the rent typed (or stays blank while rent is blank) until the manager edits it.
- A live line under the row shows "Extra ৳X to hand back" when paid > keeps; an error if keeps > paid.
- `saveNewHouse`, per member with a paid amount:
  - saved advance = "Landlord keeps"
  - if surplus > 0: write one audit entry using the same `advance_return` details shape as `saveReturnAdvance` (before = paid, amt = surplus, after = keeps), so it appears in the Advance returns list.
  - after saving, if any surplus exists, open the receipt for it (one member: that receipt; several: the Advance returns list so each can be opened).
- Blank paid box = nothing changes for that member (as today). Surplus 0 = same as today.
- A retry does not double-log: the audit entry is written only after the advance is saved, and only when the stored advance changes.

## Left to the builder
Exact wording and layout of the live line; how the multi-member receipt hand-off is shown.

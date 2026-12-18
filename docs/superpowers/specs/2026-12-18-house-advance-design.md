# House advance: replacing a member and moving house

Status: draft, waiting for approval

## Why
The manager should not have to remember who pays no rent, or edit rent by hand, when
people change or the mess moves.

## Rules (from the mess)
- Each member pays an advance when they start. It is never returned in cash.
- It is used as their rent for their last month.
- The landlord holds the advance for the whole house until the whole house is left.
- A member can leave only when a replacement is found.
- The replacement's advance is used as rent for the leaver's place in the leaver's last
  month. The advance held by the landlord then belongs to the replacement.

Example: rent is 4,000 each for A, B, C. D replaces C. In C's last month A pays 4,000,
B pays 4,000, C pays 0, D pays a 4,000 advance. The landlord receives 12,000.

## Flows
- **Set up once:** enter the advance each current member has paid.
- **Replace a member:** choose the leaver, the leaver's last month, the new member's
  details and advance. Preview, then confirm. The new member joins on the 1st of the
  following month.
- **Move house:** choose the last month. Every member's advance covers their rent for that
  month. Then enter the new rents and new advances.
- Confirming shows each person's amount first. A locked month cannot be changed.
- Undo is possible while the month is unlocked.

## Calculation
- Only rent is covered. Meals, khala, other, electricity, gas and WiFi do not change.
- Rent due = rent - advance used - rent paid.
- If the advance is smaller than the rent, the member pays the difference.
- The leaver's earlier dues stay on the leaver.
- The replacement's advance is not the replacement's rent payment and not a mess fund entry.

## Approaches
1. Checklist page only. No data change, but mistakes stay possible. Rejected.
2. **Advance stored per member, rent sheet records how much advance it used.** Chosen.
3. As 2, plus bills split by day. Changes every bill calculation. Rejected.

## Decisions made by the builder (check these)
- The replacement's advance defaults to the leaver's advance and must equal it.
- Removing a member without a replacement is still allowed for mistakes, with a warning.
  The advance is not used in that case.
- Manager only. Members see "covered by advance" on their own rent.

## For the plan
- A database migration for the advance amount, with the same write protection as other
  member money fields. Demo mock and seed must support it.
- Every place that reads rent due must subtract the advance used: log, collect, give
  payment, dashboards, profiles, carried-forward dues, recap.
- Unit tests for the settlement calculation before changing it.

# Simpler advance return (short design)

Status: approved 2026-12-25. Replaces 2026-12-22-new-house-advance-surplus-design.md.

## Why
Advance could be returned two ways. The New house form also split a house total by rent and
recorded returns by itself, which lost, duplicated or skipped members' money.

## Goals
- Members → Return is the only place that records advance handed back.
- New house asks for rent and advance per member. The advance box starts with the saved amount.
- An advance above the rent shows "৳X more than rent". It is a reminder only.
- Return starts with an empty amount and shows what will remain.

## Non-goals
- No change to Replace member, the last month's rent cover, the receipt or the past returns list.
- No SQL change.

## Approaches
- **A (chosen): remove the total, the split and the automatic returns.** The manager works out
  the extra when the landlord keeps something other than one month's rent.
- B: keep the split and fix each bug. Still two ways to return money.

## Rules
- A blank box changes nothing. Saving the same form twice gives the same result.

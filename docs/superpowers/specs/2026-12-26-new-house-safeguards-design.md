# New house safeguards (short design)

Status: approved 2026-12-26. Extends 2026-12-25-simpler-advance-return-design.md.

## Why
4 members move from a ৳19,000 house to a ৳27,000 house with 2 newcomers. Each member has one advance
amount, so entering the new advance early lost the old one, and running Move house twice could wipe the new one.

## Goals
- A New house button on Room Rent reopens the form, with saved amounts filled in.
- Live totals for rent and advance.
- An unused old advance is shown and can't be replaced until it is used (Move house) or returned.
- Running Move house again never takes an advance recorded for the new house.

## Non-goals
- No automatic split, no SQL change, no change to Edit member, Replace or Return.

## Approaches
- **A (chosen): mark the first month's rent entry** with `house_advance`, the amount recorded for the new house.
- B: a second advance column. Clearer data, but needs a migration and changes everywhere advance is read.

## Rules
- An advance is "old" for first month K when it is above 0, no rent entry from K on has `house_advance`,
  and the member joined before K.
- The mark is saved before the advance, so a failed save can be retried.
- Move house marks covered entries `advance_reduced` once the member's advance is lowered. It takes nothing from
  a member with that mark or with a later `house_advance`.

## Update 2026-12-26: one button
The New house button is gone. Move house opens the last-month step while an old advance is waiting to be used,
otherwise the new rent and advance form. Advance left over after the last-month step does not reopen that step.

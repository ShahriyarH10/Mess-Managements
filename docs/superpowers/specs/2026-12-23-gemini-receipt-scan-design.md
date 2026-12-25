# Receipt scanning on Gemini's free tier (short design)

## Why
Scan receipt works through the paid Claude API. The owner wants scans to cost nothing.

## Goals
- `scan-receipt` reads photos with `gemini-3.5-flash-lite` on a Google project without billing.
- When the free quota is used up, people enter the bazar by hand in the same review window.
- People are told, before picking a photo, that Google reads it and may use it.

## Non-goals
- No paid fallback. No change to the review window, saving, the sandbox or training contributions.

## Approaches
- **Gemini Flash-Lite (chosen by the owner):** largest reported free quota (about 500/day, unofficial). Free-tier photos may be used by Google and seen by reviewers.
- Cloudflare Workers AI: free and not used for training, but Bangla quality unknown.
- Google Cloud Vision: private, but returns plain text only and Bangla handwriting is experimental.

## Design
- Plain `fetch` to the Interactions API (`POST /v1beta/interactions`), key in the `x-goog-api-key` header, `store: false`, JSON-schema output. No SDK.
- Secrets: `GEMINI_API_KEY` (required), `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), `GEMINI_DAILY_LIMIT` (default 400, counted across all messes over 24 hours).
- Limits of 30 per member and 150 per mess stay. A refused scan is removed from the count, so repeated tries can't use up everyone's quota.
- Google's output is still treated as untrusted and passes through `cleanReceipt`.
- Notice under the scan button on both pages, hidden in the sandbox.

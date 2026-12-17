# Fireworks dashboard and `/fw`

## Intent and scope
Adapt the MIT pi-river renderer and interaction model (ZeR020/pi-river d354f0e, extensions/river-dashboard.ts and river-quota.ts) to pi-fireworks-quota. Preserve applicable attribution. Remove duplicated information, reduce time to first useful result, and improve Pi gallery/npm discovery. Keep existing provider lookup, REST base override, read-only behavior, test-key semantics and noninteractive fallback. No unrelated changes, publishing, additional runtime dependencies, persistent storage, polling or River backend.

## Approaches
Keep three Fireworks periods (least work and traffic) or match all six River periods (selected, more requests on long ranges). Load on demand, not by prefetching all six: the first screen should never pay for a year's history. Adapt River's layout directly rather than adding a second dashboard or importing its API client.

## Interaction
Register only `fw`. Empty arguments open the dashboard. `test-key` runs the existing check. Unknown arguments show usage without network activity. Pi's getArgumentCompletions receives an argument prefix and returns filtered AutocompleteItem entries (value and label `test-key`, clear description) or null; include the item for an empty prefix after Space. Never reveal credentials.

Use River's borders, 104-column cap, inset, selected tab and period styling, date range, rules, column alignment, compact fallbacks, scrollable viewport, spinner and footer with result timestamp. Tab/Shift+Tab cycle tabs, left/right cycle periods except on Account, up/down scroll, r refreshes, q/Esc closes. Reset scroll on navigation. Keep the selected range across tabs.

- Overview: current balance, period spend and monthly budget context. Only compare month-to-date spend with a matching monthly limit; no fictitious request count or River wallet fields.
- Tokens: input/output/total, cache hit bar and cached/uncached breakdown.
- Models: one row per model identity, sorted by token share, with share bars, input/output, cache and attributable spend. Stack on narrow screens. Never assign the same billing bucket to multiple rows.
- Account: account identity/state, masked key and request limit. Hide period controls.

## Loading and correctness
Default to Month as today in Fireworks. Use UTC as in this extension; Today, Yesterday, Monday-to-date Week, Month to date, trailing 90 and 365 calendar days including today. Show UTC boundaries. Freeze the clock per refresh. Use adjacent half-open windows of at most 31 days per [Fireworks billingUsage](https://docs.fireworks.ai/api-reference/get-billing-usage), with bounded concurrency. Keep existing endpoints and scope. Aggregate by model before calculating shares and cache ratios; preserve precision until formatting. Only show model costs where Fireworks supplies an unambiguous match. Missing permissions or incomplete chunks mean unavailable for that metric, not zero or a misleading partial total.

Open immediately, resolve the account once, render independent results progressively without waiting for optional billing retries. Reuse pending/completed reports per open dashboard, prioritize the active period, stop obsolete work on refresh/close and reject stale updates. Keep successful metrics visible if optional calls fail. Do not retry permanent authorization errors. Keep formatting and request state simple; implementation details left to builder.

## Discovery and evidence
Retain npm identity and `pi-package`; improve description, relevant search keywords and README opening, usage, controls and access caveats. Test first: command registration, completion and dispatch, UI alignment/keys/scroll at wide and narrow widths, missing data, date edges, multi-window aggregation, deduplication, refresh and cancellation. Use controlled pending requests to prove earlier useful rendering and count calls on open and revisit. Run full tests, typecheck and npm pack dry run; no live credentials required.

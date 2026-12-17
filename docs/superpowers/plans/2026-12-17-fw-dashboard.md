# Fireworks Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open a lean River-style Fireworks report with `/fw` and test another key with `/fw test-key`.

**Architecture:** Keep the read-only REST client. Share one progressive loader between the interactive and final snapshot paths. Adapt River's layout to Fireworks data, not its backend.

**Tech Stack:** TypeScript, Pi extension API and TUI, Node test runner via tsx.

**Spec:** [Approved design](../specs/2026-12-17-fw-dashboard-design.md)

## Global Constraints
- No added runtime dependencies, polling, persistence, publishing or unrelated changes. Keep authentication, base override, scripted key input, manual smoke script and fallback.
- Read River `d354f0e` renderer/controller and license before adapting. Keep attribution. Use the existing UTC reporting basis.
- Baseline: 1,392 production lines and 611 test lines in four test files. Reduce duplication, not coverage. Run `npm ci`, `npm test`, `npm run typecheck` before edits. Record baseline pass counts.

## Review Focus
- Monday and year rollover must not skip or double-count UTC days.
- A failed billing window must not produce a partial dollar total.
- Similar model suffixes must not receive the same cost twice.
- Refresh or close during a pending request must suppress late results.
- Tiny terminals and long errors must remain readable within bounds.

---

### Task 1: UTC reports and aggregation
**Files:** `src/{format,fireworks-api,fireworks-rest,types}.ts`, `tests/{format,rest-api}.test.ts`.
**Interfaces:** Keep `periodRangeUtc(period: UsagePeriod, now?: Date)` and `fetchPeriodUsage(key: string, accountName: string, period: UsagePeriod, signal?: AbortSignal, now?: Date): Promise<PeriodResult>`. Derive UsagePeriod from the six ordered literals `today, yesterday, week, month, 90d, 365d`.
- [ ] Add table cases for Monday, leap day, yesterday across New Year and exact long ranges; mock HTTP windows, repeated model IDs, ambiguous labels and one denied billing window. Assert `assert.equal(periodRangeUtc('week', new Date('2026-01-01Z')).startIso, '2025-12-29')`, `assert.equal(windows365.length, 12)`, `assert.equal(incomplete.spendUsd, null)` and null costs for ambiguous matches.
- [ ] Run `npx tsx --test tests/{format,rest-api}.test.ts`; confirm new range and aggregation failures.
- [ ] Split adjacent half-open UTC windows at 31 days. Limit concurrent window pairs to two, stop on cancellation, combine by full model identity before sorting or deriving ratios, and preserve independent spend/token failures. Share suffix extraction only where semantics agree. Table-drive repetitive formatter cases.
- [ ] Repeat focused tests and typecheck; expect all green. Commit scoped changes as `feat: aggregate six Fireworks reporting periods`.

### Task 2: Progressive reports and River UI
**Files:** `extensions/command.ts`, `extensions/components/{quotas-display,quota-tabs}.ts`, `src/{fireworks-api,types}.ts`, `tests/{quota-component,render-width,rest-api}.test.ts`.
**Interfaces:** Keep `fetchFireworksQuota(key: string, signal?: AbortSignal): Promise<QuotaResult>` for noninteractive consumers. Expose `loadDashboard(key: string, signal: AbortSignal, update: (state: DashboardState) => void): (period: UsagePeriod) => void` where DashboardState holds account, optional metrics, period results and pending/error status. Keep `QuotasComponent.render(width: number): string[]` and `handleInput(data: string): void`.
- [ ] Use pending HTTP responses to assert `assert.equal(accountCalls, 1)`, `assert.deepEqual(requestedPeriods, ['month'])` on open, token visibility before billing resolves, no new calls on revisit, and no late update after refresh/close. Test all six periods, shared selection, Account hiding dates, key encodings, scrolling, long errors, one model row and `assert.ok(visibleWidth(line) <= Math.min(width, 104))` across existing widths.
- [ ] Run `npm test`; verify failures for previous prefetch, blocking and layout behavior.
- [ ] Share one per-open report cache, clock and cancellation scope. Start Month immediately after account resolution. Publish metrics independently, no permanent-error retries. Replace prefetch and duplicate generation tracking; isolate tested keys. Reuse the same reporting primitives for the final snapshot.
- [ ] Adapt River's tabs, controls, date header, metric rows, bars, responsive table, footer and spinner per spec. Avoid per-character styling, repeated normalization and duplicate clipping. Stop timers on settle/disposal. Merge both long-error cases and shared width checks into `quota-component.test.ts`, then remove `render-width.test.ts`.
- [ ] Run `npm test && npm run typecheck`; verify call counts and wide/narrow sample output. Commit as `feat: render progressive River-style Fireworks dashboard`.

### Task 3: Command and package discovery
**Files:** `extensions/command.ts`, `tests/quota-component.test.ts`, `package.json`, `README.md`.
**Interfaces:** Keep `registerQuotasCommand(pi: ExtensionAPI): void`. Register `fw` with `getArgumentCompletions(prefix: string): AutocompleteItem[] | null` and async handler.
- [ ] Stub registration and UI; assert `assert.deepEqual([...commands.keys()], ['fw'])`, `assert.equal(complete('te')?.[0].value, 'test-key')`, `assert.equal(complete('other'), null)`. Cover Space, empty arguments, prompt/cancel, inline test key, unknown input, missing auth and fallback with no key disclosure.
- [ ] Run `npx tsx --test tests/quota-component.test.ts`; verify command failures.
- [ ] Dispatch trimmed arguments to the shared UI, preserving provider lookup only for bare `/fw`. Update searchable Fireworks AI quota, spend, token usage and billing metadata and README controls, access limits and examples. Preserve `pi-package` and npm identity.
- [ ] Run `npm test && npm run typecheck && npm pack --dry-run && git diff --check`. Compare startup request counts (old: 9 including prefetch, new: 5 on a single-page happy path), pending-billing behavior and `wc -l src/*.ts extensions/*.ts extensions/components/*.ts tests/*.ts`. Report tradeoffs rather than cutting useful tests. Commit as `feat: expose /fw with test-key completion and update package discovery`.

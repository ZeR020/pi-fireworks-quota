# pi-fireworks-quota

[![npm version](https://img.shields.io/npm/v/pi-fireworks-quota.svg)](https://www.npmjs.com/package/pi-fireworks-quota) [![npm downloads](https://img.shields.io/npm/dm/pi-fireworks-quota.svg)](https://www.npmjs.com/package/pi-fireworks-quota) [![license](https://img.shields.io/npm/l/pi-fireworks-quota.svg)](https://github.com/ZeR020/pi-fireworks-quota/blob/main/LICENSE)

Check your **Fireworks AI quota, spending and token usage** in the [Pi coding agent](https://pi.dev) terminal. Run `/fw` for a four-tab dashboard with per-model costs, cache efficiency and account limits.

## Install

From npm:

```bash
pi install npm:pi-fireworks-quota
```

From GitHub:

```bash
pi install git:github.com/ZeR020/pi-fireworks-quota
```

## Usage

Configure Fireworks in Pi's `auth.json` or set `FIREWORKS_API_KEY`. Run `/fw` to open the dashboard. Type `/fw` then Space to see and filter the `test-key` suggestion. Legacy prefixes such as `/fireworks` and `/fireworks:test-key` also suggest the corresponding `/fw` command; the old command names are not registered.

`/fw test-key` prompts for another key without saving it or changing the active key. Scripts can use `/fw test-key <key>`; prefer the prompt to keep secrets out of command history.

| Tab | What it shows |
| --- | --- |
| Overview | Current balance, selected-period spend, monthly limit and month-to-date budget remaining |
| Tokens | Input, output, total, cached and uncached tokens, cache hit rate |
| Models | Input, output, cache hit rate, attributable spend and token share per model |
| Account | Email, ID, status, masked key and requests per minute |

Use **Tab / Shift+Tab** to switch tabs, **↑ / ↓** to scroll, **r** to refresh, and **q / Esc** to close.

**← / →** changes the period across the first three tabs: Today, Yesterday, Week (since Monday), Month (default), 90 Days or 365 Days. Dates are UTC. The longer ranges include today and load in [31-day windows](https://docs.fireworks.ai/api-reference/get-billing-usage). Reports stay in memory until refresh or close.

### Data and permissions

**Balance** is the remaining prepaid USD credit reported by Fireworks, not the monthly spending limit minus usage. The extension reads it directly from `gateway.fireworks.ai` over HTTP/2 (`GetBalance`), with no CLI required. Custom `FIREWORKS_API_BASE` hosts use their own REST balance endpoint instead. The dashboard shows `…` while loading and `—` when a value is unavailable.

Account, quota and usage data come from the Fireworks REST API. Token counts cover serverless usage; billing summaries may include other activity. A missing or ambiguous billing label won't be assigned to a model.

Dashboard adapted from [pi-river](https://github.com/ZeR020/pi-river) (MIT, © 2026 ZeR020).

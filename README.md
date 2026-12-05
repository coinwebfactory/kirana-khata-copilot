# Kirana Khata Copilot — built without APIs, powered by Graftcode

A payments + credit ("khata / udhaar") book for India's 1.3 crore kirana shops, with fraud scoring and an AI copilot.
**There is not a single REST endpoint, controller, DTO or fetch() call in this repo.** Every component talks to the others through [Graftcode](https://graftcode.com) Grafts.

```
 ┌──────────────┐  Graft (WebSocket)  ┌────────────────────┐  Graft (WebSocket)  ┌─────────────────────┐
 │ Web dashboard│ ──────────────────▶ │ Ledger service     │ ──────────────────▶ │ Risk engine         │
 │ Vanilla JS   │  Ledger.record...() │ Node.js  (gg :8070)│ RiskEngine.score..()│ Python   (gg :8090) │
 └──────────────┘                     └────────────────────┘                     └─────────────────────┘
                                               ▲  MCP (/mcp) — 9 tools, auto-generated
                                      ┌────────┴────────┐
                                      │ AI agent        │  "Who owes me more than ₹500?"
                                      │ Claude / Cursor │
                                      └─────────────────┘
```

| Graftcode capability | Where |
|---|---|
| Frontend → backend | `web/src/graft.js` imports `@graft/npm-khata-ledger` and calls `Ledger.recordPayment(...)` like a local function |
| Backend → backend, **cross-language** | `ledger-node/index.js` (Node) calls `RiskEngine.score_payment(...)` in `risk-python/risk_engine.py` (Python) via `@graft/pypi-khata-risk` |
| AI & MCP | The ledger Gateway exposes all 14 `Ledger` methods as MCP tools at `http://localhost:8070/mcp` |

## Screenshots

**Dashboard + Munim-ji Hinglish copilot + Scan & Pay UPI standee**
![Dashboard and copilot](docs/screens/1-dashboard-copilot.jpg)

**14-day sales + AI forecast (Python), live fraud feed (Python FraudModel), Khata Bahi with credit scores (Python CreditEngine)**
![Forecast, fraud feed and khata](docs/screens/2-forecast-fraud-khata.jpg)

**One-click collection: UPI QR for the exact due + WhatsApp reminder**
![UPI collect and reminder](docs/screens/3-upi-collect-reminder.jpg)

**How it's wired: every UI action is a direct Graftcode method call (live call log with latency), zero REST endpoints**
![Graftcode wiring and call log](docs/screens/4-graftcode-wiring-call-log.jpg)

> Live demo: https://apps.aind.in/paytm/ (the hosted page talks to the Gateways at `ws://localhost:8070`, so it shows live data on a machine running `./start.sh risk` and `./start.sh ledger`; point it elsewhere with `?gw=wss://host/ws`).

## Features (v1.1)
**Python AI engines** (`risk-python/risk_engine.py`, 5 classes, all reached only through Grafts)
- `FraudModel.analyze_payment` — multi-signal fraud score: per-customer z-score, new-payer spike vs shop average, structuring just under ₹10k/₹50k, velocity (payments in 10 min), odd hours, large round amounts.
- `CreditEngine.credit_profile` — khata credit score 300–900, grade A–D and a **recommended credit limit** from repayment ratio, visits, tenure and overdue age.
- `Forecaster.forecast_cashflow` — 7-day cash-flow forecast (least-squares trend × weekday seasonality; flagged payments excluded).
- `KhataNLP.parse_command` — Hinglish/English shop-talk parser ("Ramesh ko 500 ka udhaar diya", "Sunita ne 300 cash diye", "aaj kitna collection hua", "fraud dikhao").

**Node ledger** (`ledger-node/index.js`, 14 methods → 14 MCP tools)
- Payments auto-settle the oldest dues; khata entries warn when over the recommended limit.
- `ask(text)` — **Munim-ji copilot**: Python NLP → Node executes → Hinglish reply. Works from the dashboard (type or 🎤 Hindi voice) *and* for any MCP agent.
- `simulateRush(n)` — Paytm-Soundbox-style payment stream with injected fraud patterns; `alertsSince(id)` feeds the live fraud panel.
- `collectLink` / `reminderMessage` — UPI collect link + QR (`upi://pay?pa=…`) and a WhatsApp-ready Hinglish reminder.

**Dashboard** — kirana-shop themed: Scan & Pay UPI standee, 14-day "galla" chart + AI forecast, live fraud feed, Khata Bahi notebook with credit scores, voice copilot, and a live Graft call log.

## Setup (Windows, macOS, Linux)
Prereqs: Python 3.10+, Node.js 20+, [Graftcode Gateway `gg`](https://github.com/grft-dev/graftcode-gateway/releases), a project key from graftcode.com.

```bash
cp .env.example .env            # put your GC_PROJECT_KEY in .env (never commit it)
./start.sh risk                 # terminal 1 — Python RiskEngine on ws://localhost:8090, Vision UI http://localhost:8091/GV
./start.sh ledger               # terminal 2 — Node Ledger on ws://localhost:8070, Vision http://localhost:8071/GV, MCP /mcp
```
`start.sh` assumes `gg` at `~/tools/gg/bin/gg.exe`; override with `GG=/path/to/gg ./start.sh risk` (and `PYHOME=` if gg can't find Python).

Install the Grafts — copy the exact `npm install --registry ...` lines from each Gateway's Vision UI (`/GV` → npm):
```bash
cd ledger-node && npm install --registry <from Vision :8091> @graft/pypi-khata-risk@1.1.1
cd ../web      && npm install && npm install --registry <from Vision :8071> @graft/npm-khata-ledger@1.1.0
npm run dev                     # http://localhost:5173 → click "Load demo data"
```
> Start the risk Gateway before the ledger so the Node → Python graft connects. If it's not reachable the ledger falls back to a local rule and labels results `local-fallback` instead of `python-graft`.

### Connect an AI agent (MCP)
Cursor / any streamable-HTTP MCP client:
```json
{ "mcpServers": { "kirana-khata": { "url": "http://localhost:8070/mcp" } } }
```
Claude Desktop (stdio only): `{ "mcpServers": { "kirana-khata": { "command": "npx", "args": ["-y", "mcp-remote", "http://localhost:8070/mcp"] } } }`

## Project layout
```
risk-python/   risk_engine.py  — RiskEngine, FraudModel, CreditEngine, Forecaster, KhataNLP
ledger-node/   index.js        — Ledger (14 static methods), data in data.json
web/           index.html, src/style.css, src/main.js, src/graft.js (the only integration code: 4 lines)
start.sh       starts a Gateway with the project key from .env
```

Built at the Graftcode × Paytm hackathon, Noida, 5 Dec 2026 — built with Graftcode and EtriqAi.

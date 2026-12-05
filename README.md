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
| AI & MCP | The ledger Gateway exposes all 9 `Ledger` methods as MCP tools at `http://localhost:8070/mcp` |

## Features
- Record UPI / cash / card payments → each is scored 0–100 for fraud by the Python engine (spike vs usual amount, odd hours, bursts) with a human reason.
- Give goods on khata; payments auto-settle the oldest dues.
- "Who owes me?" with default risk (LOW/MEDIUM/HIGH) from the Python engine.
- One-click Hinglish WhatsApp reminder text.
- Live **Graft call log** on the dashboard showing each method call and its latency.
- AI copilot: ask Claude "How much did I collect today?", "Which payments look suspicious?", "Draft a reminder for Imran".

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
cd ledger-node && npm install --registry <from Vision :8091> @graft/pypi-khata-risk@1.0.0
cd ../web      && npm install && npm install --registry <from Vision :8071> @graft/npm-khata-ledger@1.0.0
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
risk-python/   risk_engine.py  — RiskEngine (score_payment, explain_payment, default_risk)
ledger-node/   index.js        — Ledger (9 static methods), data in data.json
web/           index.html, src/main.js, src/graft.js (the only integration code: 4 lines)
start.sh       starts a Gateway with the project key from .env
```

Built at the Graftcode × Paytm hackathon, Noida, 5 Dec 2026 — built with Graftcode and EtriqAi.

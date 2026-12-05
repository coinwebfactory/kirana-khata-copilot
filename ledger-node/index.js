// Kirana Khata Copilot - Ledger service (Node.js).
// Every public static method below is exposed by Graftcode Gateway to:
//   - the web dashboard (frontend -> backend Graft)
//   - AI agents (MCP tools at /mcp)
// and this service itself calls the Python RiskEngine through a Graft (backend -> backend).
const fs = require("fs");
const path = require("path");

const DB = path.join(__dirname, "data.json");
const load = () => { try { return JSON.parse(fs.readFileSync(DB, "utf8")); } catch { return { customers: {}, payments: [], dues: [] }; } };
const save = (d) => fs.writeFileSync(DB, JSON.stringify(d, null, 2));

// ---- Python RiskEngine via Graft (falls back to a local rule if the graft isn't installed) ----
let Risk = null;
try {
  const g = require(process.env.GRAFT_RISK_PKG || "@graft/pypi-khata-risk");
  g.GraftConfig.host = process.env.RISK_HOST || "ws://localhost:8090/ws"; // Python Gateway
  Risk = g.RiskEngine;
  console.log("[ledger] RiskEngine graft loaded (Python, via Graftcode)");
} catch (e) { console.log("[ledger] RiskEngine graft not installed - using local fallback"); }
const call = async (name, args, fallback) => {
  if (Risk) {
    const fn = Risk[name] || Risk[name.replace(/_(\w)/g, (_, c) => c.toUpperCase())];
    try { return { value: await fn(...args), engine: "python-graft" }; } catch (e) { console.log("[ledger] graft call failed:", e.message); }
  }
  return { value: fallback(...args), engine: "local-fallback" };
};
const fbScore = (a, avg, h, n) => Math.min(100, (avg > 0 && a > avg * 3 ? 40 : 0) + (a >= 10000 ? 20 : 0) + (h < 6 || h >= 23 ? 20 : 0) + (n >= 5 ? 25 : 0));
const fbDefault = (due, days) => (due > 2000 && days > 30 ? "HIGH" : due > 500 || days > 7 ? "MEDIUM" : "LOW");

const today = () => new Date().toISOString().slice(0, 10);
const key = (n) => String(n).trim().toLowerCase();

class Ledger {
  /** Add or update a customer. Returns the customer as JSON. */
  static addCustomer(name, phone) {
    const d = load();
    d.customers[key(name)] = { name: String(name).trim(), phone: String(phone || ""), since: today() };
    save(d);
    return JSON.stringify(d.customers[key(name)]);
  }

  /** Record a UPI/cash payment received from a customer. Scores it for risk via the Python engine. */
  static async recordPayment(customer, amount, mode) {
    const d = load();
    amount = Number(amount);
    if (!d.customers[key(customer)]) d.customers[key(customer)] = { name: customer, phone: "", since: today() };
    const prev = d.payments.filter((p) => key(p.customer) === key(customer));
    const avg = prev.length ? prev.reduce((s, p) => s + p.amount, 0) / prev.length : 0;
    const now = new Date();
    const lastHour = d.payments.filter((p) => now - new Date(p.at) < 3600e3).length;
    const args = [amount, avg, now.getHours(), lastHour];
    const score = await call("score_payment", args, fbScore);
    const why = await call("explain_payment", args, () => "local rule");
    const p = { id: d.payments.length + 1, customer, amount, mode: mode || "UPI", at: now.toISOString(), risk: score.value, reason: why.value, engine: score.engine };
    d.payments.push(p);
    // a payment automatically settles that customer's open dues (oldest first)
    let left = amount;
    for (const due of d.dues.filter((x) => key(x.customer) === key(customer) && x.open > 0)) {
      const take = Math.min(left, due.open); due.open -= take; left -= take; if (!left) break;
    }
    save(d);
    return JSON.stringify(p);
  }

  /** Give goods on credit (khata / udhaar). */
  static addDue(customer, amount, note) {
    const d = load();
    if (!d.customers[key(customer)]) d.customers[key(customer)] = { name: customer, phone: "", since: today() };
    const due = { id: d.dues.length + 1, customer, amount: Number(amount), open: Number(amount), note: note || "", on: new Date().toISOString() };
    d.dues.push(due); save(d);
    return JSON.stringify(due);
  }

  /** Who owes money, how much, and how likely they are to default (Python engine). Optional minimum amount. */
  static async outstandingDues(minAmount) {
    const d = load(); const by = {};
    for (const x of d.dues.filter((x) => x.open > 0)) {
      const k = key(x.customer); by[k] = by[k] || { customer: x.customer, owes: 0, oldest: x.on };
      by[k].owes += x.open; if (x.on < by[k].oldest) by[k].oldest = x.on;
    }
    const rows = [];
    for (const r of Object.values(by)) {
      if (r.owes < Number(minAmount || 0)) continue;
      const days = Math.floor((Date.now() - new Date(r.oldest)) / 864e5);
      const paid = d.payments.filter((p) => key(p.customer) === key(r.customer)).length;
      const risk = await call("default_risk", [r.owes, days, paid], fbDefault);
      rows.push({ customer: r.customer, owes: r.owes, daysOverdue: days, phone: (d.customers[key(r.customer)] || {}).phone || "", defaultRisk: risk.value, engine: risk.engine });
    }
    return JSON.stringify(rows.sort((a, b) => b.owes - a.owes));
  }

  /** Today's collection summary: total, count, by mode, flagged payments. */
  static todaySummary() {
    const d = load(); const t = today();
    const ps = d.payments.filter((p) => p.at.slice(0, 10) === t);
    const byMode = {}; ps.forEach((p) => (byMode[p.mode] = (byMode[p.mode] || 0) + p.amount));
    return JSON.stringify({ date: t, total: ps.reduce((s, p) => s + p.amount, 0), count: ps.length, byMode, flagged: ps.filter((p) => p.risk >= 50).length, totalOutstanding: d.dues.reduce((s, x) => s + x.open, 0) });
  }

  /** Most recent payments (default 10). */
  static recentPayments(limit) {
    return JSON.stringify(load().payments.slice(-(Number(limit) || 10)).reverse());
  }

  /** Payments with risk score at or above threshold (default 50) - for fraud review. */
  static flaggedPayments(threshold) {
    const t = Number(threshold) || 50;
    return JSON.stringify(load().payments.filter((p) => p.risk >= t).reverse());
  }

  /** WhatsApp-ready polite reminder text for a customer's pending dues (Hinglish). */
  static async reminderMessage(customer) {
    const rows = JSON.parse(await Ledger.outstandingDues(0));
    const r = rows.find((x) => key(x.customer) === key(customer));
    if (!r) return `${customer} has no pending dues.`;
    return `Namaste ${r.customer} ji, aapka khata balance Rs ${r.owes} pending hai (${r.daysOverdue} din). Kripya Paytm UPI se payment kar dijiye. Dhanyavaad!`;
  }

  /** Load demo data (resets ledger). */
  static seedDemo() {
    const now = Date.now(), ago = (d) => new Date(now - d * 864e5).toISOString();
    const d = { customers: {}, payments: [], dues: [] };
    [["Ramesh", "98100xxxx1"], ["Sunita", "98100xxxx2"], ["Imran", "98100xxxx3"], ["Priya", "98100xxxx4"]].forEach(([n, ph]) => (d.customers[key(n)] = { name: n, phone: ph, since: ago(90).slice(0, 10) }));
    [["Ramesh", 320, "UPI"], ["Sunita", 150, "Cash"], ["Priya", 540, "UPI"], ["Ramesh", 280, "UPI"]].forEach(([c, a, m], i) =>
      d.payments.push({ id: i + 1, customer: c, amount: a, mode: m, at: new Date(now - (4 - i) * 36e5).toISOString(), risk: 0, reason: "looks normal", engine: "seed" }));
    [["Imran", 2600, "monthly ration", 45], ["Sunita", 450, "milk + bread", 10], ["Ramesh", 800, "rice 10kg", 3]].forEach(([c, a, n, days], i) =>
      d.dues.push({ id: i + 1, customer: c, amount: a, open: a, note: n, on: ago(days) }));
    save(d);
    return "Demo data loaded: 4 customers, 4 payments, 3 open dues.";
  }
}

module.exports = { Ledger };

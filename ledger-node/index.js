// Kirana Khata Copilot - Ledger service (Node.js).
// Every public static method below is exposed by Graftcode Gateway to:
//   - the web dashboard (frontend -> backend Graft)
//   - AI agents (MCP tools at /mcp)
// and this service itself calls the Python RiskEngine through a Graft (backend -> backend).
const fs = require("fs");
const path = require("path");

const DB = path.join(__dirname, "data.json");
const load = () => { try { const d = JSON.parse(fs.readFileSync(DB, "utf8")); d.alerts = d.alerts || []; return d; } catch { return { customers: {}, payments: [], dues: [], alerts: [] }; } };
const save = (d) => fs.writeFileSync(DB, JSON.stringify(d, null, 2));

// ---- Python RiskEngine via Graft (falls back to a local rule if the graft isn't installed) ----
let Risk = null, Py = {};
try {
  const g = require(process.env.GRAFT_RISK_PKG || "@graft/pypi-khata-risk");
  g.GraftConfig.host = process.env.RISK_HOST || "ws://localhost:8090/ws"; // Python Gateway
  Risk = g.RiskEngine; Py = { Fraud: g.FraudModel, Credit: g.CreditEngine, Forecast: g.Forecaster, NLP: g.KhataNLP };
  console.log("[ledger] RiskEngine graft loaded (Python, via Graftcode)");
} catch (e) { console.log("[ledger] RiskEngine graft not installed - using local fallback"); }
const call = async (name, args, fallback) => {
  if (Risk) {
    const fn = Risk[name] || Risk[name.replace(/_(\w)/g, (_, c) => c.toUpperCase())];
    try { return { value: await fn(...args), engine: "python-graft" }; } catch (e) { console.log("[ledger] graft call failed:", e.message); }
  }
  return { value: fallback(...args), engine: "local-fallback" };
};
// call a v1.1 Python class method (JSON-string contract); fallback keeps the shop running if Python is down
const py = async (cls, name, args, fallback) => {
  const C = Py[cls], fn = C && (C[name] || C[name.replace(/_(\w)/g, (_, c) => c.toUpperCase())]);
  if (fn) { try { return { value: JSON.parse(await fn(...args)), engine: "python-graft" }; } catch (e) { console.log(`[ledger] ${cls}.${name} failed:`, e.message); } }
  return { value: fallback(...args), engine: "local-fallback" };
};
const fbScore = (a, avg, h, n) => Math.min(100, (avg > 0 && a > avg * 3 ? 40 : 0) + (a >= 10000 ? 20 : 0) + (h < 6 || h >= 23 ? 20 : 0) + (n >= 5 ? 25 : 0));
const fbDefault = (due, days) => (due > 2000 && days > 30 ? "HIGH" : due > 500 || days > 7 ? "MEDIUM" : "LOW");

const today = () => new Date().toISOString().slice(0, 10);
const key = (n) => String(n).trim().toLowerCase();
const ensure = (d, c) => { if (!d.customers[key(c)]) d.customers[key(c)] = { name: String(c).trim(), phone: "", since: today() }; return d.customers[key(c)].name; };
const MERCHANT_VPA = process.env.MERCHANT_VPA || "htaylor@ptyes", SHOP = process.env.SHOP_NAME || "Sharma Kirana Store";
const inr = (n) => "Rs " + Math.round(n).toLocaleString("en-IN");
const fbFraud = (a, h, hr, v, avg) => { const s = fbScore(a, avg, hr, v); return { score: s, level: s >= 60 ? "HIGH" : s >= 30 ? "MEDIUM" : "LOW", zscore: 0, signals: ["local rule"] }; };

class Ledger {
  /** Add or update a customer. Returns the customer as JSON. */
  static addCustomer(name, phone) {
    const d = load(); ensure(d, name); d.customers[key(name)].phone = String(phone || ""); save(d);
    return JSON.stringify(d.customers[key(name)]);
  }

  /** Record a UPI/cash/card payment. Scored by the Python FraudModel (z-score, structuring, velocity, odd hour). */
  static async recordPayment(customer, amount, mode, at) {
    const d = load(); customer = ensure(d, customer); amount = Number(amount);
    const now = at ? new Date(at) : new Date();
    const hist = d.payments.filter((p) => key(p.customer) === key(customer)).map((p) => p.amount);
    const shopAvg = d.payments.length ? d.payments.reduce((s, p) => s + p.amount, 0) / d.payments.length : 0;
    const v = d.payments.filter((p) => key(p.customer) === key(customer) && Math.abs(now - new Date(p.at)) < 600e3).length + 1;
    const r = await py("Fraud", "analyze_payment", [amount, JSON.stringify(hist), now.getHours(), v, shopAvg], fbFraud);
    const p = { id: d.payments.length + 1, customer, amount, mode: mode || "UPI", at: now.toISOString(), risk: r.value.score, level: r.value.level, reason: r.value.signals.join(", "), engine: r.engine };
    d.payments.push(p);
    if (p.risk >= 50) d.alerts.push({ id: d.alerts.length + 1, at: p.at, paymentId: p.id, text: `${customer} paid ${inr(amount)} - risk ${p.risk}: ${p.reason}` });
    let left = amount; // payment settles oldest open dues first
    for (const due of d.dues.filter((x) => key(x.customer) === key(customer) && x.open > 0)) { const t = Math.min(left, due.open); due.open -= t; left -= t; if (!left) break; }
    save(d);
    return JSON.stringify(p);
  }

  /** Give goods on credit (khata / udhaar). Warns if it exceeds the customer's recommended credit limit. */
  static async addDue(customer, amount, note) {
    const d = load(); customer = ensure(d, customer);
    const due = { id: d.dues.length + 1, customer, amount: Number(amount), open: Number(amount), note: note || "", on: new Date().toISOString() };
    d.dues.push(due); save(d);
    const prof = JSON.parse(await Ledger.customerProfile(customer));
    due.warning = prof.recommendedLimit && prof.openDue > prof.recommendedLimit ? `Over recommended khata limit of ${inr(prof.recommendedLimit)} (grade ${prof.grade})` : "";
    return JSON.stringify(due);
  }

  /** Who owes money, how much, with credit grade from the Python CreditEngine. Optional minimum amount. */
  static async outstandingDues(minAmount) {
    const d = load(), rows = [];
    const names = [...new Set(d.dues.filter((x) => x.open > 0).map((x) => key(x.customer)))];
    for (const k of names) {
      const open = d.dues.filter((x) => key(x.customer) === k && x.open > 0);
      const owes = open.reduce((s, x) => s + x.open, 0);
      if (owes < Number(minAmount || 0)) continue;
      const c = d.customers[k] || { name: k };
      const prof = JSON.parse(await Ledger.customerProfile(c.name));
      rows.push({ customer: c.name, owes, daysOverdue: prof.oldestOpenDays, phone: c.phone || "", creditScore: prof.score, grade: prof.grade, defaultRisk: { A: "LOW", B: "LOW", C: "MEDIUM", D: "HIGH" }[prof.grade], engine: prof.engine });
    }
    return JSON.stringify(rows.sort((a, b) => b.owes - a.owes));
  }

  /** Khata credit score (300-900), grade and recommended credit limit for a customer (Python CreditEngine). */
  static async customerProfile(customer) {
    const d = load(), k = key(customer);
    const ps = d.payments.filter((p) => key(p.customer) === k).map(({ amount, at }) => ({ amount, at }));
    const ds = d.dues.filter((x) => key(x.customer) === k).map(({ amount, open, on }) => ({ amount, open, on }));
    const r = await py("Credit", "credit_profile", [JSON.stringify(ps), JSON.stringify(ds)], () => ({ score: 600, grade: "C", recommendedLimit: 500, openDue: ds.reduce((s, x) => s + x.open, 0), oldestOpenDays: 0, visits: ps.length }));
    return JSON.stringify({ customer: (d.customers[k] || {}).name || customer, ...r.value, engine: r.engine });
  }

  /** Today's summary: total, count, by mode, flagged payments, outstanding khata. */
  static todaySummary() {
    const d = load(), t = today(), ps = d.payments.filter((p) => p.at.slice(0, 10) === t), byMode = {};
    ps.forEach((p) => (byMode[p.mode] = (byMode[p.mode] || 0) + p.amount));
    return JSON.stringify({ date: t, total: ps.reduce((s, p) => s + p.amount, 0), count: ps.length, byMode, flagged: ps.filter((p) => p.risk >= 50).length, totalOutstanding: d.dues.reduce((s, x) => s + x.open, 0), customers: Object.keys(d.customers).length });
  }

  /** Last 14 days of collections plus an N-day forecast from the Python Forecaster (trend + weekday seasonality). */
  static async cashflowForecast(days) {
    const d = load(), hist = [];
    for (let i = 13; i >= 0; i--) { const dt = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); hist.push({ date: dt, total: d.payments.filter((p) => p.at.slice(0, 10) === dt && p.risk < 50).reduce((s, p) => s + p.amount, 0) }); }
    const r = await py("Forecast", "forecast_cashflow", [JSON.stringify(hist), Number(days) || 7], () => []);
    return JSON.stringify({ history: hist, forecast: r.value, engine: r.engine });
  }

  /** Most recent payments (default 10). */
  static recentPayments(limit) { return JSON.stringify(load().payments.slice(-(Number(limit) || 10)).reverse()); }

  /** Payments with risk score at or above threshold (default 50) - for fraud review. */
  static flaggedPayments(threshold) { const t = Number(threshold) || 50; return JSON.stringify(load().payments.filter((p) => p.risk >= t).reverse()); }

  /** Live fraud alerts after a given alert id (dashboard polls this; Soundbox-style feed). */
  static alertsSince(lastId) { return JSON.stringify(load().alerts.filter((a) => a.id > (Number(lastId) || 0))); }

  /** Paytm UPI collect link for a customer's pending dues (render as QR or send on WhatsApp). */
  static async collectLink(customer) {
    const rows = JSON.parse(await Ledger.outstandingDues(0)), r = rows.find((x) => key(x.customer) === key(customer));
    const amt = r ? r.owes : 0;
    const upi = `upi://pay?pa=${MERCHANT_VPA}&pn=${encodeURIComponent(SHOP)}&am=${amt}&cu=INR&tn=${encodeURIComponent("Khata " + customer)}`;
    return JSON.stringify({ customer, amount: amt, upi });
  }

  /** WhatsApp-ready polite Hinglish reminder with UPI collect link. */
  static async reminderMessage(customer) {
    const rows = JSON.parse(await Ledger.outstandingDues(0)), r = rows.find((x) => key(x.customer) === key(customer));
    if (!r) return `${customer} ka koi payment baaki nahi hai.`;
    const { upi } = JSON.parse(await Ledger.collectLink(customer));
    return `Namaste ${r.customer} ji, ${SHOP} mein aapka khata balance ${inr(r.owes)} pending hai (${r.daysOverdue} din). Paytm UPI se pay karein: ${upi}  Dhanyavaad!`;
  }

  /** Copilot: understands Hinglish/English shop talk (Python KhataNLP) and executes it. e.g. "Ramesh ko 500 ka udhaar diya", "aaj kitna collection hua". */
  static async ask(text) {
    const { value: c, engine } = await py("NLP", "parse_command", [String(text)], () => ({ intent: "unknown" }));
    const out = (reply, data) => JSON.stringify({ intent: c.intent, parsed: c, reply, data, engine });
    switch (c.intent) {
      case "payment": { if (!c.customer || !c.amount) break; const p = JSON.parse(await Ledger.recordPayment(c.customer, c.amount, c.mode)); return out(`${p.customer} se ${inr(p.amount)} ${p.mode} mila. Risk ${p.risk}/100 (${p.reason}).`, p); }
      case "add_due": { if (!c.customer || !c.amount) break; const x = JSON.parse(await Ledger.addDue(c.customer, c.amount, c.note)); return out(`${x.customer} ke khate mein ${inr(x.amount)} udhaar likh diya.${x.warning ? " Warning: " + x.warning : ""}`, x); }
      case "summary": { const s = JSON.parse(Ledger.todaySummary()); return out(`Aaj ${s.count} payments se ${inr(s.total)} collection hua. ${s.flagged} suspicious. Bazaar mein ${inr(s.totalOutstanding)} udhaar baaki hai.`, s); }
      case "dues": { const r = JSON.parse(await Ledger.outstandingDues(c.amount || 0)); return out(r.length ? r.map((x) => `${x.customer}: ${inr(x.owes)} (${x.daysOverdue} din, grade ${x.grade})`).join("; ") : "Kisi ka paisa baaki nahi.", r); }
      case "remind": { if (!c.customer) break; return out(await Ledger.reminderMessage(c.customer)); }
      case "credit_profile": { if (!c.customer) break; const p = JSON.parse(await Ledger.customerProfile(c.customer)); return out(`${p.customer}: credit score ${p.score} (grade ${p.grade}), recommended khata limit ${inr(p.recommendedLimit)}.`, p); }
      case "flagged": { const f = JSON.parse(Ledger.flaggedPayments(50)); return out(f.length ? `${f.length} suspicious payments: ` + f.slice(0, 5).map((p) => `${p.customer} ${inr(p.amount)} (risk ${p.risk})`).join(", ") : "Koi suspicious payment nahi.", f); }
      case "forecast": { const f = JSON.parse(await Ledger.cashflowForecast(7)); const t = f.forecast.reduce((s, x) => s + x.total, 0); return out(`Agle 7 din ka anumaan: ${inr(t)} collection.`, f); }
    }
    return out("Samajh nahi aaya. Try: 'Ramesh ko 500 ka udhaar diya', 'Sunita ne 300 cash diye', 'aaj kitna collection hua', 'fraud dikhao'.");
  }

  /** Soundbox simulator: streams N realistic payments (incl. a fraud pattern) through the full Node->Python pipeline. */
  static async simulateRush(n) {
    const d = load(), names = Object.values(d.customers).map((c) => c.name).concat(["Arjun", "Meena", "Kabir"]);
    const res = [];
    for (let i = 0; i < (Number(n) || 8); i++) {
      const fraud = i === 3 || i === 6;
      const who = fraud ? "Unknown-" + (1000 + Math.floor(Math.random() * 9000)) : names[Math.floor(Math.random() * names.length)];
      const amt = fraud ? [9999, 9800, 15000][Math.floor(Math.random() * 3)] : Math.round((50 + Math.random() * 600) / 10) * 10;
      res.push(JSON.parse(await Ledger.recordPayment(who, amt, Math.random() < 0.75 ? "UPI" : "Cash")));
    }
    return JSON.stringify({ count: res.length, flagged: res.filter((p) => p.risk >= 50).length, total: res.reduce((s, p) => s + p.amount, 0) });
  }

  /** Load 14 days of realistic demo history (resets ledger). */
  static async seedDemo() {
    save({ customers: {}, payments: [], dues: [], alerts: [] });
    const d = load(), now = Date.now(), ago = (days, h = 10) => new Date(now - days * 864e5 - (Date.now() % 864e5) + h * 36e5).toISOString();
    const people = { Ramesh: [300, 60], Sunita: [180, 40], Imran: [450, 120], Priya: [520, 90], Gupta_ji: [900, 200], Anil: [120, 30] };
    for (const n of Object.keys(people)) d.customers[key(n.replace("_", " "))] = { name: n.replace("_", " "), phone: "98100" + String(Math.random()).slice(2, 7), since: ago(120).slice(0, 10) };
    let id = 1;
    for (let day = 14; day >= 1; day--) {
      const wk = new Date(now - day * 864e5).getDay(), boost = wk === 0 || wk === 6 ? 1.4 : 1;
      for (const [n, [mu, sd]] of Object.entries(people)) if (Math.random() < 0.75 * boost) {
        d.payments.push({ id: id++, customer: n.replace("_", " "), amount: Math.max(20, Math.round((mu + (Math.random() - 0.5) * 2 * sd) * boost / 10) * 10), mode: Math.random() < 0.7 ? "UPI" : "Cash", at: ago(day, 9 + Math.floor(Math.random() * 11)), risk: 0, level: "LOW", reason: "looks normal", engine: "seed" });
      }
    }
    [["Imran", 2600, "monthly ration", 45], ["Sunita", 450, "milk + bread", 10], ["Ramesh", 800, "rice 10kg", 3], ["Anil", 1500, "oil + atta", 25]].forEach(([c, a, n, days], i) => d.dues.push({ id: i + 1, customer: c, amount: a, open: a, note: n, on: ago(days) }));
    save(d);
    return `Demo loaded: ${Object.keys(d.customers).length} customers, ${d.payments.length} payments over 14 days, 4 open khata dues.`;
  }
}

module.exports = { Ledger };

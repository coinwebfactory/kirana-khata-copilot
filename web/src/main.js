import { Ledger } from "./graft.js";
const $ = (s) => document.querySelector(s), inr = (n) => "₹" + Number(n).toLocaleString("en-IN");
const log = (m) => { const l = $("#log"); l.textContent = `${new Date().toLocaleTimeString()}  ${m}\n` + l.textContent; };
const g = async (name, ...args) => { const t = performance.now(); const r = await Ledger[name](...args); log(`Ledger.${name}(${args.map((a) => JSON.stringify(a)).join(", ")})  ${Math.round(performance.now() - t)}ms`); return r; };
const band = (r) => (r >= 50 ? "hi" : r >= 20 ? "mid" : "lo");

async function refresh() {
  const s = JSON.parse(await g("todaySummary"));
  $("#k1").textContent = inr(s.total); $("#k2").textContent = s.count; $("#k3").textContent = inr(s.totalOutstanding); $("#k4").textContent = s.flagged;
  const ps = JSON.parse(await g("recentPayments", 8));
  $("#pays").innerHTML = ps.map((p) => `<tr><td>${p.customer}</td><td>${inr(p.amount)}</td><td>${p.mode}</td><td><span class="pill ${band(p.risk)}" title="${p.reason}">${p.risk}</span></td></tr>`).join("");
  const ds = JSON.parse(await g("outstandingDues", 0));
  $("#dues").innerHTML = ds.map((d) => `<tr><td>${d.customer}</td><td>${inr(d.owes)}</td><td>${d.daysOverdue}</td><td><span class="pill ${d.defaultRisk}">${d.defaultRisk}</span></td><td><button class="ghost" data-c="${d.customer}">Remind</button></td></tr>`).join("");
}
$("#pay").onsubmit = async (e) => { e.preventDefault(); const f = e.target;
  const p = JSON.parse(await g("recordPayment", f.c.value, Number(f.a.value), f.m.value));
  $("#payres").textContent = `Risk ${p.risk}/100 — ${p.reason}  [scored by ${p.engine}]`; f.reset(); refresh(); };
$("#due").onsubmit = async (e) => { e.preventDefault(); const f = e.target; await g("addDue", f.c.value, Number(f.a.value), f.n.value); f.reset(); refresh(); };
$("#dues").onclick = async (e) => { const c = e.target.dataset.c; if (c) alert(await g("reminderMessage", c)); };
$("#seed").onclick = async () => { await g("seedDemo"); refresh(); };
refresh().catch((e) => log("ERROR " + e.message + " — is the ledger Gateway running?"));

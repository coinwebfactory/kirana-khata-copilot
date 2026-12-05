import QRCode from "qrcode";
import { Ledger, GATEWAY } from "./graft.js";
const $ = (s) => document.querySelector(s), inr = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
const VPA = "htaylor@ptyes", SHOP = "Sharma Kirana Store";
const log = (m) => { const l = $("#log"); l.textContent = `${new Date().toLocaleTimeString()}  ${m}\n` + l.textContent; };
// every UI action is a direct method call on the Graft - no fetch(), no URLs, no DTOs
const g = async (name, ...args) => {
  const t = performance.now();
  try { const r = await Ledger[name](...args); log(`Ledger.${name}(${args.map((a) => JSON.stringify(a)).join(", ")})  ✓ ${Math.round(performance.now() - t)}ms`); $("#st-node").className = "dot on"; return r; }
  catch (e) { log(`Ledger.${name} ✗ ${e.message}`); $("#st-node").className = "dot off"; throw e; }
};
const J = async (...a) => JSON.parse(await g(...a));
const band = (r) => (r >= 50 ? "hi" : r >= 25 ? "mid" : "lo");
const engine = (e) => ($("#st-py").className = "dot " + (e === "python-graft" ? "on" : e ? "off" : ""));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

QRCode.toCanvas($("#qr"), `upi://pay?pa=${VPA}&pn=${encodeURIComponent(SHOP)}&cu=INR`, { width: 190, margin: 1, color: { dark: "#002e6e" } });

async function refresh() {
  const s = await J("todaySummary");
  $("#k1").textContent = inr(s.total); $("#k2").textContent = s.count; $("#k3").textContent = inr(s.totalOutstanding); $("#k4").textContent = s.flagged;
  const ps = await J("recentPayments", 7);
  $("#pays").innerHTML = ps.map((p) => `<tr><td>${esc(p.customer)}</td><td><b>${inr(p.amount)}</b></td><td>${p.mode}</td><td><span class="pill ${band(p.risk)}" title="${esc(p.reason)}">${p.risk}</span></td></tr>`).join("");
  const ds = await J("outstandingDues", 0); if (ds[0]) engine(ds[0].engine);
  const lim = {};
  await Promise.all(ds.map(async (d) => (lim[d.customer] = (await J("customerProfile", d.customer)).recommendedLimit)));
  $("#dues").innerHTML = ds.map((d) => `<tr><td>${esc(d.customer)}</td><td><b>${inr(d.owes)}</b></td><td>${d.daysOverdue}</td><td><span class="pill ${d.grade}">${d.creditScore} · ${d.grade}</span></td><td>${inr(lim[d.customer] || 0)}</td>
    <td><button class="btn sm" data-p="${esc(d.customer)}">Profile</button><button class="btn sm" data-r="${esc(d.customer)}">📲 Remind</button></td></tr>`).join("") || `<tr><td colspan="6">Sab hisaab barabar 🙏</td></tr>`;
  drawChart(await J("cashflowForecast", 7));
}

function drawChart({ history, forecast }) {
  const all = [...history.map((h) => ({ ...h, f: 0 })), ...forecast.map((h) => ({ ...h, f: 1 }))];
  const W = 640, H = 210, pad = 22, max = Math.max(1, ...all.map((d) => d.total)) * 1.15, bw = (W - pad) / all.length;
  $("#k5").textContent = inr(forecast.reduce((s, x) => s + x.total, 0));
  $("#cf").innerHTML = `<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#cfe8d0"/><rect width="3" height="6" fill="#2e7d32"/></pattern></defs>` +
    [0.25, 0.5, 0.75].map((t) => `<line x1="${pad}" x2="${W}" y1="${H - 18 - t * (H - 30)}" y2="${H - 18 - t * (H - 30)}" stroke="#eadfc8" stroke-dasharray="3 4"/><text x="0" y="${H - 14 - t * (H - 30)}" font-size="9" fill="#7a6a55">${Math.round((t * max) / 1000)}k</text>`).join("") +
    all.map((d, i) => { const h = (d.total / max) * (H - 30), x = pad + i * bw + 3, y = H - 18 - h, day = new Date(d.date).toLocaleDateString("en-IN", { weekday: "narrow" });
      return `<rect x="${x}" y="${y}" width="${bw - 6}" height="${h}" rx="3" fill="${d.f ? "url(#hatch)" : "#f28c18"}"><title>${d.date}: ${inr(d.total)}${d.f ? " (forecast)" : ""}</title></rect><text x="${x + (bw - 6) / 2}" y="${H - 5}" font-size="9" text-anchor="middle" fill="#7a6a55">${day}</text>`; }).join("") +
    `<line x1="${pad + history.length * bw}" x2="${pad + history.length * bw}" y1="6" y2="${H - 16}" stroke="#2e7d32" stroke-dasharray="4 3"/><text x="${pad + history.length * bw + 4}" y="14" font-size="10" fill="#2e7d32">AI forecast →</text>`;
}

// ---- live fraud feed (polls the ledger; Soundbox style) ----
let lastAlert = 0;
async function pollAlerts() {
  try {
    const a = JSON.parse(await Ledger.alertsSince(lastAlert));
    if (a.length) {
      if (lastAlert === 0) $("#alerts").innerHTML = "";
      a.forEach((x) => { lastAlert = Math.max(lastAlert, x.id); $("#alerts").insertAdjacentHTML("afterbegin", `<li>⚠️ ${esc(x.text)}<time>${new Date(x.at).toLocaleTimeString()}</time></li>`); });
      speak(`Savdhaan! ${a.length} sandigdh payment aaya hai.`);
    }
  } catch {}
}
setInterval(pollAlerts, 2500);

// ---- Munim-ji copilot ----
const say = (txt, who, meta) => { $("#chat").insertAdjacentHTML("beforeend", `<div class="msg ${who}">${esc(txt)}${meta ? `<span class="meta">${esc(meta)}</span>` : ""}</div>`); $("#chat").scrollTop = 1e9; };
async function ask(q) {
  if (!q.trim()) return; say(q, "me"); $("#q").value = "";
  const r = await J("ask", q); engine(r.engine);
  say(r.reply, "bot", `intent: ${r.intent}${r.parsed?.customer ? " · " + r.parsed.customer : ""}${r.parsed?.amount ? " · ₹" + r.parsed.amount : ""} · ${r.engine}`);
  speak(r.reply.replace(/upi:\/\/\S+/, "")); refresh();
}
// ---- Munim-ji's voice: Indian number words + Hindi voice ----
const words = (n) => { n = Math.round(n); const l = Math.floor(n / 1e5), h = Math.floor((n % 1e5) / 1000), r = Math.round((n % 1000) / 10) * 10;
  return [l && `${l} lakh`, h && `${h} hazaar`, r && `${r}`].filter(Boolean).join(" ") || "zero"; };
const spoken = (t) => t.replace(/upi:\/\/\S+/g, "").replace(/(?:Rs|₹)\s?([\d,]+)/g, (_, n) => `${words(+n.replace(/,/g, ""))} rupaye`)
  .replace(/(\d+)\/100/g, "$1").replace(/\(([^)]*)\)/g, ", $1,").replace(/;/g, ".").replace(/\bdin\b/g, "din");
let voiceOn = localStorage.getItem("voice") !== "off";
// Hinglish -> Devanagari so Hindi voices speak real Hindi (reply vocabulary is template-based, so a small dictionary covers it)
const HI_PHRASES = [[/Over recommended khata limit of/gi, "सुझाई गई खाता सीमा से ज़्यादा,"], [/recommended khata limit/gi, "सुझाई गई खाता सीमा"], [/credit score/gi, "क्रेडिट स्कोर"],
  [/suspicious payments?/gi, "संदिग्ध पेमेंट"], [/Samajh nahi aaya/gi, "समझ नहीं आया"], [/Sharma Kirana Store/gi, "शर्मा किराना स्टोर"], [/Paytm UPI/gi, "पेटीएम यू पी आई"], [/Try:.*$/i, "दोबारा बोलिए।"]];
const HI = { aaj: "आज", payments: "पेमेंट", payment: "पेमेंट", se: "से", collection: "कलेक्शन", hua: "हुआ", suspicious: "संदिग्ध", bazaar: "बाज़ार", mein: "में", udhaar: "उधार", baaki: "बाकी", hai: "है",
  ke: "के", khate: "खाते", likh: "लिख", diya: "दिया", warning: "चेतावनी", mila: "मिला", risk: "रिस्क", din: "दिन", grade: "ग्रेड", agle: "अगले", ka: "का", anumaan: "अनुमान", namaste: "नमस्ते", ji: "जी",
  aapka: "आपका", khata: "खाता", balance: "बैलेंस", pending: "बाकी", karein: "करें", pay: "पे", dhanyavaad: "धन्यवाद", savdhaan: "सावधान", sandigdh: "संदिग्ध", aaya: "आया", kisi: "किसी", koi: "कोई", nahi: "नहीं",
  paisa: "पैसा", lakh: "लाख", hazaar: "हज़ार", rupaye: "रुपये", zero: "शून्य", munim: "मुनीम", haazir: "हाज़िर", upi: "यू पी आई", cash: "कैश", card: "कार्ड", looks: "", normal: "सामान्य", local: "लोकल", rule: "नियम",
  "high-value": "बड़ी रकम", odd: "अजीब", hour: "समय", velocity: "तेज़ी", new: "नया", payer: "ग्राहक", shop: "दुकान", average: "औसत", ticket: "बिल", just: "", under: "थोड़ा कम,", reporting: "रिपोर्टिंग", threshold: "सीमा",
  structuring: "", large: "बड़ी", round: "गोल", amount: "रकम", sab: "सब", hisaab: "हिसाब", barabar: "बराबर",
  ramesh: "रमेश", sunita: "सुनीता", imran: "इमरान", priya: "प्रिया", gupta: "गुप्ता", anil: "अनिल", arjun: "अर्जुन", meena: "मीना", kabir: "कबीर", unknown: "अनजान", testwala: "टेस्टवाला" };
const toHindi = (t) => { HI_PHRASES.forEach(([re, h]) => (t = t.replace(re, h))); return t.replace(/[A-Za-z][A-Za-z-]*/g, (w) => (HI[w.toLowerCase()] ?? w)).replace(/\bx\b/gi, "गुना"); };
// best Indian voice first: Edge natural (Swara/Madhur), Chrome "Google हिन्दी", then Indian-English natural voices. Never a US voice.
const RANK = [(v) => /Swara/i.test(v.name), (v) => /Madhur/i.test(v.name), (v) => /Google/.test(v.name) && /^hi/i.test(v.lang), (v) => /^hi/i.test(v.lang),
  (v) => /Neerja/i.test(v.name), (v) => /Prabhat/i.test(v.name), (v) => /en[-_]IN/i.test(v.lang)];
const indianVoices = () => (window.speechSynthesis ? speechSynthesis.getVoices().filter((v) => /^(hi|en)[-_]IN/i.test(v.lang) || /^hi/i.test(v.lang)) : []);
let chosen = null;
function loadVoices() {
  const vs = indianVoices(), saved = localStorage.getItem("voiceName");
  chosen = vs.find((v) => v.name === saved) || RANK.map((f) => vs.find(f)).find(Boolean) || null;
  $("#voicepick").innerHTML = vs.length ? vs.sort((a, b) => RANK.findIndex((f) => f(a)) - RANK.findIndex((f) => f(b))).map((v) => `<option ${v === chosen ? "selected" : ""}>${esc(v.name)}</option>`).join("") : `<option>No Indian voice found</option>`;
  $("#voicehint").textContent = vs.length ? "" : "Open this page in Microsoft Edge (Swara / Madhur) or Chrome (Google हिन्दी) for an Indian voice.";
}
if (window.speechSynthesis) { speechSynthesis.onvoiceschanged = loadVoices; loadVoices(); }
$("#voicepick").onchange = (e) => { chosen = indianVoices().find((v) => v.name === e.target.value) || null; localStorage.setItem("voiceName", chosen?.name || ""); speak("Namaste! Munim ji haazir hai."); };
function speak(t) {
  if (!voiceOn || !window.speechSynthesis || !chosen) return; // no Indian voice -> stay silent rather than sound foreign
  const hindi = /^hi/i.test(chosen.lang), u = new SpeechSynthesisUtterance(hindi ? toHindi(spoken(t)) : spoken(t));
  u.voice = chosen; u.lang = chosen.lang; u.rate = hindi ? 1 : 0.95;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
window.__hi = (t) => toHindi(spoken(t));
window.speechSynthesis?.getVoices();
$("#voice").onclick = () => { voiceOn = !voiceOn; localStorage.setItem("voice", voiceOn ? "on" : "off"); $("#voice").textContent = voiceOn ? "🔊" : "🔇"; $("#voice").classList.toggle("on", voiceOn); if (voiceOn) speak("Namaste! Munim ji haazir hai."); };
$("#voice").textContent = voiceOn ? "🔊" : "🔇";
window.__spoken = spoken;
$("#ask").onsubmit = (e) => { e.preventDefault(); ask($("#q").value); };
document.querySelectorAll(".chips span").forEach((c) => (c.onclick = () => ask(c.textContent)));
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
$("#mic").onclick = () => {
  if (!SR) return alert("Voice needs Chrome/Edge");
  const r = new SR(); r.lang = "hi-IN"; r.interimResults = false; $("#mic").classList.add("live");
  r.onresult = (e) => ask(e.results[0][0].transcript); r.onend = () => $("#mic").classList.remove("live"); r.start();
};

// ---- counter ----
$("#pay").onsubmit = async (e) => { e.preventDefault(); const f = e.target;
  const p = await J("recordPayment", f.c.value, Number(f.a.value), f.m.value); engine(p.engine);
  $("#payres").className = "note" + (p.risk >= 50 ? " warn" : ""); $("#payres").textContent = `Risk ${p.risk}/100 (${p.level}) — ${p.reason} · scored by ${p.engine}`; f.reset(); refresh(); pollAlerts(); };
$("#due").onsubmit = async (e) => { e.preventDefault(); const f = e.target;
  const d = await J("addDue", f.c.value, Number(f.a.value), f.n.value);
  $("#dueres").className = "note" + (d.warning ? " warn" : ""); $("#dueres").textContent = d.warning ? "⚠️ " + d.warning : `${d.customer} ke khate mein ${inr(d.amount)} likha.`; f.reset(); refresh(); };

// ---- khata actions: profile + UPI collect QR ----
const modal = (html) => { $("#mbody").innerHTML = html; $("#modal").hidden = false; };
$("#mx").onclick = () => ($("#modal").hidden = true);
$("#dues").onclick = async (e) => {
  const p = e.target.dataset.p, r = e.target.dataset.r;
  if (p) { const c = await J("customerProfile", p);
    modal(`<h2>${esc(c.customer)}</h2><div class="gauge">${c.score}</div><span class="pill ${c.grade}">Grade ${c.grade}</span>
      <p>Recommended khata limit <b>${inr(c.recommendedLimit)}</b><br>Repaid ${Math.round(c.repaidRatio * 100)}% · ${c.visits} visits · avg ticket ${inr(c.avgTicket)}<br>Open due ${inr(c.openDue)} · oldest ${c.oldestOpenDays} days</p><small>Python CreditEngine via Graftcode · ${c.engine}</small>`); }
  if (r) { const [msg, link] = await Promise.all([g("reminderMessage", r), J("collectLink", r)]);
    modal(`<h2>Collect from ${esc(r)}</h2><canvas id="cq"></canvas><p><b>${inr(link.amount)}</b> → ${VPA}</p><textarea readonly>${esc(msg)}</textarea>
      <p><a class="btn blue" target="_blank" href="https://wa.me/?text=${encodeURIComponent(msg)}">Send on WhatsApp</a></p>`);
    QRCode.toCanvas($("#cq"), link.upi, { width: 180, margin: 1 }); }
};
$("#seed").onclick = async () => { await g("seedDemo"); lastAlert = 0; $("#alerts").innerHTML = '<li class="empty">No alerts yet. Hit “Soundbox rush”.</li>'; refresh(); };
$("#rush").onclick = async () => { $("#rush").disabled = true; const r = await J("simulateRush", 10); log(`Soundbox: ${r.count} payments, ${r.flagged} flagged`); $("#rush").disabled = false; refresh(); pollAlerts(); };
refresh().catch((e) => {
  log("ERROR " + e.message);
  $(".ribbon").innerHTML = `<div class="offline">⚠️ Can't reach the Graftcode Gateway at <b>${esc(GATEWAY)}</b>. Start it with <code>./start.sh ledger</code>
    and, if your browser asks, <b>allow local network access</b> for this site. Or point to another Gateway: <code>?gw=wss://your-host/ws</code></div>`;
});

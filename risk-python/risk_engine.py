"""Risk & insights engine (Python). Exposed by Graftcode Gateway; called by the
Node ledger service through a Graft -- no REST, no DTOs."""


class RiskEngine:
    @staticmethod
    def score_payment(amount: float, avg_amount: float, hour: int, payments_last_hour: int) -> int:
        """Fraud/anomaly score 0-100 for an incoming payment."""
        score = 0
        if avg_amount > 0 and amount > avg_amount * 3:
            score += 40
        if amount >= 10000:
            score += 20
        if hour < 6 or hour >= 23:
            score += 20
        if payments_last_hour >= 5:
            score += 25
        return min(score, 100)

    @staticmethod
    def explain_payment(amount: float, avg_amount: float, hour: int, payments_last_hour: int) -> str:
        """Human-readable reasons behind a payment's risk score."""
        r = []
        if avg_amount > 0 and amount > avg_amount * 3:
            r.append(f"{amount / avg_amount:.1f}x the customer's usual amount")
        if amount >= 10000:
            r.append("high-value payment")
        if hour < 6 or hour >= 23:
            r.append("unusual hour")
        if payments_last_hour >= 5:
            r.append("burst of payments in the last hour")
        return ", ".join(r) if r else "looks normal"

    @staticmethod
    def default_risk(due_amount: float, days_overdue: int, past_payments: int) -> str:
        """Likelihood a khata (credit) customer will not repay: LOW / MEDIUM / HIGH."""
        pts = 0
        pts += 2 if due_amount > 2000 else (1 if due_amount > 500 else 0)
        pts += 2 if days_overdue > 30 else (1 if days_overdue > 7 else 0)
        pts -= 1 if past_payments >= 5 else 0
        return "HIGH" if pts >= 3 else ("MEDIUM" if pts >= 1 else "LOW")


# ----------------------------------------------------------------------------
# v1.1 - statistical fraud model, credit scoring, cash-flow forecast, Hinglish NLP
# Complex results are returned as JSON strings so every caller (JS, AI/MCP) gets
# the same portable contract.
# ----------------------------------------------------------------------------
import json
import math
import re
from datetime import datetime


class FraudModel:
    @staticmethod
    def analyze_payment(amount: float, history_json: str, hour: int, payments_last_10min: int, shop_avg: float) -> str:
        """Multi-signal fraud score. history_json = JSON list of this customer's past amounts.
        Returns JSON {score, level, zscore, signals[]}."""
        hist = json.loads(history_json or "[]")
        mean = sum(hist) / len(hist) if hist else 0.0
        sd = math.sqrt(sum((x - mean) ** 2 for x in hist) / len(hist)) if hist else 0.0
        signals, score = [], 0.0
        z = (amount - mean) / sd if sd > 0 else (amount / mean - 1 if mean else 0)
        if len(hist) >= 3 and z > 3:
            score += min(35, 10 + z * 4); signals.append(f"z-score {z:.1f} vs customer's history")
        elif len(hist) < 3 and shop_avg and amount > shop_avg * 8:
            score += 30; signals.append(f"new payer, {amount / shop_avg:.0f}x shop average ticket")
        if 9000 <= amount < 10000 or 49000 <= amount < 50000:
            score += 20; signals.append("just under a reporting threshold (structuring)")
        if amount >= 10000:
            score += 15; signals.append("high-value")
        if hour < 6 or hour >= 23:
            score += 15; signals.append("odd hour")
        if payments_last_10min >= 4:
            score += 10 + 5 * (payments_last_10min - 4); signals.append(f"velocity: {payments_last_10min} payments in 10 min")
        if amount > 0 and amount == int(amount) and amount % 1000 == 0 and amount >= 5000:
            score += 5; signals.append("large round amount")
        s = int(min(100, score))
        return json.dumps({"score": s, "level": "HIGH" if s >= 60 else "MEDIUM" if s >= 30 else "LOW",
                           "zscore": round(z, 2), "signals": signals or ["looks normal"]})


class CreditEngine:
    @staticmethod
    def credit_profile(payments_json: str, dues_json: str) -> str:
        """Khata credit score (300-900) + recommended credit limit for one customer.
        payments_json: [{amount, at}], dues_json: [{amount, open, on}]. Returns JSON."""
        ps, ds = json.loads(payments_json or "[]"), json.loads(dues_json or "[]")
        now = datetime.utcnow()
        def age(iso): return max(0, (now - datetime.fromisoformat(iso.replace("Z", ""))).days)
        spend = sum(p["amount"] for p in ps)
        avg = spend / len(ps) if ps else 0
        open_amt = sum(d["open"] for d in ds)
        borrowed = sum(d["amount"] for d in ds)
        repaid_ratio = (borrowed - open_amt) / borrowed if borrowed else 1.0
        oldest_open = max([age(d["on"]) for d in ds if d["open"] > 0] or [0])
        tenure = max([age(p["at"]) for p in ps] or [0])
        score = 550 + 150 * repaid_ratio + min(100, len(ps) * 8) + min(60, tenure * 2) - min(200, oldest_open * 4) - (80 if open_amt > 3 * max(avg, 1) else 0)
        score = int(max(300, min(900, score)))
        grade = "A" if score >= 780 else "B" if score >= 680 else "C" if score >= 560 else "D"
        limit = 0 if grade == "D" else round((avg * {"A": 6, "B": 4, "C": 2}[grade]) / 100) * 100
        return json.dumps({"score": score, "grade": grade, "recommendedLimit": limit, "repaidRatio": round(repaid_ratio, 2),
                           "openDue": open_amt, "oldestOpenDays": oldest_open, "visits": len(ps), "avgTicket": round(avg)})


class Forecaster:
    @staticmethod
    def forecast_cashflow(daily_json: str, days: int) -> str:
        """Least-squares trend + weekday seasonality forecast. daily_json: [{date, total}] oldest first.
        Returns JSON [{date, total}] for the next `days` days."""
        rows = json.loads(daily_json or "[]")
        if not rows:
            return "[]"
        ys = [r["total"] for r in rows]; n = len(ys); xs = list(range(n))
        mx, my = sum(xs) / n, sum(ys) / n
        den = sum((x - mx) ** 2 for x in xs) or 1
        b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den; a = my - b * mx
        wk = {}
        for r, x, y in zip(rows, xs, ys):
            d = datetime.fromisoformat(r["date"]).weekday(); wk.setdefault(d, []).append(y / max(1, a + b * x))
        season = {d: sum(v) / len(v) for d, v in wk.items()}
        last = datetime.fromisoformat(rows[-1]["date"]); out = []
        for i in range(1, int(days) + 1):
            dt = datetime.fromordinal(last.toordinal() + i)
            out.append({"date": dt.date().isoformat(), "total": max(0, round((a + b * (n - 1 + i)) * season.get(dt.weekday(), 1)))})
        return json.dumps(out)


class KhataNLP:

    @staticmethod
    def parse_command(text: str) -> str:
        """Understands Hinglish/English shop talk, e.g. 'Ramesh ko 500 ka udhaar diya',
        'Sunita ne 300 UPI se diye', 'aaj kitna collection hua', 'kis kis ka paisa baaki hai',
        'Imran ko reminder bhejo', 'Priya ka credit score', 'fraud dikhao', 'agle hafte ka forecast'.
        Returns JSON {intent, customer, amount, mode, note}."""
        t = text.strip(); low = t.lower()
        amt = None
        m = re.search(r"(?:rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|hazaar|hazar|thousand)?", low)
        if m:
            amt = float(m.group(1).replace(",", "")) * (1000 if m.group(2) else 1)
        mode = "Cash" if re.search(r"\bcash|nakad", low) else "Card" if "card" in low else "UPI"
        stop = {"aaj", "kitna", "kis", "kisne", "mera", "meri", "agle", "hafte", "week", "show", "how", "what", "who", "today", "fraud", "suspicious", "credit", "forecast", "collection", "the", "add", "give", "gave", "got", "received", "record"}
        cust = None
        for w in re.findall(r"[A-Za-z]+", t):
            if w.lower() not in stop and (w[0].isupper() or re.search(rf"\b{w.lower()}\s+(ko|ne|ka|ki|se|from|to|owes)\b", low)) and w.lower() not in ("ko", "ne", "ka", "ki", "se", "upi", "rs", "inr", "cash", "card", "i", "please", "to", "from"):
                cust = w.capitalize(); break
        def has(*ws): return any(re.search(rf"\b{w}", low) for w in ws)
        if has("remind", "reminder", "yaad"):
            intent = "remind"
        elif has("score", "credit", "limit", "bharosa", "profile"):
            intent = "credit_profile"
        elif has("fraud", "suspicious", "shak", "risky payment", "alert"):
            intent = "flagged"
        elif has("forecast", "agle", "next week", "predict", "kal kitna"):
            intent = "forecast"
        elif has("baaki", "baki", "owe", "pending", "dena hai", "udhaar list", "who owes", "kisne"):
            intent = "dues"
        elif amt and has("udhaar", "udhar", "khata", "credit pe", "on credit", "lent", "uthaya", "le gaya", "le gayi"):
            intent = "add_due"
        elif amt and has("diye", "diya", "paid", "received", "mila", "mile", "jama", "payment", "bheja", "got"):
            intent = "payment"
        elif has("collection", "kitna", "summary", "aaj", "today", "total", "hisaab"):
            intent = "summary"
        else:
            intent = "unknown"
        if intent == "add_due" and has("diye", "diya") and not has("udhaar", "udhar", "khata"):
            intent = "payment"
        return json.dumps({"intent": intent, "customer": cust, "amount": amt, "mode": mode, "note": t})

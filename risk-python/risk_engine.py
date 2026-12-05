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

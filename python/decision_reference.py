"""Small independent reference for Decision Engine v2 scoring and hysteresis."""
from math import isfinite


def decision_conviction(score, coverage, agreement):
    if score is None or not all(isfinite(v) for v in (coverage, agreement)):
        return "none"
    value = abs(max(-1.0, min(1.0, score))) * max(0.0, min(1.0, coverage)) * max(0.0, min(1.0, agreement))
    if coverage < 0.6:
        return "low"
    if value >= 0.6:
        return "high"
    if value >= 0.35:
        return "medium"
    return "low"


def confirm_action(candidate, score, previous_action=None, previous_score=None,
                   entry_quality=False, previous_entry_quality=False, forced=False):
    rank = {
        "ADD_CANDIDATE": 0, "HOLD": 1, "HOLD_NO_ADD": 2, "WATCH": 2,
        "TRIM_REVIEW": 3, "REDUCE_RISK": 4, "EXIT_REVIEW": 5, "WAIT": 6, "WAIT_DATA": 7,
    }
    if forced:
        if previous_action is None:
            return candidate, "unchanged"
        delta = rank[candidate] - rank[previous_action]
        if delta < 0:
            return previous_action, "held_by_hysteresis"
        return candidate, "escalated" if delta > 0 else "unchanged"
    if previous_action is None:
        if candidate in ("ADD_CANDIDATE", "TRIM_REVIEW"):
            return "WATCH", "held_by_hysteresis"
        return candidate, "unchanged"
    if candidate == "ADD_CANDIDATE":
        if entry_quality and score is not None and score >= 0.45 and previous_entry_quality and previous_score is not None and previous_score >= 0.45:
            return candidate, "unchanged" if previous_action == candidate else "escalated"
        return previous_action, "held_by_hysteresis"
    delta = rank[candidate] - rank[previous_action]
    if delta > 0:
        if score is not None and score <= -0.45:
            return candidate, "escalated"
        if score is not None and score <= -0.25 and previous_score is not None and previous_score <= -0.25:
            return candidate, "escalated"
        return previous_action, "held_by_hysteresis"
    if delta < 0:
        if score is not None and score >= 0.1 and previous_score is not None and previous_score >= 0.1:
            return candidate, "de-escalated"
        return previous_action, "held_by_hysteresis"
    return candidate, "unchanged"

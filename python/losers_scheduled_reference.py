from __future__ import annotations

import re
from datetime import date


def _valid_date(value: str) -> bool:
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return False
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def count_observed_trading_sessions_since_drop(
    session_dates: list[str], drop_date: str, through_date: str | None
) -> int:
    """Count unique observed exchange sessions after the drop through a completed-session cutoff."""
    if not _valid_date(drop_date) or not _valid_date(through_date):
        return 0
    if through_date <= drop_date:
        return 0
    return len({
        session for session in session_dates
        if _valid_date(session) and drop_date < session <= through_date
    })

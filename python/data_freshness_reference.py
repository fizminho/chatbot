from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def _session_date(value: str | None, timezone_name: str | None) -> date | None:
    if not value:
        return None
    try:
        if len(value) == 10:
            return date.fromisoformat(value)
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        zone = ZoneInfo(timezone_name or "UTC")
        return parsed.astimezone(zone).date()
    except (ValueError, ZoneInfoNotFoundError):
        return None


def weekday_session_distance(left: date, right: date) -> int:
    start, end = sorted((left, right))
    distance = 0
    cursor = start
    while cursor < end:
        cursor += timedelta(days=1)
        if cursor.weekday() < 5:
            distance += 1
    return distance


def evaluate_data_freshness(
    provider_as_of: str | None,
    latest_candle_date: str | None,
    timezone_name: str | None,
    maximum_skew_sessions: int = 2,
) -> dict[str, str | int | None]:
    provider_date = _session_date(provider_as_of, timezone_name)
    latest_date = _session_date(latest_candle_date, timezone_name)
    if provider_date is None or latest_date is None or maximum_skew_sessions < 0:
        return {
            "status": "unavailable",
            "session_skew": None,
            "provider_session_date": provider_date.isoformat() if provider_date else None,
            "latest_session_date": latest_date.isoformat() if latest_date else None,
        }
    skew = weekday_session_distance(provider_date, latest_date)
    return {
        "status": "pass" if skew <= maximum_skew_sessions else "stale",
        "session_skew": skew,
        "provider_session_date": provider_date.isoformat(),
        "latest_session_date": latest_date.isoformat(),
    }

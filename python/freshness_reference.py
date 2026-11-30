"""Independent stdlib reference for exchange-local freshness session counting."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

def assess_freshness(as_of, exchange_timezone, now):
    if not as_of:
        return {"status": "unknown", "age_calendar_days": None, "missed_trading_sessions": None}
    try:
        candle_date = date.fromisoformat(as_of)
        local_now = now.astimezone(ZoneInfo(exchange_timezone or "UTC"))
        if candle_date > local_now.date():
            raise ValueError("future candle")
        age = (local_now.date() - candle_date).days
        final_date = local_now.date() if local_now.hour >= 18 else local_now.date() - timedelta(days=1)
        missed = 0
        day = candle_date + timedelta(days=1)
        while day <= final_date:
            if day.weekday() < 5:
                missed += 1
            day += timedelta(days=1)
        return {
            "status": "stale" if missed >= 2 else "fresh",
            "age_calendar_days": age,
            "missed_trading_sessions": missed,
        }
    except (ValueError, TypeError, KeyError):
        return {"status": "unknown", "age_calendar_days": None, "missed_trading_sessions": None}

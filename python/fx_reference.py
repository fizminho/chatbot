"""Independent standard-library reference for display-only USD/MYR conversion."""

from decimal import Decimal, ROUND_HALF_UP


def combined_myr_display(usd_total, myr_total, usd_myr_rate):
    if usd_total is None or myr_total is None or usd_myr_rate is None:
        return None
    usd = Decimal(str(usd_total))
    myr = Decimal(str(myr_total))
    rate = Decimal(str(usd_myr_rate))
    if not all(value.is_finite() for value in (usd, myr, rate)):
        return None
    if usd < 0 or myr < 0 or rate <= 0 or rate > 100:
        return None
    cents = Decimal("0.01")
    usd_converted = (usd * rate).quantize(cents, rounding=ROUND_HALF_UP)
    combined = (usd_converted + myr).quantize(cents, rounding=ROUND_HALF_UP)
    return {
        "usd_total": float(usd),
        "myr_total": float(myr),
        "usd_converted_myr": float(usd_converted),
        "combined_myr": float(combined),
        "usd_myr_rate": float(rate),
    }


def is_fx_rate_fresh(as_of, today, max_age_calendar_days=3):
    from datetime import date

    try:
        quote_day = date.fromisoformat(as_of)
        current_day = date.fromisoformat(today)
    except (TypeError, ValueError):
        return False
    age = (current_day - quote_day).days
    return 0 <= age <= max_age_calendar_days

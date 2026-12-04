"""Independent standard-library reference for offline backtest statistics."""
def bootstrap_mean_lower_bound(values, confidence=0.9, iterations=2000, seed=20261205):
    if not values:
        return None
    if any(not isinstance(value, (int, float)) for value in values):
        raise ValueError("bootstrap values must be numeric")
    if not 0 < confidence < 1 or iterations < 100:
        raise ValueError("invalid bootstrap settings")
    state = seed & 0xFFFFFFFF
    means = []
    for _ in range(iterations):
        total = 0.0
        for _ in values:
            state = (1664525 * state + 1013904223) & 0xFFFFFFFF
            total += values[state % len(values)]
        means.append(total / len(values))
    means.sort()
    index = max(0, min(len(means) - 1, int(((1 - confidence) / 2) * (len(means) - 1))))
    return means[index]


def summarize_trades(net_r_values):
    values = list(net_r_values)
    if any(not isinstance(value, (int, float)) for value in values):
        raise ValueError("trade returns must be numeric")
    wins = [value for value in values if value > 0]
    losses = [value for value in values if value < 0]
    gross_wins, gross_losses = sum(wins), -sum(losses)
    return {
        "count": len(values), "wins": len(wins), "losses": len(losses),
        "win_rate_pct": len(wins) / len(values) * 100 if values else None,
        "expectancy_r": sum(values) / len(values) if values else None,
        "average_win_r": gross_wins / len(wins) if wins else None,
        "average_loss_r": -gross_losses / len(losses) if losses else None,
        "profit_factor": gross_wins / gross_losses if gross_losses else (None if gross_wins > 0 else 0),
        "bootstrap_lower_90_r": bootstrap_mean_lower_bound(values),
    }


def maximum_drawdown_pct(equity):
    if not equity or any(value <= 0 for value in equity):
        return None
    peak, worst = equity[0], 0.0
    for value in equity:
        peak = max(peak, value)
        worst = min(worst, (value / peak - 1) * 100)
    return worst


def decision_flips_per_20_bars(actions):
    if len(actions) < 2:
        return None
    flips = sum(actions[index] != actions[index - 1] for index in range(1, len(actions)))
    return flips / (len(actions) - 1) * 20

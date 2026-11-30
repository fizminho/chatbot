"""Python reference for Sembang's read-only position management rules."""


def advise_position(data):
    def result(status, title, action, reasons=None, flags=None, stop_distance_atr=None):
        return {
            "status": status, "title": title, "action": action,
            "reasons": reasons or [], "flags": flags or [],
            "stop_distance_atr": stop_distance_atr,
        }

    if data["asset_type"] == "mmf":
        return result("cash_equivalent", "Cash equivalent",
                      "No trading bracket or equity-style profit-taking plan is generated for this money-market fund.")

    quantity, average_cost, last = data.get("quantity"), data.get("average_cost"), data.get("last")
    atr, stop = data.get("atr14"), data.get("stop_loss")
    tp1, tp2 = data.get("take_profit1"), data.get("take_profit2")
    required = (quantity, average_cost, last, atr, stop, tp1, tp2)
    if any(value is None for value in required) or any(
        not isinstance(value, (int, float)) or value <= 0 for value in required
    ):
        return result("insufficient_data", "Insufficient data",
                      "No position-management view is available until a valid close, quantity, cost basis, ATR and complete bracket are available.")

    flags = []
    if data.get("bracket_status") == "weak_reward_risk":
        flags.append("TP1 offers less than 1R from the latest close because nearby resistance limits the reward.")
    if data.get("signal") == "Negative":
        flags.append("The technical rule-count signal is Negative; review the position thesis and risk rather than relying on targets alone.")
    rsi = data.get("rsi14")
    if rsi is not None and rsi >= 70:
        flags.append("RSI(14) is at or above 70, indicating an overbought reading, not a sell signal by itself.")

    distance = (last - stop) / atr
    if last <= stop:
        return result("stop_breached", "Reference stop reached or breached",
                      "The latest daily close is at or below the calculated stop. Review your pre-defined risk plan promptly; this is not an automatic sell instruction.",
                      ["The stop level is a reference and cannot guarantee an execution price, especially after a gap."], flags, distance)
    if last >= tp2:
        return result("tp2_reached", "TP2 reached",
                      "The latest daily close has reached or exceeded TP2. Review whether to realise more gains or continue holding a smaller remainder, and reassess the stop against the updated chart.",
                      ["Targets are reference levels, not guaranteed fills."], flags, distance)
    if last >= tp1:
        return result("tp1_reached", "TP1 reached",
                      "Consider taking partial profit here. Decide how many shares remain for TP2 and define the stop for that remainder before continuing.",
                      ["No default trim percentage is imposed; position size, fees and your risk budget matter."], flags, distance)
    if distance <= 0.5:
        return result("stop_watch", "Close to reference stop",
                      "The latest close is within half an ATR of the stop. Review whether the original position thesis still holds and avoid widening the stop merely to postpone a loss.",
                      ["Daily-close data can lag intraday movement."], flags, distance)
    if data.get("stop_above_cost"):
        return result("protect_gains", "Protect existing gains",
                      "The calculated technical stop is above average cost. Keep the profit-protection level visible, and review it as new daily candles arrive. Avoid widening the stop without a fresh risk assessment.",
                      ["The stop is not guaranteed; gaps, slippage and fees can reduce realised proceeds."], flags, distance)
    if data.get("bracket_status") == "weak_reward_risk":
        return result("review_risk", "Review reward versus risk",
                      "TP1 offers less than 1R from the latest close. Avoid adding solely because the position is already held; reassess whether the remaining upside justifies the downside exposure.",
                      [], flags, distance)
    return result("monitor", "Monitor position",
                  "No target or stop threshold has been reached. Keep the current plan under review and reassess after new daily price data; do not treat the indicator signal as a standalone trade instruction.",
                  [], flags, distance)

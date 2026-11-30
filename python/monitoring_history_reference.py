"""Python reference for daily position monitoring history comparisons."""


def compare_snapshots(previous, current):
    if previous is None:
        return {
            "status_change": None, "close_change_pct": None, "stop_change": None,
            "tp1_change": None, "tp2_change": None,
        }

    def direction(before, after, higher, lower):
        if before is None or after is None:
            return None
        if after == before:
            return "unchanged"
        return higher if after > before else lower

    before_close, after_close = previous.get("close_price"), current.get("close_price")
    close_change = None
    if before_close is not None and before_close > 0 and after_close is not None:
        close_change = (after_close / before_close - 1) * 100

    before_status, after_status = previous.get("status"), current.get("status")
    return {
        "status_change": None if before_status == after_status else f"{before_status} → {after_status}",
        "close_change_pct": close_change,
        "stop_change": direction(previous.get("stop_loss"), current.get("stop_loss"), "tightened", "loosened"),
        "tp1_change": direction(previous.get("take_profit1"), current.get("take_profit1"), "raised", "lowered"),
        "tp2_change": direction(previous.get("take_profit2"), current.get("take_profit2"), "raised", "lowered"),
    }

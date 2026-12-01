"""Reference calculation for the portfolio value history adjustment."""
from __future__ import annotations


def enrich_history(snapshots):
    ordered = sorted(snapshots, key=lambda item: item["snapshot_date"])
    baseline_index = next(
        (
            index
            for index, item in enumerate(ordered)
            if item["total_value"] is not None
            and item["completeness"] != "incomplete"
        ),
        None,
    )
    if baseline_index is None:
        return [
            {**item, "cumulative_external_flow": None, "change_excluding_external_flows": None}
            for item in ordered
        ]
    baseline = ordered[baseline_index]["total_value"]
    cumulative = 0.0
    result = []
    for index, item in enumerate(ordered):
        if index > baseline_index:
            cumulative += item["net_external_flow"]
        comparable = (
            index >= baseline_index
            and item["total_value"] is not None
            and item["completeness"] != "incomplete"
        )
        result.append({
            **item,
            "cumulative_external_flow": cumulative if index >= baseline_index else None,
            "change_excluding_external_flows": (
                item["total_value"] - baseline - cumulative if comparable else None
            ),
        })
    return result

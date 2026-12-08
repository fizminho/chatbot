"""Python reference for the research-artifact previous-snapshot diff."""
from __future__ import annotations

from typing import Any


def build_research_change(
    previous: dict[str, Any] | None,
    action: str,
    gates: list[str],
    driver_keys: list[str],
    transition: str = "unchanged",
    current_drivers: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    if previous is None:
        return {
            "previousAsOfDate": None,
            "previousAction": None,
            "actionChanged": None,
            "transition": None,
            "addedGates": [],
            "removedGates": [],
            "addedDrivers": [],
            "removedDrivers": [],
            "changedDrivers": [],
            "summary": "No prior DecisionV2 journal snapshot is available; no change is inferred.",
        }

    previous_gates = previous.get("gates", [])
    previous_drivers = previous.get("driverKeys", [])
    drivers_available = previous.get("driverEvidenceAvailable", bool(previous.get("drivers")))
    added_gates = [value for value in dict.fromkeys(gates) if value not in previous_gates]
    removed_gates = [value for value in dict.fromkeys(previous_gates) if value not in gates]
    added_drivers = [value for value in dict.fromkeys(driver_keys) if value not in previous_drivers] if drivers_available else []
    removed_drivers = [value for value in dict.fromkeys(previous_drivers) if value not in driver_keys] if drivers_available else []
    previous_values = {value["key"]: value.get("contribution") for value in previous.get("drivers", [])}
    changed_drivers = [
        {"key": value["key"], "previousContribution": previous_values[value["key"]], "currentContribution": value.get("contribution")}
        for value in (current_drivers or [])
        if drivers_available and value["key"] in previous_values and previous_values[value["key"]] != value.get("contribution")
    ]
    previous_action = previous["action"]
    changed = previous_action != action
    action_text = (f"Action changed from {previous_action} to {action} ({transition})." if changed else
                   f"Action remains {action} because the hysteresis rule held the previous action ({transition})." if transition == "held_by_hysteresis" else
                   f"Action remains {action} ({transition}); no new action transition was confirmed.")
    gate_text = (
        " Gate changes: added " + (", ".join(added_gates) or "none")
        + "; cleared " + (", ".join(removed_gates) or "none") + "."
        if added_gates or removed_gates else " No tracked gate changed."
    )
    driver_text = (
        " Evidence drivers changed: added " + (", ".join(added_drivers) or "none")
        + "; removed " + (", ".join(removed_drivers) or "none")
        + "; strength changed for " + (", ".join(value["key"] for value in changed_drivers) or "none") + "."
        if added_drivers or removed_drivers or changed_drivers else
        " Top driver keys and their recorded strengths are unchanged." if drivers_available else
        " Previous journal snapshot does not contain driver-level evidence; no driver change is inferred."
    )
    return {
        "previousAsOfDate": previous["asOfDate"],
        "previousAction": previous_action,
        "actionChanged": changed,
        "transition": transition,
        "addedGates": added_gates,
        "removedGates": removed_gates,
        "addedDrivers": added_drivers,
        "removedDrivers": removed_drivers,
        "changedDrivers": changed_drivers,
        "summary": action_text + gate_text + driver_text,
    }

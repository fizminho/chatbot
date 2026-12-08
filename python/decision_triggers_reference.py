"""Reference state reconciliation for deterministic decision monitoring triggers."""
from __future__ import annotations

import re
import unicodedata
from typing import Any


def decision_trigger_key(condition: str) -> str:
    normalised = unicodedata.normalize("NFKD", condition.strip().lower())
    ascii_text = "".join(char for char in normalised if not unicodedata.combining(char))
    return re.sub(r"^_+|_+$", "", re.sub(r"[^a-z0-9]+", "_", ascii_text))[:120]


def reconcile_decision_triggers(
    existing: list[dict[str, Any]],
    candidates: list[dict[str, Any]],
    can_evaluate: bool,
    position_closed: bool = False,
) -> dict[str, list[dict[str, Any]]]:
    candidates_by_key = {candidate["triggerKey"]: candidate for candidate in candidates}
    existing_by_key = {row["trigger_key"]: row for row in existing}
    updates: list[dict[str, Any]] = []
    inserts: list[dict[str, Any]] = []

    for row in existing:
        if position_closed:
            updates.append({"id": row["id"], "status": "resolved"})
            continue
        if not can_evaluate:
            updates.append({"id": row["id"], "status": "unable_to_evaluate"})
            continue
        candidate = candidates_by_key.get(row["trigger_key"])
        if candidate is None:
            updates.append({"id": row["id"], "status": "resolved"})
        else:
            updates.append({"id": row["id"], "status": "still_active", "candidate": candidate})
            candidates_by_key.pop(row["trigger_key"], None)

    if can_evaluate and not position_closed:
        for key, candidate in candidates_by_key.items():
            if key not in existing_by_key:
                inserts.append(candidate)

    return {"updates": updates, "inserts": inserts}

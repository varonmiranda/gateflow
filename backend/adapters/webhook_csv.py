import hashlib
import hmac
import json
import os
from datetime import datetime, timezone
from typing import Any, Dict

from sqlalchemy.orm import Session

from adapters.mock_erp import MockERPAdapter
from models import WebhookLog

WEBHOOK_SECRET = os.environ.get("GATEFLOW_WEBHOOK_SECRET", "gateflow-outbound-hmac-secret-2026")


def emit_signed_webhook(
    db: Session,
    event_type: str,
    profile_id: str,
    target_url: str,
    payload: Dict[str, Any],
) -> WebhookLog:
    """Sign and persist an outbound JSON webhook payload for external ERP / iPaaS consumers."""
    body_str = json.dumps(payload, separators=(",", ":"), sort_keys=True)
    signature = hmac.new(
        WEBHOOK_SECRET.encode("utf-8"), body_str.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    entry = WebhookLog(
        event_type=event_type,
        profile_id=profile_id,
        target_url=target_url or "unconfigured",
        signature=f"sha256={signature}",
        payload_json=json.dumps(payload, indent=2),
        delivery_status="LOGGED",
        http_status=202,
        created_at=datetime.now(timezone.utc),
    )
    db.add(entry)
    db.flush()
    return entry


class WebhookCSVAdapter(MockERPAdapter):
    """Generic CSV-ingest + signed outbound JSON webhook adapter."""

    def __init__(
        self,
        db: Session,
        profile_id: str = "GENERIC_WEBHOOK_CSV",
        webhook_url: str = "",
    ):
        super().__init__(db, profile_id=profile_id)
        self.webhook_url = webhook_url

    def update_commitment_qty(
        self, doc_number: str, item_no: str, add_qty: float
    ) -> Dict[str, Any]:
        result = super().update_commitment_qty(doc_number, item_no, add_qty)
        emit_signed_webhook(
            db=self.db,
            event_type="COMMITMENT_QTY_UPDATED",
            profile_id=self.profile_id,
            target_url=self.webhook_url,
            payload={
                "event": "COMMITMENT_QTY_UPDATED",
                "profile_id": self.profile_id,
                "doc_number": doc_number,
                "item_no": item_no,
                "previous_open_qty": result["previous_open_qty"],
                "added_qty": add_qty,
                "new_open_qty": result["new_open_qty"],
                "timestamp": result["timestamp"],
            },
        )
        return result

    def move_to_quarantine(
        self, shipment_id: str, hold_location: str
    ) -> Dict[str, Any]:
        result = super().move_to_quarantine(shipment_id, hold_location)
        emit_signed_webhook(
            db=self.db,
            event_type="SHIPMENT_QUARANTINED",
            profile_id=self.profile_id,
            target_url=self.webhook_url,
            payload={
                "event": "SHIPMENT_QUARANTINED",
                "profile_id": self.profile_id,
                "shipment_id": shipment_id,
                "hold_location": hold_location,
                "timestamp": result["timestamp"],
            },
        )
        return result

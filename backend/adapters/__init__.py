from typing import Any, Dict
from sqlalchemy.orm import Session

from adapters.base import ERPAdapter
from adapters.dynamics_365 import Dynamics365Adapter
from adapters.mock_erp import MockERPAdapter
from adapters.oracle_fusion import OracleFusionAdapter
from adapters.sap_odata import SAPODataAdapter
from adapters.webhook_csv import WebhookCSVAdapter, emit_signed_webhook


def build_erp_adapter(db: Session, active_profile: Dict[str, Any]) -> ERPAdapter:
    adapter_type = active_profile.get("adapter_type", "MOCK_ERP")
    profile_id = active_profile.get("profile_id", "SAP_ECC_S4")
    if adapter_type == "WEBHOOK_CSV":
        return WebhookCSVAdapter(
            db=db,
            profile_id=profile_id,
            webhook_url=active_profile.get("webhook_url", ""),
        )
    return MockERPAdapter(db=db, profile_id=profile_id)


__all__ = [
    "ERPAdapter",
    "MockERPAdapter",
    "WebhookCSVAdapter",
    "SAPODataAdapter",
    "OracleFusionAdapter",
    "Dynamics365Adapter",
    "build_erp_adapter",
    "emit_signed_webhook",
]

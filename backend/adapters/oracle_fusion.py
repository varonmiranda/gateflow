from typing import Any, Dict, Optional
from adapters.base import ERPAdapter


class OracleFusionAdapter(ERPAdapter):
    """Stubbed enterprise driver for Oracle Fusion Cloud ERP REST APIs."""

    def __init__(self, base_url: str = "", bearer_token: Optional[str] = None):
        self.base_url = base_url.rstrip("/")
        self.bearer_token = bearer_token

    def get_purchase_commitment(self, doc_number: str, item_no: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError(
            f"Configure Oracle REST GET /fscmRestApi/resources/latest/purchaseAgreements/{doc_number}/child/lines/{item_no}."
        )

    def get_approver_directory(self, group_code: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError(
            f"Configure Oracle REST GET /fscmRestApi/resources/latest/procurementAgents for '{group_code}'."
        )

    def get_inventory_risk(self, part_number: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError(
            f"Configure Oracle REST GET /fscmRestApi/resources/latest/inventoryOnhandBalances for '{part_number}'."
        )

    def update_commitment_qty(self, doc_number: str, item_no: str, add_qty: float) -> Dict[str, Any]:
        raise NotImplementedError(
            f"Configure Oracle REST PATCH purchaseAgreements/{doc_number}/child/lines/{item_no} (+{add_qty})."
        )

    def move_to_quarantine(self, shipment_id: str, hold_location: str) -> Dict[str, Any]:
        raise NotImplementedError(
            f"Configure Oracle subinventory transfer of '{shipment_id}' to '{hold_location}'."
        )

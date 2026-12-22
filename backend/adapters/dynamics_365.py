from typing import Any, Dict, Optional
from adapters.base import ERPAdapter


class Dynamics365Adapter(ERPAdapter):
    """Stubbed enterprise driver for Microsoft Dynamics 365 F&O OData v4 APIs."""

    def __init__(self, environment_url: str = "", tenant_id: Optional[str] = None):
        self.environment_url = environment_url.rstrip("/")
        self.tenant_id = tenant_id

    def get_purchase_commitment(self, doc_number: str, item_no: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError(
            f"Configure D365 OData GET /data/PurchaseAgreementLines for {doc_number}/{item_no}."
        )

    def get_approver_directory(self, group_code: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError(
            f"Configure D365 OData GET /data/BuyerGroups('{group_code}')."
        )

    def get_inventory_risk(self, part_number: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError(
            f"Configure D365 OData GET /data/InventoryOnHandByWarehouses for '{part_number}'."
        )

    def update_commitment_qty(self, doc_number: str, item_no: str, add_qty: float) -> Dict[str, Any]:
        raise NotImplementedError(
            f"Configure D365 OData PATCH /data/PurchaseAgreementLines for {doc_number}/{item_no} (+{add_qty})."
        )

    def move_to_quarantine(self, shipment_id: str, hold_location: str) -> Dict[str, Any]:
        raise NotImplementedError(
            f"Configure D365 Warehouse Quarantine Order for '{shipment_id}' -> '{hold_location}'."
        )

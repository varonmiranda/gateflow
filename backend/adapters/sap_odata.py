from typing import Any, Dict, Optional
from adapters.base import ERPAdapter


class SAPODataAdapter(ERPAdapter):
    """Stubbed enterprise driver for SAP S/4HANA OData v4 / ECC RFC (PyRFC)."""

    def __init__(self, base_url: str = "", client: str = "100", api_key: Optional[str] = None):
        self.base_url = base_url.rstrip("/")
        self.client = client
        self.api_key = api_key

    def get_purchase_commitment(self, doc_number: str, item_no: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError(
            f"Configure SAP OData GET API_SCHEDULING_AGREEMENT_SRV/A_SchedgAgrmtSchdLine({doc_number}, {item_no})."
        )

    def get_approver_directory(self, group_code: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError(
            f"Configure SAP OData GET API_PURCHASING_GROUP_SRV/A_PurchasingGroup('{group_code}') or T024 RFC."
        )

    def get_inventory_risk(self, part_number: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError(
            f"Configure SAP OData GET API_MATERIAL_STOCK_SRV or MD04 RFC for '{part_number}'."
        )

    def update_commitment_qty(self, doc_number: str, item_no: str, add_qty: float) -> Dict[str, Any]:
        raise NotImplementedError(
            f"Configure SAP PATCH API_SCHEDULING_AGREEMENT_SRV or BAPI_SAG_CHANGE for {doc_number}/{item_no} (+{add_qty})."
        )

    def move_to_quarantine(self, shipment_id: str, hold_location: str) -> Dict[str, Any]:
        raise NotImplementedError(
            f"Configure SAP MIGO Movement 322/344 transfer of '{shipment_id}' to '{hold_location}'."
        )

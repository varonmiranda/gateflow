from abc import ABC, abstractmethod
from typing import Any, Dict, Optional


class ERPAdapter(ABC):
    """Canonical ERP-agnostic adapter interface for GateFlow.

    Any ERP (SAP ECC/S4, Oracle Fusion, Dynamics 365, or custom webhook/CSV)
    implements these 5 methods so workflow, analytics, and UI stay decoupled.
    """

    @abstractmethod
    def get_purchase_commitment(
        self, doc_number: str, item_no: str
    ) -> Optional[Dict[str, Any]]:
        """Retrieve open purchase commitment line (SA / BPA / PA / PO)."""

    @abstractmethod
    def get_approver_directory(self, group_code: str) -> Optional[Dict[str, Any]]:
        """Retrieve approver/buyer metadata for a purchasing/buyer group code."""

    @abstractmethod
    def get_inventory_risk(self, part_number: str) -> Optional[Dict[str, Any]]:
        """Retrieve stock-on-hand, daily burn rate, and DOS risk for a part."""

    @abstractmethod
    def update_commitment_qty(
        self, doc_number: str, item_no: str, add_qty: float
    ) -> Dict[str, Any]:
        """Increment open quantity on a purchase commitment line in the ERP."""

    @abstractmethod
    def move_to_quarantine(
        self, shipment_id: str, hold_location: str
    ) -> Dict[str, Any]:
        """Flag/transfer a disputed shipment into the ERP quarantine hold location."""

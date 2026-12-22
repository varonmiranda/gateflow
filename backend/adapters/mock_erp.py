from datetime import datetime, timezone
from typing import Any, Dict, Optional
from sqlalchemy.orm import Session

from adapters.base import ERPAdapter
from models import ASN, Buyer, SchedulingAgreement


class MockERPAdapter(ERPAdapter):
    """SQLite-backed canonical ERP simulator (active by default)."""

    def __init__(self, db: Session, profile_id: str = "SAP_ECC_S4"):
        self.db = db
        self.profile_id = profile_id

    def get_purchase_commitment(
        self, doc_number: str, item_no: str
    ) -> Optional[Dict[str, Any]]:
        row = (
            self.db.query(SchedulingAgreement)
            .filter(
                SchedulingAgreement.sa_number == doc_number,
                SchedulingAgreement.item_no == item_no,
            )
            .first()
        )
        if not row:
            return None
        return {
            "doc_number": row.sa_number,
            "sa_number": row.sa_number,
            "item_no": row.item_no,
            "part_number": row.part_number,
            "part_desc": row.part_desc,
            "vendor_name": row.vendor_name,
            "group_code": row.purch_group,
            "purch_group": row.purch_group,
            "open_qty": row.open_qty,
            "mrp_demand_qty": row.mrp_demand_qty,
            "unit_price": row.unit_price,
            "plant_stock_qty": row.plant_stock_qty,
            "daily_consumption_qty": row.daily_consumption_qty,
        }

    def get_approver_directory(self, group_code: str) -> Optional[Dict[str, Any]]:
        buyer = (
            self.db.query(Buyer)
            .filter(Buyer.purch_group == group_code)
            .first()
        )
        if not buyer:
            return None
        return {
            "group_code": buyer.purch_group,
            "purch_group": buyer.purch_group,
            "buyer_name": buyer.buyer_name,
            "buyer_email": buyer.buyer_email,
        }

    def get_inventory_risk(self, part_number: str) -> Optional[Dict[str, Any]]:
        row = (
            self.db.query(SchedulingAgreement)
            .filter(SchedulingAgreement.part_number == part_number)
            .first()
        )
        if not row:
            return None
        dos = (
            round(row.plant_stock_qty / row.daily_consumption_qty, 2)
            if row.daily_consumption_qty > 0
            else 99.0
        )
        risk_band = "CRITICAL" if dos < 1.5 else "WARNING" if dos < 3.0 else "HEALTHY"
        return {
            "part_number": row.part_number,
            "plant_stock_qty": row.plant_stock_qty,
            "daily_consumption_qty": row.daily_consumption_qty,
            "dos_days": dos,
            "risk_band": risk_band,
        }

    def update_commitment_qty(
        self, doc_number: str, item_no: str, add_qty: float
    ) -> Dict[str, Any]:
        row = (
            self.db.query(SchedulingAgreement)
            .filter(
                SchedulingAgreement.sa_number == doc_number,
                SchedulingAgreement.item_no == item_no,
            )
            .first()
        )
        if not row:
            raise ValueError(f"Purchase commitment {doc_number}/{item_no} not found.")
        if add_qty <= 0:
            raise ValueError(f"add_qty must be positive, got {add_qty}.")

        previous_open_qty = row.open_qty
        row.open_qty = round(row.open_qty + add_qty, 4)
        self.db.flush()

        return {
            "status": "SUCCESS",
            "adapter": f"MockERPAdapter ({self.profile_id})",
            "erp_document": f"{doc_number}-{item_no}",
            "sap_document": f"EKET-{doc_number}-{item_no}",
            "doc_number": doc_number,
            "sa_number": doc_number,
            "item_no": item_no,
            "previous_open_qty": previous_open_qty,
            "added_qty": add_qty,
            "new_open_qty": row.open_qty,
            "message": f"Updated commitment {doc_number}/{item_no}: +{add_qty:g} EA (new open qty: {row.open_qty:g}).",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    def move_to_quarantine(
        self, shipment_id: str, hold_location: str
    ) -> Dict[str, Any]:
        asn = self.db.query(ASN).filter(ASN.asn_number == shipment_id).first()
        if not asn:
            raise ValueError(f"Shipment {shipment_id} not found.")
        asn.quarantined = True
        self.db.flush()
        return {
            "status": "QUARANTINED",
            "adapter": f"MockERPAdapter ({self.profile_id})",
            "shipment_id": shipment_id,
            "hold_location": hold_location,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

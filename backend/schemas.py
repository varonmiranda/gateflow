from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class CreateASNRequest(BaseModel):
    asn_number: Optional[str] = Field(default=None, max_length=30)
    truck_number: str = Field(..., min_length=1, max_length=30)
    invoice_number: str = Field(..., min_length=1, max_length=30)
    sa_number: str = Field(..., min_length=1, max_length=20)
    item_no: str = Field(default="00010", min_length=1, max_length=10)
    part_number: str = Field(..., min_length=1, max_length=40)
    invoiced_qty: float = Field(..., gt=0)


class ApprovalActionRequest(BaseModel):
    actor_email: Optional[str] = None
    note: Optional[str] = None


class GreenChannelToggleRequest(BaseModel):
    enabled: bool


class ReassignBuyerRequest(BaseModel):
    buyer_email: str
    note: Optional[str] = None


class BuyerOut(BaseModel):
    purch_group: str
    buyer_name: str
    buyer_email: str


class SchedulingAgreementOut(BaseModel):
    id: int
    sa_number: str
    item_no: str
    part_number: str
    part_desc: str
    vendor_name: str
    purch_group: str
    buyer_name: Optional[str] = None
    buyer_email: Optional[str] = None
    open_qty: float
    mrp_demand_qty: float
    unit_price: float


class ASNView(BaseModel):
    asn_number: str
    truck_number: str
    invoice_number: str
    sa_number: str
    item_no: str
    part_number: str
    sa_part_number: Optional[str] = None
    part_desc: Optional[str] = None
    vendor_name: Optional[str] = None
    purch_group: Optional[str] = None
    buyer_name: Optional[str] = None
    buyer_email: Optional[str] = None
    invoiced_qty: float
    open_qty: Optional[float] = None
    mrp_demand_qty: Optional[float] = None
    unit_price: Optional[float] = None
    status: str
    block_reason: Optional[str] = None
    exception_id: Optional[int] = None
    exception_status: Optional[str] = None
    exception_error_type: Optional[str] = None
    created_at: datetime
    validated_at: Optional[datetime] = None


class MockEmailOut(BaseModel):
    id: int
    exception_id: Optional[int] = None
    recipient_email: str
    recipient_role: str
    subject: str
    body_html: str
    metadata: Optional[Dict[str, Any]] = None
    approve_url: Optional[str] = None
    reject_url: Optional[str] = None
    sent_at: datetime
    is_read: bool
    exception_status: Optional[str] = None


class AuditLogOut(BaseModel):
    id: int
    exception_id: Optional[int] = None
    actor: str
    action: str
    sap_payload: Optional[Any] = None
    sap_response: Optional[Any] = None
    timestamp: datetime


class TruckSummary(BaseModel):
    truck_number: str
    total_asns: int
    pending: int
    cleared: int
    awaiting_buyer: int
    blocked: int


class BatchValidationResponse(BaseModel):
    truck_number: str
    evaluated_count: int
    cleared_count: int
    exception_count: int
    results: List[Dict[str, Any]]

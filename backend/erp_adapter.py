"""Compatibility shim re-exporting canonical ERP adapters."""

from adapters import (
    Dynamics365Adapter,
    ERPAdapter,
    MockERPAdapter,
    OracleFusionAdapter,
    SAPODataAdapter,
    WebhookCSVAdapter,
)

MockSAPAdapter = MockERPAdapter

__all__ = [
    "ERPAdapter",
    "MockERPAdapter",
    "MockSAPAdapter",
    "WebhookCSVAdapter",
    "SAPODataAdapter",
    "OracleFusionAdapter",
    "Dynamics365Adapter",
]

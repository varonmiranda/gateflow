import json
import random
import secrets
from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session
from auth import seed_users
from rich_seed import seed_rich_demo_state
from models import (
    ASN,
    AgentIntervention,
    AuditLog,
    Buyer,
    BuyerLeaveSchedule,
    CleanupDebt,
    ExceptionRecord,
    HistoricalRollup,
    MasterDataHygieneDebt,
    MockEmail,
    RoutingOverride,
    SchedulingAgreement,
    Supplier,
)
from security import create_approval_token

DEOS = ["R. Sharma", "A. Patel", "M. Verma"]
SHIFTS = ["SHIFT_A", "SHIFT_B", "SHIFT_C"]

SUPPLIER_PROFILES = [
    # Green Channel Candidates (>= 95% first-pass yield, >= 5 deliveries)
    {
        "vendor_name": "Bosch Chassis",
        "sa_number": "5500001002",
        "part_number": "SNS-ABS-220",
        "total": 12,
        "exceptions": [],
        "green_default": True,
    },
    {
        "vendor_name": "Sundram Fasteners",
        "sa_number": "5500001003",
        "part_number": "BLT-M12-880",
        "total": 10,
        "exceptions": [],
        "green_default": False,
    },
    {
        "vendor_name": "Gabriel India",
        "sa_number": "5500002006",
        "part_number": "SHK-MNT-211",
        "total": 8,
        "exceptions": [],
        "green_default": False,
    },
    # Moderate Risk Suppliers
    {
        "vendor_name": "Motherson Sumi",
        "sa_number": "5500001005",
        "part_number": "HAR-ENG-305",
        "total": 9,
        "exceptions": ["ZERO_SCHEDULE_QTY", "QTY_VARIANCE"],
        "green_default": False,
    },
    {
        "vendor_name": "Endurance Tech",
        "sa_number": "5500002004",
        "part_number": "GSK-EXH-512",
        "total": 8,
        "exceptions": ["QTY_VARIANCE", "PART_MISMATCH"],
        "green_default": False,
    },
    # High-Risk Suppliers
    {
        "vendor_name": "Bharat Forge",
        "sa_number": "5500001004",
        "part_number": "STR-BRK-118",
        "total": 10,
        "exceptions": [
            "ZERO_SCHEDULE_QTY",
            "ZERO_SCHEDULE_QTY",
            "ZERO_SCHEDULE_QTY",
            "ZERO_SCHEDULE_QTY",
            "QTY_VARIANCE",
            "PART_MISMATCH",
        ],
        "green_default": False,
    },
    {
        "vendor_name": "Uno Minda",
        "sa_number": "5500002002",
        "part_number": "REL-12V-044",
        "total": 10,
        "exceptions": [
            "MISSING_ASN",
            "MISSING_ASN",
            "MISSING_ASN",
            "PART_MISMATCH",
            "ZERO_SCHEDULE_QTY",
        ],
        "green_default": False,
    },
    {
        "vendor_name": "Varroc",
        "sa_number": "5500002005",
        "part_number": "ECU-MOD-770",
        "total": 8,
        "exceptions": [
            "ZERO_SCHEDULE_QTY",
            "ZERO_SCHEDULE_QTY",
            "MISSING_ASN",
            "QTY_VARIANCE",
            "PART_MISMATCH",
        ],
        "green_default": False,
    },
]

# Clear buyer SLA variance:
#   priya.nair@plant.local  -> ~8 min avg  (well inside 20m SLA)
#   elena.vance@plant.local -> ~22 min avg (slightly over 20m SLA)
#   marcus.chen@plant.local -> ~42 min avg (severe SLA breach)
BUYER_SLA_CONFIG = [
    ("d.nair@plant.local", 6, 11),
    ("k.mehta@plant.local", 17, 27),
    ("buyer@plant.local", 34, 51),
]


def _seed_historical_records(db: Session, now: datetime) -> None:
    """Seed exactly 75 historical ASNs and 20 exceptions over the last 14 days."""
    rng = random.Random(42)

    # Shift pool skewed heavily toward SHIFT_C (night) and SHIFT_B (afternoon) for exceptions
    clean_shift_pool = (
        ["SHIFT_A"] * 6 + ["SHIFT_B"] * 3 + ["SHIFT_C"] * 2
    )
    exc_shift_pool = (
        ["SHIFT_A"] * 2 + ["SHIFT_B"] * 7 + ["SHIFT_C"] * 11
    )

    # Measurable DEO throughput and speed differences
    deo_speed_ranges = {
        "R. Sharma": (36.0, 50.0),   # fastest operator
        "A. Patel": (62.0, 78.0),    # mid-speed operator
        "M. Verma": (94.0, 118.0),   # slower operator, more escalations
    }
    clean_deo_pool = ["R. Sharma"] * 5 + ["A. Patel"] * 4 + ["M. Verma"] * 3
    exc_deo_pool = ["R. Sharma"] * 2 + ["A. Patel"] * 3 + ["M. Verma"] * 5

    # Exact shift-local hours so timestamps match SHIFT_A (06-14), SHIFT_B (14-22), SHIFT_C (22-06)
    shift_hours = {
        "SHIFT_A": [7, 8, 9, 10, 11, 12, 13],
        "SHIFT_B": [14, 15, 16, 17, 18, 19, 20, 21],
        "SHIFT_C": [22, 23, 0, 1, 2, 3, 4, 5],
    }

    asn_seq = 1
    exc_idx = 0
    for profile in SUPPLIER_PROFILES:
        vendor = profile["vendor_name"]
        sa_no = profile["sa_number"]
        part_no = profile["part_number"]
        exceptions_list = list(profile["exceptions"])
        clean_count = profile["total"] - len(exceptions_list)

        outcomes = ["CLEAN"] * clean_count + exceptions_list
        rng.shuffle(outcomes)

        for outcome in outcomes:
            # Spread across last 14 days (ensure mix inside both 7D and 14D windows)
            days_ago = rng.randint(1, 13)
            is_exc = outcome != "CLEAN"
            shift = rng.choice(exc_shift_pool if is_exc else clean_shift_pool)
            deo = rng.choice(exc_deo_pool if is_exc else clean_deo_pool)
            lo_sec, hi_sec = deo_speed_ranges[deo]
            proc_sec = round(rng.uniform(lo_sec, hi_sec) + (18.0 if is_exc else 0.0), 1)

            hour = rng.choice(shift_hours[shift])
            minute = rng.randint(0, 59)
            base_day = (now - timedelta(days=days_ago)).replace(
                hour=hour, minute=minute, second=rng.randint(0, 59), microsecond=0
            )
            if base_day > now - timedelta(hours=2):
                base_day = now - timedelta(hours=rng.randint(3, 18))

            asn_no = f"ASN-H{asn_seq:05d}"
            inv_no = f"INV-H{asn_seq:05d}"
            truck_no = f"TRK-H{100 + (asn_seq % 25)}"
            qty = float(rng.choice([80, 120, 150, 200, 250, 300, 400, 500]))
            asn_seq += 1

            status = "CLEARED" if not is_exc else rng.choice(["CLEARED", "CLEARED", "CLEARED", "BLOCKED"])
            asn_row = ASN(
                asn_number=asn_no,
                truck_number=truck_no,
                invoice_number=inv_no,
                sa_number=sa_no,
                item_no="00010",
                part_number=part_no,
                invoiced_qty=qty,
                status=status,
                block_reason=None if not is_exc else f"Historical {outcome} on {vendor} shipment.",
                vendor_name=vendor,
                deo_name=deo,
                shift=shift,
                processing_seconds=proc_sec,
                is_historical=True,
                created_at=base_day,
                validated_at=base_day + timedelta(seconds=proc_sec),
            )
            db.add(asn_row)
            db.flush()

            if is_exc:
                buyer_email, min_lo, min_hi = BUYER_SLA_CONFIG[exc_idx % len(BUYER_SLA_CONFIG)]
                exc_idx += 1
                clearance_mins = rng.uniform(min_lo, min_hi)
                resolved_at = base_day + timedelta(minutes=clearance_mins)
                if resolved_at > now:
                    resolved_at = now - timedelta(minutes=5)

                exc_status = "EXECUTED" if status == "CLEARED" else "REJECTED"
                db.add(
                    ExceptionRecord(
                        asn_number=asn_no,
                        error_type=outcome,
                        error_detail=f"{outcome} detected during {shift} gate check for {vendor}.",
                        assigned_buyer_email=buyer_email,
                        proposed_action_json='{"action_type":"HISTORICAL_RECORD","add_qty":0}',
                        approval_token=f"hist-{secrets.token_hex(16)}",
                        status=exc_status,
                        vendor_name=vendor,
                        deo_name=deo,
                        shift=shift,
                        created_at=base_day,
                        resolved_at=resolved_at,
                    )
                )


def seed_historical_rollups_if_empty(db: Session, now: datetime | None = None) -> None:
    """Seed 5 years (260 weeks x 3 shifts = 780 rollup rows) with Q4 surges and FPY improvement."""
    if db.query(HistoricalRollup).count() > 0:
        return
    ref = now or datetime.now(timezone.utc)
    rng = random.Random(2026)
    rows: list[HistoricalRollup] = []

    # 260 weekly buckets (~5 years / 60 months / 20 quarters)
    for w in range(260, 0, -1):
        dt = (ref - timedelta(days=w * 7)).replace(hour=12, minute=0, second=0, microsecond=0)
        progress = (260 - w) / 260.0  # 0.0 (5y ago) -> 1.0 (now)
        # Seasonal surge: Q4 (Oct-Dec) +28% volume, Q2 slightly softer
        month = dt.month
        seasonal = 1.28 if month in (10, 11, 12) else 0.92 if month in (4, 5) else 1.0
        # Gradual operational improvement over 5 years
        base_fpy = 0.63 + 0.16 * progress  # 63% -> 79%

        for shift in ("SHIFT_A", "SHIFT_B", "SHIFT_C"):
            shift_mult = 1.1 if shift == "SHIFT_A" else 1.0 if shift == "SHIFT_B" else 0.85
            shift_fpy_penalty = 0.0 if shift == "SHIFT_A" else 0.05 if shift == "SHIFT_B" else 0.14
            total = max(6, int(round(rng.uniform(16, 23) * seasonal * shift_mult)))
            fpy = max(0.35, min(0.96, base_fpy - shift_fpy_penalty + rng.uniform(-0.06, 0.06)))
            clean = int(round(total * fpy))
            exc = max(0, total - clean)
            otif = max(0, min(clean, int(round(clean * (0.93 if shift != "SHIFT_C" else 0.84)))))
            avg_buyer = round(max(9.0, 31.0 - 11.0 * progress + (7.0 if shift == "SHIFT_C" else 0.0) + rng.uniform(-2.5, 2.5)), 1)
            avg_tat = round(max(16.0, 34.0 - 10.5 * progress + (5.5 if shift == "SHIFT_C" else 0.0) + rng.uniform(-2.2, 2.2)), 1)
            avg_d2s = round(max(7.5, 16.5 - 5.0 * progress + (2.5 if shift == "SHIFT_C" else 0.0) + rng.uniform(-1.1, 1.1)), 1)
            rows.append(
                HistoricalRollup(
                    period_date=dt,
                    shift=shift,
                    total_asns=total,
                    clean_asns=clean,
                    exceptions=exc,
                    avg_tat_mins=avg_tat,
                    avg_buyer_mins=avg_buyer,
                    avg_d2s_mins=avg_d2s,
                    otif_ok=otif,
                )
            )
    db.bulk_save_objects(rows)
    db.commit()


def seed_database(db: Session, force: bool = False) -> None:
    """Seed automotive plant SAP mock data + 75 historical analytics records."""
    if force:
        db.query(MasterDataHygieneDebt).delete()
        db.query(BuyerLeaveSchedule).delete()
        db.query(RoutingOverride).delete()
        db.query(CleanupDebt).delete()
        db.query(AgentIntervention).delete()
        db.query(AuditLog).delete()
        db.query(MockEmail).delete()
        db.query(ExceptionRecord).delete()
        db.query(ASN).delete()
        db.query(SchedulingAgreement).delete()
        db.query(Supplier).delete()
        db.query(Buyer).delete()
        db.query(HistoricalRollup).delete()
        db.commit()
    elif db.query(Buyer).count() > 0:
        seed_users(db)
        seed_historical_rollups_if_empty(db)
        seed_rich_demo_state(db, datetime.now(timezone.utc))
        return

    seed_users(db)
    now = datetime.now(timezone.utc)

    buyers = [
        Buyer(
            purch_group="PG1",
            buyer_name="K. Mehta",
            buyer_email="k.mehta@plant.local",
        ),
        Buyer(
            purch_group="PG2",
            buyer_name="S. Rao",
            buyer_email="buyer@plant.local",
        ),
        Buyer(
            purch_group="PG3",
            buyer_name="D. Nair",
            buyer_email="d.nair@plant.local",
        ),
    ]
    db.add_all(buyers)
    db.flush()

    suppliers = [
        Supplier(
            vendor_name=p["vendor_name"],
            green_channel_enabled=p["green_default"],
            updated_at=now,
        )
        for p in SUPPLIER_PROFILES
    ]
    db.add_all(suppliers)
    db.flush()

    scheduling_agreements = [
        # Truck 1 (TRK-1042) agreements
        SchedulingAgreement(
            sa_number="5500001001",
            item_no="00010",
            part_number="BRK-PAD-401",
            part_desc="Ceramic Front Brake Pad Set",
            vendor_name="Bosch Chassis",
            purch_group="PG3",
            open_qty=1200,
            mrp_demand_qty=1600,
            unit_price=18.50,
        ),
        SchedulingAgreement(
            sa_number="5500001002",
            item_no="00010",
            part_number="SNS-ABS-220",
            part_desc="Wheel Speed ABS Sensor",
            vendor_name="Bosch Chassis",
            purch_group="PG2",
            open_qty=800,
            mrp_demand_qty=1000,
            unit_price=29.00,
        ),
        SchedulingAgreement(
            sa_number="5500001003",
            item_no="00010",
            part_number="BLT-M12-880",
            part_desc="M12x1.5 Flange Wheel Bolt",
            vendor_name="Sundram Fasteners",
            purch_group="PG3",
            open_qty=3500,
            mrp_demand_qty=5000,
            unit_price=1.20,
        ),
        # Zero Open Schedule Qty #1 (Auto-executable: 500 * $12.50 = $6,250 <= $10,000)
        SchedulingAgreement(
            sa_number="5500001004",
            item_no="00010",
            part_number="STR-BRK-118",
            part_desc="Stamped Strut Mount Bracket",
            vendor_name="Bharat Forge",
            purch_group="PG1",
            open_qty=0,
            mrp_demand_qty=600,
            unit_price=12.50,
        ),
        # Zero Open Schedule Qty #2 (Auto-executable: 120 * $68.00 = $8,160 <= $10,000)
        SchedulingAgreement(
            sa_number="5500001005",
            item_no="00010",
            part_number="HAR-ENG-305",
            part_desc="Engine Bay Sub-Harness",
            vendor_name="Motherson Sumi",
            purch_group="PG2",
            open_qty=0,
            mrp_demand_qty=200,
            unit_price=68.00,
        ),
        # Part/ASN Mismatch (SA holds CLT-PLT-900, inbound ASN references CLT-PLT-909)
        SchedulingAgreement(
            sa_number="5500001006",
            item_no="00010",
            part_number="CLT-PLT-900",
            part_desc="Dual-Mass Clutch Plate Rev B",
            vendor_name="Bharat Forge",
            purch_group="PG1",
            open_qty=300,
            mrp_demand_qty=350,
            unit_price=42.00,
        ),
        # Truck 2 (TRK-1045) agreements
        SchedulingAgreement(
            sa_number="5500002001",
            item_no="00010",
            part_number="RAD-HOSE-14",
            part_desc="EPDM Upper Radiator Hose",
            vendor_name="Motherson Sumi",
            purch_group="PG1",
            open_qty=900,
            mrp_demand_qty=1200,
            unit_price=9.75,
        ),
        SchedulingAgreement(
            sa_number="5500002002",
            item_no="00010",
            part_number="REL-12V-044",
            part_desc="40A Micro Automotive Relay",
            vendor_name="Uno Minda",
            purch_group="PG2",
            open_qty=1500,
            mrp_demand_qty=2200,
            unit_price=3.40,
        ),
        SchedulingAgreement(
            sa_number="5500002003",
            item_no="00010",
            part_number="NUT-FLG-M10",
            part_desc="M10 Serrated Lock Nut",
            vendor_name="Sundram Fasteners",
            purch_group="PG3",
            open_qty=5000,
            mrp_demand_qty=7500,
            unit_price=0.45,
        ),
        SchedulingAgreement(
            sa_number="5500002004",
            item_no="00010",
            part_number="GSK-EXH-512",
            part_desc="Multi-Layer Exhaust Gasket",
            vendor_name="Endurance Tech",
            purch_group="PG1",
            open_qty=450,
            mrp_demand_qty=600,
            unit_price=14.20,
        ),
        # Zero Open Schedule Qty #3 (Exceeds $10k guardrail: 80 * $185.00 = $14,800 > $10,000)
        SchedulingAgreement(
            sa_number="5500002005",
            item_no="00010",
            part_number="ECU-MOD-770",
            part_desc="Body Control ECU Module",
            vendor_name="Varroc",
            purch_group="PG2",
            open_qty=0,
            mrp_demand_qty=120,
            unit_price=185.00,
        ),
        # Qty Variance (open_qty 300 < invoiced_qty 450, shortfall 150 * $24.00 = $3,600)
        SchedulingAgreement(
            sa_number="5500002006",
            item_no="00010",
            part_number="SHK-MNT-211",
            part_desc="Rear Shock Absorber Mount",
            vendor_name="Gabriel India",
            purch_group="PG3",
            open_qty=300,
            mrp_demand_qty=500,
            unit_price=24.00,
            plant_stock_qty=520,
            daily_consumption_qty=120,
        ),
        # Truck 3 (TRK-1048) Mid-Tier Escalation ($24,000: 200 * $120)
        SchedulingAgreement(
            sa_number="5500003001",
            item_no="00010",
            part_number="STR-CLM-880",
            part_desc="Steering Column Assembly",
            vendor_name="Varroc",
            purch_group="PG2",
            open_qty=0,
            mrp_demand_qty=260,
            unit_price=120.00,
            plant_stock_qty=220,
            daily_consumption_qty=95,
        ),
        # Truck 3 (TRK-1048) Executive Override ($62,400: 120 * $520) + LINE-STOP CRITICAL (DOS 0.8d)
        SchedulingAgreement(
            sa_number="5500003002",
            item_no="00010",
            part_number="EVB-INV-990",
            part_desc="Traction Inverter Module",
            vendor_name="Bharat Forge",
            purch_group="PG1",
            open_qty=0,
            mrp_demand_qty=180,
            unit_price=520.00,
            plant_stock_qty=80,
            daily_consumption_qty=100,
        ),
        # Ghost Purchasing Group scenario (Truck MH-19 / PG-99 unmapped)
        SchedulingAgreement(
            sa_number="5500009901",
            item_no="00010",
            part_number="BF-4022",
            part_desc="Forged Differential Pinion",
            vendor_name="Bharat Forge",
            purch_group="PG-99",
            open_qty=0,
            mrp_demand_qty=160,
            unit_price=85.00,
            plant_stock_qty=100,
            daily_consumption_qty=80,
        ),
    ]
    db.add_all(scheduling_agreements)
    db.flush()

    # Realistic DOS values on existing agreements (red < 1.5d, amber < 3d, emerald >= 3d)
    dos_seed = {
        "5500001001": (680, 140),   # 4.9d HEALTHY
        "5500001002": (420, 90),    # 4.7d HEALTHY
        "5500001003": (2400, 350),  # 6.9d HEALTHY
        "5500001004": (210, 110),   # 1.9d WARNING
        "5500001005": (110, 95),    # 1.2d CRITICAL
        "5500001006": (340, 80),    # 4.3d HEALTHY
        "5500002001": (510, 120),   # 4.3d HEALTHY
        "5500002002": (260, 130),   # 2.0d WARNING
        "5500002003": (3100, 500),  # 6.2d HEALTHY
        "5500002004": (290, 110),   # 2.6d WARNING
        "5500002005": (95, 75),     # 1.3d CRITICAL
    }
    for sa_row in scheduling_agreements:
        if sa_row.sa_number in dos_seed:
            sa_row.plant_stock_qty, sa_row.daily_consumption_qty = dos_seed[sa_row.sa_number]
    db.flush()

    # 12 live inbound ASNs across 2 trucks (shown in Gate Queue)
    live_asns = [
        # --- TRK-1042 ---
        ("ASN-880101", "TRK-1042", "INV-50112", "5500001001", "BRK-PAD-401", 400, "Bosch Chassis", "R. Sharma", "SHIFT_A", 42),
        ("ASN-880102", "TRK-1042", "INV-50113", "5500001002", "SNS-ABS-220", 250, "Bosch Chassis", "R. Sharma", "SHIFT_A", 40),
        ("ASN-880103", "TRK-1042", "INV-50114", "5500001003", "BLT-M12-880", 1000, "Sundram Fasteners", "A. Patel", "SHIFT_A", 38),
        ("ASN-880104", "TRK-1042", "INV-50115", "5500001004", "STR-BRK-118", 500, "Bharat Forge", "M. Verma", "SHIFT_C", 35),
        ("ASN-880105", "TRK-1042", "INV-50116", "5500001005", "HAR-ENG-305", 120, "Motherson Sumi", "A. Patel", "SHIFT_B", 32),
        ("ASN-880106", "TRK-1042", "INV-50117", "5500001006", "CLT-PLT-909", 80, "Bharat Forge", "M. Verma", "SHIFT_C", 29),
        # --- TRK-1045 ---
        ("ASN-880201", "TRK-1045", "INV-50201", "5500002001", "RAD-HOSE-14", 300, "Motherson Sumi", "R. Sharma", "SHIFT_B", 22),
        ("ASN-880202", "TRK-1045", "INV-50202", "5500002002", "REL-12V-044", 600, "Uno Minda", "A. Patel", "SHIFT_B", 20),
        ("ASN-880203", "TRK-1045", "INV-50203", "5500002003", "NUT-FLG-M10", 2000, "Sundram Fasteners", "R. Sharma", "SHIFT_A", 18),
        ("ASN-880204", "TRK-1045", "INV-50204", "5500002004", "GSK-EXH-512", 150, "Endurance Tech", "A. Patel", "SHIFT_B", 15),
        ("ASN-880205", "TRK-1045", "INV-50205", "5500002005", "ECU-MOD-770", 80, "Varroc", "M. Verma", "SHIFT_C", 11),
        ("ASN-880206", "TRK-1045", "INV-50206", "5500002006", "SHK-MNT-211", 450, "Gabriel India", "A. Patel", "SHIFT_B", 8),
        # --- MH-19 (Stale / Unmapped Ghost Purchasing Group PG-99) ---
        ("ASN-889901", "MH-19", "INV-59901", "5500009901", "BF-4022", 120, "Bharat Forge", "R. Sharma", "SHIFT_A", 5),
    ]
    for asn_no, truck, inv, sa_no, part, qty, vendor, deo, shift, mins_ago in live_asns:
        db.add(
            ASN(
                asn_number=asn_no,
                truck_number=truck,
                invoice_number=inv,
                sa_number=sa_no,
                item_no="00010",
                part_number=part,
                invoiced_qty=qty,
                status="PENDING",
                vendor_name=vendor,
                deo_name=deo,
                shift=shift,
                processing_seconds=None,
                is_historical=False,
                created_at=now - timedelta(minutes=mins_ago),
            )
        )

    # Pre-seeded active escalation truck (TRK-1048) so PROC MGR, SC HEAD, and GATE MGR
    # have live actionable queues immediately on startup.
    mid_created = now - timedelta(minutes=18)
    asn_mid = ASN(
        asn_number="ASN-880301",
        truck_number="TRK-1048",
        invoice_number="INV-50301",
        sa_number="5500003001",
        item_no="00010",
        part_number="STR-CLM-880",
        invoiced_qty=200,
        status="AWAITING_BUYER",
        block_reason="ZERO_SCHEDULE_QTY: Open SA qty is 0 ($24,000 exceeds $10k buyer limit — mid-tier escalation).",
        vendor_name="Varroc",
        deo_name="A. Patel",
        shift="SHIFT_B",
        processing_seconds=74.0,
        is_historical=False,
        line_stop_critical=False,
        created_at=mid_created,
        validated_at=mid_created + timedelta(seconds=74),
    )
    db.add(asn_mid)
    db.flush()

    exc_mid = ExceptionRecord(
        asn_number="ASN-880301",
        error_type="ZERO_SCHEDULE_QTY",
        error_detail="Open SA qty is 0 (MRP: 260 >= Invoiced: 200). Value $24,000 requires Procurement Manager sign-off.",
        assigned_buyer_email="buyer@plant.local",
        proposed_action_json=json.dumps(
            {
                "action_type": "UPDATE_SCHEDULE_QTY",
                "sa_number": "5500003001",
                "item_no": "00010",
                "add_qty": 200,
                "unit_price": 120.0,
                "estimated_value": 24000.0,
                "requires_escalation": True,
                "summary": "Release +200 EA on 5500003001/00010",
            }
        ),
        approval_token=f"pending-{secrets.token_hex(12)}",
        status="OPEN",
        vendor_name="Varroc",
        deo_name="A. Patel",
        shift="SHIFT_B",
        escalation_tier=2,
        tier_started_at=now - timedelta(minutes=3),
        elapsed_minutes=18.0,
        missed_tiers_json=json.dumps(["BUYER"]),
        created_at=mid_created,
    )
    db.add(exc_mid)
    db.flush()
    tok_mid = create_approval_token(
        {
            "exception_id": exc_mid.id,
            "asn_number": "ASN-880301",
            "sa_number": "5500003001",
            "item_no": "00010",
            "buyer_email": "buyer@plant.local",
            "error_type": "ZERO_SCHEDULE_QTY",
        }
    )
    exc_mid.approval_token = tok_mid
    db.add(
        MockEmail(
            exception_id=exc_mid.id,
            recipient_email="mrpc@plant.local",
            recipient_role="MRPC",
            subject="[Tier 2 Escalation] TRK-1048 / ASN-880301 — Buyer SLA Missed ($24,000)",
            body_html="<p>Buyer (PG-02) missed the 15-minute window on ASN-880301. Escalated to MRP Controller.</p>",
            metadata_json=json.dumps(
                {
                    "kind": "ESCALATION_MRPC",
                    "asn_number": "ASN-880301",
                    "truck_number": "TRK-1048",
                    "invoice_number": "INV-50301",
                    "sa_number": "5500003001",
                    "item_no": "00010",
                    "part_number": "STR-CLM-880",
                    "sa_part_number": "STR-CLM-880",
                    "part_desc": "Steering Column Assembly",
                    "vendor_name": "Varroc",
                    "purch_group": "PG-02",
                    "buyer_name": "S. Rao",
                    "error_type": "ZERO_SCHEDULE_QTY",
                    "error_detail": "Value $24,000 requires MRP Controller escalation review.",
                    "invoiced_qty": 200,
                    "open_qty": 0,
                    "mrp_demand_qty": 260,
                    "unit_price": 120.0,
                    "add_qty": 200,
                    "estimated_value": 24000.0,
                    "requires_escalation": True,
                    "action_type": "UPDATE_SCHEDULE_QTY",
                    "proposed_summary": "Release +200 EA on 5500003001/00010",
                    "auto_approve_limit": 10000.0,
                }
            ),
            approve_url=f"/api/approvals/{tok_mid}/approve",
            reject_url=f"/api/approvals/{tok_mid}/reject",
            sent_at=mid_created,
            is_read=False,
        )
    )

    crit_created = now - timedelta(minutes=34)
    asn_crit = ASN(
        asn_number="ASN-880302",
        truck_number="TRK-1048",
        invoice_number="INV-50302",
        sa_number="5500003002",
        item_no="00010",
        part_number="EVB-INV-990",
        invoiced_qty=120,
        status="AWAITING_BUYER",
        block_reason="Line-stop critical: $62,400 exceeds $50k cap. Plant stock is 0.8 DOH (< 1.5 DOH threshold).",
        vendor_name="Bharat Forge",
        deo_name="M. Verma",
        shift="SHIFT_C",
        processing_seconds=109.0,
        is_historical=False,
        line_stop_critical=True,
        created_at=crit_created,
        validated_at=crit_created + timedelta(seconds=109),
    )
    db.add(asn_crit)
    db.flush()

    exc_crit = ExceptionRecord(
        asn_number="ASN-880302",
        error_type="ZERO_SCHEDULE_QTY",
        error_detail="Critical: Open schedule qty is 0, coverage is 0.8 DOH (< 1.5 DOH). Value $62,400 requires SC Head executive override.",
        assigned_buyer_email="k.mehta@plant.local",
        proposed_action_json=json.dumps(
            {
                "action_type": "UPDATE_SCHEDULE_QTY",
                "sa_number": "5500003002",
                "item_no": "00010",
                "add_qty": 120,
                "unit_price": 520.0,
                "estimated_value": 62400.0,
                "requires_escalation": True,
                "line_stop_critical": True,
                "summary": "Executive override: Release +120 EA on 5500003002/00010",
            }
        ),
        approval_token=f"pending-{secrets.token_hex(12)}",
        status="OPEN",
        vendor_name="Bharat Forge",
        deo_name="M. Verma",
        shift="SHIFT_C",
        escalation_tier=3,
        tier_started_at=now - timedelta(minutes=4),
        elapsed_minutes=34.0,
        missed_tiers_json=json.dumps(["BUYER", "MRPC"]),
        created_at=crit_created,
    )
    db.add(exc_crit)
    db.flush()
    tok_crit = create_approval_token(
        {
            "exception_id": exc_crit.id,
            "asn_number": "ASN-880302",
            "sa_number": "5500003002",
            "item_no": "00010",
            "buyer_email": "k.mehta@plant.local",
            "error_type": "ZERO_SCHEDULE_QTY",
        }
    )
    exc_crit.approval_token = tok_crit
    db.add(
        MockEmail(
            exception_id=exc_crit.id,
            recipient_email="schead@plant.local",
            recipient_role="SC_HEAD",
            subject="[Tier 3 Urgent] TRK-1048 / ASN-880302 — $62,400 (0.8 DOH)",
            body_html="<p>Plant stock at 0.8 DOH. Both Buyer and MRP Controller missed 15m windows. Agent failsafe fires at T+45m.</p>",
            metadata_json=json.dumps(
                {
                    "kind": "ESCALATION_SC_HEAD",
                    "asn_number": "ASN-880302",
                    "truck_number": "TRK-1048",
                    "invoice_number": "INV-50302",
                    "sa_number": "5500003002",
                    "item_no": "00010",
                    "part_number": "EVB-INV-990",
                    "sa_part_number": "EVB-INV-990",
                    "part_desc": "Traction Inverter Module",
                    "vendor_name": "Bharat Forge",
                    "purch_group": "PG-01",
                    "buyer_name": "K. Mehta",
                    "error_type": "ZERO_SCHEDULE_QTY",
                    "error_detail": "0.8 DOH (< 1.5 DOH). Requires Supply Chain Head executive override.",
                    "invoiced_qty": 120,
                    "open_qty": 0,
                    "mrp_demand_qty": 180,
                    "unit_price": 520.0,
                    "add_qty": 120,
                    "estimated_value": 62400.0,
                    "requires_escalation": True,
                    "action_type": "UPDATE_SCHEDULE_QTY",
                    "proposed_summary": "Release +120 EA on 5500003002/00010",
                    "auto_approve_limit": 10000.0,
                }
            ),
            approve_url=f"/api/approvals/{tok_crit}/approve",
            reject_url=f"/api/approvals/{tok_crit}/reject",
            sent_at=crit_created,
            is_read=False,
        )
    )

    _seed_historical_records(db, now)
    seed_historical_rollups_if_empty(db, now)

    # Seed 1 historical T+45m Agent Intervention + Buyer Cleanup Debt so ledger is rich immediately
    hist_exc = db.query(ExceptionRecord).filter(ExceptionRecord.status == "EXECUTED").first()
    if hist_exc:
        hist_exc.escalation_tier = 4
        hist_exc.elapsed_minutes = 46.2
        hist_exc.missed_tiers_json = json.dumps(["BUYER", "MRPC", "SC_HEAD"])
        hist_exc.resolved_by_role = "AUTONOMOUS_AGENT"
        db.add(
            AgentIntervention(
                exception_id=hist_exc.id,
                asn_number=hist_exc.asn_number,
                truck_number="TRK-HIST",
                vendor_name=hist_exc.vendor_name or "Uno Minda",
                purch_group="PG-02",
                missed_chain="BUYER -> MRPC -> SC_HEAD",
                parameters_snapshot_json=json.dumps(
                    {
                        "doh": 1.3,
                        "mrp_demand_qty": 240,
                        "invoiced_qty": 180,
                        "open_qty": 0,
                        "variance_pct": 0.0,
                        "invoice_value": 6120.0,
                        "supplier_fpy": 88.0,
                        "error_type": hist_exc.error_type,
                        "quarantine_loc": "SLOC-Q001",
                    }
                ),
                decision_path="AUTO_APPROVE_AND_UPDATE_ERP",
                action_taken="Auto-released +180 EA and cleared shipment to prevent line-stop (< 1.5 DOH).",
                erp_response=json.dumps({"status": "SUCCESS", "added_qty": 180}),
                created_at=now - timedelta(hours=6),
            )
        )
        db.add(
            CleanupDebt(
                exception_id=hist_exc.id,
                asn_number=hist_exc.asn_number,
                vendor_name=hist_exc.vendor_name or "Uno Minda",
                purch_group="PG-02",
                assigned_buyer_email="buyer@plant.local",
                reason="Post-Agent schedule hygiene review required after 45m escalation breach.",
                decision_path="AUTO_APPROVE_AND_UPDATE_ERP",
                status="OPEN",
                due_at=now + timedelta(hours=18),
                created_at=now - timedelta(hours=6),
            )
        )

    db.add(
        AuditLog(
            exception_id=None,
            actor="system@gateflow.local",
            action="SYSTEM_SEEDED",
            sap_payload='{"adapter":"MockSAPAdapter","trucks":["TRK-1042","TRK-1045"],"historical_days":14}',
            sap_response='{"buyers":5,"mrpc_teams":3,"suppliers":8,"live_asns":12,"historical_asns":75}',
            timestamp=now - timedelta(minutes=45),
        )
    )
    db.commit()
    seed_rich_demo_state(db, now)

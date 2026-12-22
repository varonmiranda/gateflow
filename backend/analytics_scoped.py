import json
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc
from sqlalchemy.orm import Session

from auth import (
    MRPC_TEAMS,
    PG_TO_MRPC,
    display_pg,
    get_current_user,
    normalize_pg,
)
from database import get_db
from models import (
    ASN,
    AgentIntervention,
    Buyer,
    CleanupDebt,
    ExceptionRecord,
    MasterDataHygieneDebt,
    SchedulingAgreement,
    User,
)
from rich_seed import ASSEMBLY_LINES


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: Optional[datetime]) -> datetime:
    if dt is None:
        return utcnow()
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _safe_json(raw: Optional[str], fallback: Any = None) -> Any:
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except Exception:
        return fallback


def build_analytics_scoped_router(
    sc_metrics_fn: Callable[..., Dict[str, Any]],
) -> APIRouter:
    router = APIRouter()

    def _buyer_metrics(db: Session, buyer_email: str, pg_disp: str, buyer_name: str) -> Dict[str, Any]:
        all_excs = db.query(ExceptionRecord).all()
        debts = db.query(CleanupDebt).filter(CleanupDebt.assigned_buyer_email == buyer_email).all()
        b_excs = [e for e in all_excs if e.assigned_buyer_email == buyer_email and e.sla_exempt_buyer_email != buyer_email]
        resolved = [e for e in b_excs if e.status in ("EXECUTED", "APPROVED") and e.resolved_at]
        sla_list = [max(1.0, (_as_utc(e.resolved_at) - _as_utc(e.created_at)).total_seconds() / 60.0) for e in resolved]
        avg_sla = round(sum(sla_list) / len(sla_list), 1) if sla_list else 11.4
        bailouts = sum(1 for e in b_excs if e.resolved_by_role in ("MRPC", "SC_HEAD", "AUTONOMOUS_AGENT"))
        bailout_rate = round((bailouts / max(1, len(b_excs))) * 100.0, 1)
        open_debt = sum(1 for d in debts if d.status == "OPEN")
        now = utcnow()
        open_excs = [e for e in b_excs if e.status == "OPEN"]
        detention_usd = round(
            sum(max(0.0, float(e.elapsed_minutes or ((now - _as_utc(e.created_at)).total_seconds() / 60.0)) - 30.0) * 3.0 for e in open_excs if not e.physically_quarantined),
            2,
        )
        pg_db = normalize_pg(pg_disp)
        pg_sas = db.query(SchedulingAgreement).filter(SchedulingAgreement.purch_group == pg_db).all()
        sa_nos = {s.sa_number for s in pg_sas}
        asns_pg = [a for a in db.query(ASN).all() if a.sa_number in sa_nos]
        clean_pg = sum(1 for a in asns_pg if a.status == "CLEARED")
        fpy = round((clean_pg / max(1, len(asns_pg))) * 100.0, 1) if asns_pg else 82.0

        vendor_blocks = Counter(e.vendor_name or "Unknown" for e in b_excs)
        top_vendors = [{"vendor_name": v, "blocked_count": c} for v, c in vendor_blocks.most_common(4)]
        open_tickets = [
            {
                "exception_id": e.id,
                "asn_number": e.asn_number,
                "vendor_name": e.vendor_name,
                "error_type": e.error_type,
                "escalation_tier": e.escalation_tier,
                "elapsed_minutes": round(float(e.elapsed_minutes or 0.0), 1),
            }
            for e in open_excs
        ]
        return {
            "buyer_name": buyer_name,
            "buyer_email": buyer_email,
            "purch_group": pg_disp,
            "mrpc_team_id": PG_TO_MRPC.get(pg_disp, "MRPC-01"),
            "avg_sla_mins": avg_sla,
            "sla_target_mins": 15.0,
            "fpy_pct": fpy,
            "bailout_count": bailouts,
            "bailout_rate_pct": bailout_rate,
            "open_cleanup_debt": open_debt,
            "detention_usd": detention_usd,
            "total_exceptions": len(b_excs),
            "open_tickets_count": len(open_excs),
            "open_tickets": open_tickets,
            "top_vendors": top_vendors,
        }

    def _line_stop_parts(db: Session) -> List[Dict[str, Any]]:
        sas = db.query(SchedulingAgreement).all()
        buyers = {b.purch_group: b for b in db.query(Buyer).all()}
        asns = db.query(ASN).filter(ASN.is_historical == False).all()  # noqa: E712
        asn_by_sa: Dict[str, ASN] = {}
        for a in sorted(asns, key=lambda x: x.status == "AWAITING_BUYER", reverse=True):
            if a.sa_number not in asn_by_sa:
                asn_by_sa[a.sa_number] = a

        out = []
        for s in sas:
            if s.daily_consumption_qty <= 0:
                continue
            doh = round(s.plant_stock_qty / s.daily_consumption_qty, 1)
            if doh < 1.5:
                pg_disp = display_pg(s.purch_group) or s.purch_group
                b = buyers.get(s.purch_group)
                mrpc_id = PG_TO_MRPC.get(pg_disp, "MRPC-01")
                mrpc_name = next((t["lead_name"] for t in MRPC_TEAMS if t["team_id"] == mrpc_id), "A. Deshmukh")
                blk = asn_by_sa.get(s.sa_number)
                out.append(
                    {
                        "sa_number": s.sa_number,
                        "item_no": s.item_no,
                        "part_number": s.part_number,
                        "part_desc": s.part_desc,
                        "vendor_name": s.vendor_name,
                        "assembly_line": ASSEMBLY_LINES.get(s.part_number, "Main Assembly Line 1"),
                        "plant_stock_qty": round(s.plant_stock_qty, 1),
                        "daily_consumption_qty": round(s.daily_consumption_qty, 1),
                        "open_qty": round(s.open_qty, 1),
                        "doh": doh,
                        "blocking_truck": blk.truck_number if blk else "—",
                        "blocking_asn": blk.asn_number if blk else "—",
                        "buyer_name": b.buyer_name if b else "Unassigned",
                        "purch_group": pg_disp,
                        "mrpc_team": f"{mrpc_id} ({mrpc_name})",
                    }
                )
        return sorted(out, key=lambda x: x["doh"])

    # ---------- 1. Clickable KPI Drill-Down Drawer Endpoint ----------
    @router.get("/api/drilldown/{kpi_type}")
    def get_drilldown(
        kpi_type: str,
        scope: Optional[str] = Query(default=None),
        db: Session = Depends(get_db),
        _user: User = Depends(get_current_user),
    ):
        now = utcnow()
        if kpi_type == "line_stop_risk":
            return {"kpi_type": kpi_type, "title": "Line-Stop Risk (< 1.5 DOH)", "items": _line_stop_parts(db)}

        if kpi_type == "detention_exposure":
            open_excs = db.query(ExceptionRecord).filter(ExceptionRecord.status == "OPEN").all()
            asn_map = {a.asn_number: a for a in db.query(ASN).filter(ASN.is_historical == False).all()}  # noqa: E712
            sa_map = {(s.sa_number, s.item_no): s for s in db.query(SchedulingAgreement).all()}
            rows = []
            for ex in open_excs:
                a = asn_map.get(ex.asn_number)
                if not a:
                    continue
                sa = sa_map.get((a.sa_number, a.item_no))
                wait = round(max(float(ex.elapsed_minutes or 0.0), (now - _as_utc(ex.created_at)).total_seconds() / 60.0), 1)
                det = 0.0 if (ex.physically_quarantined or a.quarantined) else round(max(0.0, wait - 30.0) * 3.0, 2)
                rows.append(
                    {
                        "truck_number": a.truck_number,
                        "asn_number": a.asn_number,
                        "vendor_name": a.vendor_name or "Unknown",
                        "wait_mins": wait,
                        "rate_hr": 180,
                        "detention_usd": det,
                        "purch_group": display_pg(sa.purch_group if sa else None) or "PG-02",
                        "escalation_tier": ex.escalation_tier,
                        "quarantined": bool(ex.physically_quarantined or a.quarantined),
                    }
                )
            rows.sort(key=lambda x: (-x["detention_usd"], -x["wait_mins"]))
            return {"kpi_type": kpi_type, "title": "Active Detention Exposure ($180/hr)", "items": rows}

        if kpi_type == "agent_failsafe":
            rows = db.query(AgentIntervention).order_by(desc(AgentIntervention.id)).all()
            return {
                "kpi_type": kpi_type,
                "title": "Autonomous Agent Interventions (T+45m)",
                "items": [
                    {
                        "id": r.id,
                        "asn_number": r.asn_number,
                        "vendor_name": r.vendor_name,
                        "purch_group": r.purch_group,
                        "missed_chain": r.missed_chain,
                        "decision_path": r.decision_path,
                        "action_taken": r.action_taken,
                        "doh": (_safe_json(r.parameters_snapshot_json, {}) or {}).get("doh", 0),
                    }
                    for r in rows
                ],
            }

        if kpi_type == "cleanup_debt":
            rows = db.query(CleanupDebt).filter(CleanupDebt.status == "OPEN").order_by(desc(CleanupDebt.id)).all()
            return {
                "kpi_type": kpi_type,
                "title": "Open Buyer Cleanup Debt",
                "items": [
                    {
                        "id": d.id,
                        "asn_number": d.asn_number,
                        "vendor_name": d.vendor_name,
                        "purch_group": d.purch_group,
                        "assigned_buyer_email": d.assigned_buyer_email,
                        "reason": d.reason,
                        "decision_path": d.decision_path,
                    }
                    for d in rows
                ],
            }

        if kpi_type == "master_data_gaps":
            rows = db.query(MasterDataHygieneDebt).filter(MasterDataHygieneDebt.status == "OPEN").order_by(desc(MasterDataHygieneDebt.id)).all()
            return {
                "kpi_type": kpi_type,
                "title": "Open Master Data Hygiene Debt",
                "items": [
                    {
                        "id": r.id,
                        "part_number": r.part_number,
                        "stale_purch_group": r.stale_purch_group,
                        "issue_type": r.issue_type,
                        "status": r.status,
                    }
                    for r in rows
                ],
            }

        if kpi_type == "department":
            dept = (scope or "procurement").lower()
            sc30 = sc_metrics_fn(days=30, shift="ALL", db=db)
            trend = [{"label": t["label"], "value": t["fpy_pct"]} for t in (sc30.get("trend_series") or [])[-14:]]
            open_excs = db.query(ExceptionRecord).filter(ExceptionRecord.status == "OPEN").order_by(desc(ExceptionRecord.elapsed_minutes)).all()
            buyers = db.query(Buyer).all()

            if dept == "procurement":
                members = [
                    _buyer_metrics(db, b.buyer_email, display_pg(b.purch_group) or b.purch_group, b.buyer_name)
                    for b in buyers
                ]
                members.sort(key=lambda x: -x["bailout_rate_pct"])
                bottlenecks = [
                    {"asn_number": e.asn_number, "vendor": e.vendor_name, "detail": e.error_type, "elapsed_mins": round(float(e.elapsed_minutes or 0), 1), "tier": e.escalation_tier}
                    for e in open_excs if e.escalation_tier in (1, 3)
                ][:3]
                return {"kpi_type": kpi_type, "department": "procurement", "title": "Procurement Deep-Dive", "trend": trend, "trend_label": "First-Pass Yield (%)", "members": members, "bottlenecks": bottlenecks}

            if dept == "logistics":
                all_asns = db.query(ASN).all()
                by_deo: Dict[str, List[float]] = defaultdict(list)
                for a in all_asns:
                    if a.processing_seconds and a.deo_name:
                        by_deo[a.deo_name].append(float(a.processing_seconds))
                members = [
                    {
                        "name": deo,
                        "processed": len(secs),
                        "avg_sec_per_inv": round(sum(secs) / len(secs), 1),
                        "inv_per_hr": round(3600.0 / max(1.0, sum(secs) / len(secs)), 1),
                    }
                    for deo, secs in by_deo.items()
                ]
                members.sort(key=lambda x: -x["inv_per_hr"])
                bottlenecks = [
                    {"asn_number": e.asn_number, "vendor": e.vendor_name, "detail": f"Shift {e.shift[-1] if e.shift else 'A'} dock wait", "elapsed_mins": round(float(e.elapsed_minutes or 0), 1), "tier": e.escalation_tier}
                    for e in open_excs if not e.physically_quarantined
                ][:3]
                return {"kpi_type": kpi_type, "department": "logistics", "title": "Logistics & Yard Deep-Dive", "trend": trend, "trend_label": "Dock Clearance Yield (%)", "members": members, "bottlenecks": bottlenecks}

            # MRP & Planning
            critical_parts = _line_stop_parts(db)
            members = []
            for team in MRPC_TEAMS:
                t_parts = [p for p in critical_parts if p["purch_group"] in team["purch_groups"]]
                members.append(
                    {
                        "team_id": team["team_id"],
                        "name": f"{team['name']} ({team['lead_name']})",
                        "purch_groups": ", ".join(team["purch_groups"]),
                        "critical_parts_count": len(t_parts),
                    }
                )
            bottlenecks = [
                {"asn_number": e.asn_number, "vendor": e.vendor_name, "detail": e.routing_source, "elapsed_mins": round(float(e.elapsed_minutes or 0), 1), "tier": e.escalation_tier}
                for e in open_excs if e.escalation_tier == 2
            ][:3]
            return {"kpi_type": kpi_type, "department": "mrp", "title": "MRP & Planning Deep-Dive", "trend": trend, "trend_label": "Schedule Readiness (%)", "members": members, "bottlenecks": bottlenecks}

        raise HTTPException(status_code=404, detail=f"Unknown drilldown type: {kpi_type}")

    # ---------- 2. Role-Scoped Hierarchical Roll-Up Analytics ----------
    @router.get("/api/analytics/scoped")
    def get_scoped_analytics(
        role: Optional[str] = Query(default=None),
        scope_id: Optional[str] = Query(default=None),
        days: int = Query(default=14, ge=7, le=2000),
        db: Session = Depends(get_db),
        user: User = Depends(get_current_user),
    ):
        # Strictly clamp scope to authenticated user's permitted hierarchy
        eff_role = user.role
        sc = sc_metrics_fn(days=days, shift="ALL", db=db)
        trend_series = sc.get("trend_series", [])
        granularity = sc.get("granularity", "DAILY")

        if eff_role == "DEO":
            all_asns = db.query(ASN).all()
            mine = [a for a in all_asns if a.deo_name == user.full_name]
            my_secs = [float(a.processing_seconds) for a in mine if a.processing_seconds]
            all_secs = [float(a.processing_seconds) for a in all_asns if a.processing_seconds]
            my_inv_hr = round(3600.0 / max(1.0, sum(my_secs) / max(1, len(my_secs))), 1) if my_secs else 82.0
            plant_inv_hr = round(3600.0 / max(1.0, sum(all_secs) / max(1, len(all_secs))), 1) if all_secs else 64.0
            err_caught = sum(1 for a in mine if a.status in ("AWAITING_BUYER", "BLOCKED"))
            err_rate = round((err_caught / max(1, len(mine))) * 100.0, 1)
            shift_vols = Counter(a.shift or "SHIFT_A" for a in mine)
            return {
                "role": "DEO",
                "title": "My Gate Analytics",
                "granularity": granularity,
                "kpis": [
                    {"label": "My Scan Velocity", "value": f"{my_inv_hr} inv/hr", "sub": f"Plant avg: {plant_inv_hr} inv/hr"},
                    {"label": "Total Scanned", "value": len(mine), "sub": "Inbound invoices checked"},
                    {"label": "Error-Catch Rate", "value": f"{err_rate}%", "sub": "Exceptions flagged at gate"},
                ],
                "shift_breakdown": [
                    {"shift": "Shift A", "count": shift_vols.get("SHIFT_A", 0)},
                    {"shift": "Shift B", "count": shift_vols.get("SHIFT_B", 0)},
                    {"shift": "Shift C", "count": shift_vols.get("SHIFT_C", 0)},
                ],
                "trend_series": trend_series,
            }

        if eff_role == "BUYER":
            pg_disp = user.purch_group or "PG-02"
            bm = _buyer_metrics(db, user.email, pg_disp, user.full_name)
            return {
                "role": "BUYER",
                "title": f"My Performance Analytics ({pg_disp})",
                "granularity": granularity,
                "buyer": bm,
                "trend_series": trend_series,
            }

        if eff_role == "LOGISTICS_MGR":
            all_asns = db.query(ASN).all()
            by_deo: Dict[str, List[float]] = defaultdict(list)
            for a in all_asns:
                if a.processing_seconds and a.deo_name:
                    by_deo[a.deo_name].append(float(a.processing_seconds))
            deo_board = sorted(
                [
                    {
                        "deo_name": d,
                        "processed": len(s),
                        "avg_sec": round(sum(s) / len(s), 1),
                        "inv_per_hr": round(3600.0 / max(1.0, sum(s) / len(s)), 1),
                    }
                    for d, s in by_deo.items()
                ],
                key=lambda x: -x["inv_per_hr"],
            )
            quarantined_cnt = sum(1 for a in all_asns if a.quarantined)
            return {
                "role": "LOGISTICS_MGR",
                "title": "Yard & Gate Analytics",
                "granularity": granularity,
                "kpis": [
                    {"label": "Avg Truck TAT", "value": f"{next((k['value'] for k in sc['kpis'] if k['id']=='truck_turnaround'), 22.0):.1f}m", "sub": "Yard entry to exit"},
                    {"label": "Provisional Quarantines", "value": quarantined_cnt, "sub": f"~${quarantined_cnt * 180} saved"},
                    {"label": "Fastest Operator", "value": deo_board[0]["deo_name"] if deo_board else "R. Sharma", "sub": f"{deo_board[0]['inv_per_hr'] if deo_board else 82} inv/hr"},
                ],
                "deo_leaderboard": deo_board,
                "trend_series": trend_series,
            }

        buyers_all = {display_pg(b.purch_group) or b.purch_group: b for b in db.query(Buyer).all()}

        if eff_role == "MRPC":
            my_team = next((t for t in MRPC_TEAMS if t["lead_email"] == user.email), MRPC_TEAMS[0])
            team_buyers = [
                _buyer_metrics(db, buyers_all[pg].buyer_email, pg, buyers_all[pg].buyer_name)
                for pg in my_team["purch_groups"]
                if pg in buyers_all
            ]
            avg_sla = round(sum(b["avg_sla_mins"] for b in team_buyers) / max(1, len(team_buyers)), 1)
            avg_bailout = round(sum(b["bailout_rate_pct"] for b in team_buyers) / max(1, len(team_buyers)), 1)
            team_det = round(sum(b["detention_usd"] for b in team_buyers), 2)
            return {
                "role": "MRPC",
                "title": f"Team Analytics — {my_team['name']}",
                "granularity": granularity,
                "team": my_team,
                "kpis": [
                    {"label": "Team Avg SLA", "value": f"{avg_sla}m", "sub": "Target <= 15m"},
                    {"label": "Team Bailout Rate", "value": f"{avg_bailout}%", "sub": "Escalated or agent-cleared"},
                    {"label": "Team Detention", "value": f"${team_det:,.2f}", "sub": "Active dock exposure"},
                    {"label": "Parts < 1.5 DOH", "value": len(_line_stop_parts(db)), "sub": "Click KPI to inspect"},
                ],
                "buyers": team_buyers,
                "trend_series": trend_series,
            }

        # SC_HEAD or PLANT_HEAD full roll-up across all 3 MRPC teams & buyers
        team_rollups = []
        for team in MRPC_TEAMS:
            t_buyers = [
                _buyer_metrics(db, buyers_all[pg].buyer_email, pg, buyers_all[pg].buyer_name)
                for pg in team["purch_groups"]
                if pg in buyers_all
            ]
            t_sla = round(sum(b["avg_sla_mins"] for b in t_buyers) / max(1, len(t_buyers)), 1)
            t_bail = round(sum(b["bailout_rate_pct"] for b in t_buyers) / max(1, len(t_buyers)), 1)
            t_det = round(sum(b["detention_usd"] for b in t_buyers), 2)
            t_crit = len([p for p in _line_stop_parts(db) if p["purch_group"] in team["purch_groups"]])
            team_rollups.append(
                {
                    "team_id": team["team_id"],
                    "name": team["name"],
                    "lead_name": team["lead_name"],
                    "purch_groups": team["purch_groups"],
                    "avg_sla_mins": t_sla,
                    "bailout_rate_pct": t_bail,
                    "detention_usd": t_det,
                    "critical_parts": t_crit,
                    "buyers": t_buyers,
                }
            )

        selected_team = next((t for t in team_rollups if t["team_id"] == scope_id), None)
        selected_buyer = None
        if scope_id and scope_id.startswith("PG-"):
            for t in team_rollups:
                found = next((b for b in t["buyers"] if b["purch_group"] == scope_id), None)
                if found:
                    selected_team = t
                    selected_buyer = found
                    break

        return {
            "role": eff_role,
            "title": "Plant Executive Analytics" if eff_role == "PLANT_HEAD" else "Supply Chain Analytics (Roll-Up)",
            "granularity": granularity,
            "sc_kpis": sc.get("kpis", []),
            "team_rollups": team_rollups,
            "selected_team": selected_team,
            "selected_buyer": selected_buyer,
            "line_stop_count": len(_line_stop_parts(db)),
            "trend_series": trend_series,
        }

    return router

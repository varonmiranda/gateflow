# GateFlow: Supply Chain Decision Engine

A role-isolated factory gate operating system that resolves inbound ASN exceptions on a strict 45-minute escalation ladder before trucks accrue detention or production lines stop.

[![Live Demo](https://img.shields.io/badge/Live_Demo-https://gateflow-45uf.onrender.com-0071E3?style=flat-square)](https://gateflow-45uf.onrender.com)
[Live Demo](#60-second-interactive-walkthrough) | [Architecture](#system-architecture) | [Deployment Guide](./DEPLOY.md)

---

## Interface Preview

| Sign-In & Quick Demo Launcher | Supply Chain Head Escalation Queue | Autonomous Agent Interventions Ledger |
| --- | --- | --- |
| ![GateFlow frosted login screen with 6 role quick-login buttons](./docs/screenshots/01-login.png) | ![Supply Chain Head Tier 3 escalation queue showing critical 0.8 DOH alert](./docs/screenshots/02-decisions-simulator.png) | ![Agent Interventions ledger with Decision Parameters Snapshot slide-over drawer](./docs/screenshots/03-agent-interventions.png) |

*Left: Apple-style frosted login gate with role-isolated quick-login pills and sandbox reset. Center: Tier 3 escalation queue highlighting a 0.8 DOH critical shipment and missed 15-minute SLA badges. Right: Immutable T+45m Agent Interventions ledger with the full parameter snapshot drawer.*

---

## The Operational Problem

Automotive and discrete manufacturing plants face four recurring failures at the inbound receiving gate:

1. **Multi-invoice trucks blocked by single bad lines.** One zero-schedule or mismatched invoice stalls an entire milk-run load of 10 to 15 clean shipments at the dock.
2. **Unchecked carrier detention accrual.** Trucks idle past the 30-minute grace window at $180/hr while waiting on email threads between receiving clerks and buyers.
3. **Buyer bailout culture and blind accountability.** Emergency manual approvals mask chronic scheduling agreement hygiene gaps, leaving no record of who missed their SLA window.
4. **Stale ERP Purchasing Groups and out-of-office gaps.** When a buyer is on leave or a part points to an inactive Purchasing Group (`PG-99`), tickets sit unassigned for hours before anyone notices.

GateFlow replaces ad-hoc spreadsheets and inbox chasing with a closed-loop decision engine backed by strict RBAC, live countdown SLAs, a physical quarantine split, master data safeguards, and a deterministic T+45m Autonomous Agent failsafe.

---

## System Architecture

```mermaid
flowchart LR
  subgraph UI["6 RBAC-Isolated Workspaces"]
    DEO["DEO (Gate Queue)"]
    BUY["Buyer (0-15m)"]
    MRPC["MRP Controller (15-30m)"]
    LOG["Logistics Mgr (Yard)"]
    SCH["Supply Chain Head (30-45m)"]
    PH["Plant Head (Executive)"]
  end

  subgraph API["FastAPI Decision Engine"]
    AUTH["JWT Auth & RBAC"]
    ROUTE["3-Step Owner Resolver"]
    ESC["15s Escalation Worker"]
    REG["Scikit-Learn Regression Worker"]
    AUTO["T+45m Autonomous Agent"]
    LEDGER["Agent Interventions & Hygiene Debt"]
  end

  subgraph ERP["Canonical ERPAdapter"]
    SAP["SAP ECC / S4HANA"]
    ORA["Oracle Fusion"]
    D365["Dynamics 365"]
    CSV["Webhook / CSV"]
  end

  DEO --> AUTH
  BUY --> AUTH
  MRPC --> AUTH
  LOG --> AUTH
  SCH --> AUTH
  PH --> AUTH

  AUTH --> ROUTE
  ROUTE --> ESC
  ESC --> AUTO
  AUTO --> LEDGER
  REG --> SCH
  AUTO --> ERP
  ROUTE --> ERP
```

---

## 45-Minute Escalation & Failsafe Ladder

```mermaid
stateDiagram-v2
  [*] --> GateCheck: Truck arrives (T+0m)
  GateCheck --> Cleared: Open qty covers invoice
  GateCheck --> GhostSkip: Unmapped PG or chain conflict
  GateCheck --> Tier1Buyer: Valid owner or leave delegate

  GhostSkip --> Tier2MRPC: Skip Tier 1 at T+0 (Hygiene Debt)
  Tier1Buyer --> Cleared: Buyer approves (0-15m)
  Tier1Buyer --> Tier2MRPC: Not My Part bounce (SLA exempt)
  Tier1Buyer --> Tier2MRPC: T+15m missed (SLA breach)

  Tier2MRPC --> Cleared: MRPC approves (15-30m)
  Tier2MRPC --> Tier1Buyer: Shadow override reassign
  Tier2MRPC --> Tier3SCHead: T+30m missed (SLA breach)

  Tier3SCHead --> Cleared: SC Head override + reason code
  Tier3SCHead --> AgentFailsafe: T+45m expired

  state AgentFailsafe {
    [*] --> PathA: MRP covers, variance <= 10%, FPY >= 85%
    [*] --> PathB: Mismatch, >$15k, or FPY < 85%
    [*] --> PathC: Zero MRP and > 5 DOH
    PathA --> AutoApprove: Release ERP schedule & clear
    PathB --> AutoQuarantine: Move pallet to Hold Zone & release truck
    PathC --> HardReject: Hold at gate & log non-compliance
  }

  AgentFailsafe --> [*]: Broadcast 6 roles + Intervention Ledger + Cleanup Debt

  state "Parallel Yard Track (Logistics Mgr)" as Yard {
    Waiting --> Quarantined: T+20m Provisional Gate-In (stops $180/hr detention)
  }
```

---

## 60-Second Interactive Walkthrough

Open the app at `/login`. Every demo account uses password `gateflow123` or the one-click Quick Demo Sign-In grid.

1. **DEO Batch Gate Check:** Sign in as `DEO` (`R. Sharma`). Only `Gate Queue` and `Gate Alerts` appear. Click **Run Batch Gate Check** on `TRK-1042` to clear clean shipments and route `ASN-880105` (`Motherson Sumi`, `PG-02`, `1.2 DOH`) into Tier 1.
2. **45-Minute Escalation via `Simulate +15m`:** Sign in as `Buyer (PG-02)` (`S. Rao`). See the live `15:00` countdown pill and click **Simulate +15m**. Sign in as `MRP Controller` to see the ticket at Tier 2 (`Missed: BUYER`), then click **Simulate +15m** again to push it to `Supply Chain Head` (Tier 3). Click **Simulate +15m** once more to hit `T+45m`.
3. **T+45m Agent Interventions Ledger:** Open **Agent Interventions** in the `MRPC`, `SC Head`, or `Plant Head` sidebar. Click the executed row to open the **Decision Parameters Snapshot** drawer showing the exact `DOH`, `MRP Demand`, `Invoiced Qty`, `Variance %`, `Supplier FPY %`, missed chain, and ERP response.
4. **Buyer Leave Delegation & Shadow Routing Override:** As `MRP Controller`, open **Team & Routing** to put `S. Rao (PG-02)` on leave with `K. Mehta (PG-01)` as delegate. Subsequent `PG-02` exceptions display a blue `Covering for S. Rao (On Leave)` badge inside `K. Mehta`'s queue. On `DEO`, run `MH-19` (`PG-99`) to see Ghost-Group Auto-Skip send the ticket straight to `MRPC` and populate **Master Data Hygiene Debt** with CSV export.
5. **Regression Policy Simulator:** As `Supply Chain Head`, open **Policy Simulator**. Adjust the Buyer SLA slider and Green Channel / Shift C toggles to preview projected truck turnaround time, first-pass yield, and monthly detention savings driven by live OLS and Logistic regression models.

---

## Tech Stack

| Layer | Technology | Role |
| --- | --- | --- |
| Backend API | FastAPI + Uvicorn (Python 3.11) | Decision engine, RBAC middleware, static SPA serving |
| Persistence | SQLite + SQLAlchemy (`NullPool`) | Operational tables, interventions ledger, 5-year rollups |
| Analytics & ML | scikit-learn, NumPy, SciPy | OLS turnaround/detention drivers & Logistic block-risk model |
| Background Jobs | Python daemon threads | 15s escalation ladder ticker & 6h demo sandbox auto-reset |
| Frontend | React 19, Vite 6, Tailwind CSS v4 | 6 isolated workspaces, Apple Light & Pro Dark themes |
| Motion | Framer Motion | Spring-driven segmented pills, drawers, and toggles |
| Deployment | Docker Compose / Render / Railway | On-premise dual-container or single-container cloud showcase |

---

## Deployment

### Local Development

```bash
# Backend (http://127.0.0.1:8000)
cd backend && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --host 127.0.0.1 --port 8000

# Frontend (http://127.0.0.1:5173)
cd frontend && npm install && npm run dev
```

### On-Premise Plant IT (Docker Compose)

```bash
cp .env.example .env
# Edit JWT_SECRET, ERP_PROFILE, and ERP_WRITE_MODE
docker compose up -d --build
```

See [DEPLOY.md](./DEPLOY.md) for the full 3-week plant rollout checklist (`SHADOW` -> HITL -> Autopilot).

### Single-Container Cloud Demo (Render / Railway)

Deploy directly from this repository using `render.yaml` and `Dockerfile.cloud`. It builds the Vite frontend into `/app/static`, serves both the API and SPA on `${PORT:-8000}`, exposes `/api/health`, and enables `DEMO_SANDBOX=true` (auto-resetting demo data every 6 hours plus a manual reset button on `/login`).

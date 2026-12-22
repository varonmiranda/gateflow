# GateFlow Deployment Runbook

GateFlow is packaged as a two-container stack (`backend` FastAPI + SQLite + background escalation/regression workers, and `frontend` React/Vite static bundle served behind Nginx with `/api/` reverse-proxying).

---

## 1. Local Development Setup

Run both services locally with hot reload:

```bash
# Terminal 1 — Backend (http://127.0.0.1:8000)
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

```bash
# Terminal 2 — Frontend (http://127.0.0.1:5173)
cd frontend
npm install
npm run dev
```

Vite automatically proxies `/api/*` requests to `http://127.0.0.1:8000` during local development.

---

## 2. One-Command Plant Deployment (Docker)

Prerequisites: Docker Engine with Docker Compose v2.

```bash
# 1. Create environment configuration
cp .env.example .env

# 2. Edit .env — set a strong JWT_SECRET, PLANT_CODE, ERP_PROFILE, and APP_PORT
#    (Optionally add SAP_BASE_URL, SAP_USER, SAP_PASSWORD, or OUTBOUND_WEBHOOK_URL)

# 3. Build and start the stack
docker compose up -d --build

# 4. Verify health
curl http://localhost:${APP_PORT:-8080}/api/health
```

- SQLite data persists inside the named Docker volume `gateflow_data` mounted at `/data/gateflow.db`.
- Nginx serves the SPA on `http://<plant-host>:${APP_PORT:-8080}` and proxies `/api/` internally to `http://backend:8000/api/` (zero CORS configuration needed).
- To stop without losing data: `docker compose down`
- To inspect logs: `docker compose logs -f backend`

---

## 3. Three-Week Plant Rollout Checklist

### Week 1 — Shadow Observation (`ERP_WRITE_MODE=SHADOW`)
- Deploy GateFlow in `SHADOW` mode connected to read-only ERP feeds or CSV imports.
- Confirm all Purchasing Groups resolve cleanly in `Team & Routing` (log any Ghost Groups in **Master Data Hygiene Debt**).
- Configure Buyer Leave & Delegation schedules ahead of planned absences.
- Export the **Master Data Hygiene CSV** for the ERP Master Data team.

### Week 2 — Human-in-the-Loop Approvals (`ERP_WRITE_MODE=LIVE`)
- Switch `ERP_WRITE_MODE=LIVE` and restart (`docker compose up -d backend`).
- Train `DEO` operators on Batch Gate Checks and `BUYER` / `MRPC` / `SC_HEAD` roles on the 15-minute escalation ladder.
- Enable `LOGISTICS_MGR` provisional quarantine (`SLOC-Q001`) at `T+20m` to eliminate dock detention.
- Review **Buyer Team Scorecard** and calibrate `Policy Simulator` targets.

### Week 3 — Autopilot & T+45m Failsafe Governance
- Review **Agent Interventions Ledger** decisions and verify post-action **Cleanup Debt** closure by Buyers.
- Enable eligible **Green Channel** suppliers (>= 95% first-pass yield) and **Autopilot** rules (`Auto-Clear`, `Auto-Quarantine`, `Auto-Escalate < 1.5 DOH`).
- Establish a weekly `PLANT_HEAD` + `SC_HEAD` review of **Department Accountability** and `7D`–`5Y` yield trends.

---

## 4. Demo Stakeholder Credentials

All seeded demo accounts use password: **`gateflow123`**

| Role | Name | Email | Scope |
| --- | --- | --- | --- |
| `DEO` | R. Sharma | `deo@plant.local` | Gate Queue & Gate Alerts |
| `BUYER` | S. Rao | `buyer@plant.local` | `PG-02` Tier 1 (0–15m), Cleanup Debt |
| `BUYER` | K. Mehta | `k.mehta@plant.local` | `PG-01` Tier 1 (0–15m), Cleanup Debt |
| `BUYER` | D. Nair | `d.nair@plant.local` | `PG-03` Tier 1 (0–15m), Cleanup Debt |
| `MRPC` | A. Deshmukh | `mrpc@plant.local` | Tier 2 (15–30m), Team & Routing, Line-Stop Radar |
| `LOGISTICS_MGR` | V. Kulkarni | `logistics@plant.local` | Yard & Detention, DEO Capacity & Shifts |
| `SC_HEAD` | S. Nair | `schead@plant.local` | Tier 3 (30–45m), Policy Simulator, ERP Connector |
| `PLANT_HEAD` | M. Vasudevan | `planthead@plant.local` | Executive Overview, Department Accountability |

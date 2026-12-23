import { useCallback, useEffect, useState } from 'react';
import { MotionConfig, motion } from 'framer-motion';
import {
  Activity,
  BarChart3,
  Clock,
  Crown,
  Database,
  Layers,
  ListFilter,
  LogOut,
  Mail,
  Moon,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Sparkles,
  Sun,
  Truck,
  Users,
  Zap,
} from 'lucide-react';
import { api, getAuthToken, setAuthToken } from './api';
import { LoginPage } from './components/LoginPage';
import { AgentInterventionsView } from './components/AgentInterventionsView';
import { TeamRoutingView } from './components/TeamRoutingView';
import { ERPConnectorDrawer } from './components/ERPConnectorDrawer';
import { KpiDrilldownDrawer } from './components/KpiDrilldownDrawer';
import { ScopedAnalyticsView } from './components/ScopedAnalyticsView';
import { SPRING_UI } from './components/MotionPrimitives';
import {
  BuyerWorkspace,
  DeoWorkspace,
  LogisticsWorkspace,
  MrpcWorkspace,
  PlantHeadWorkspace,
  ScHeadWorkspace,
} from './components/RoleWorkspaces';

const ROLE_LABELS = {
  DEO: 'DATA ENTRY OPERATOR',
  BUYER: 'BUYER',
  MRPC: 'MRP CONTROLLER',
  LOGISTICS_MGR: 'LOGISTICS CONTROL MGR',
  SC_HEAD: 'SUPPLY CHAIN HEAD',
  PLANT_HEAD: 'PLANT HEAD',
};

const ROLE_NAV = {
  DEO: [
    { id: 'queue', label: 'Gate Queue', icon: ListFilter },
    { id: 'inbox', label: 'Gate Alerts', icon: Mail },
    { id: 'analytics', label: 'My Gate Analytics', icon: BarChart3 },
  ],
  BUYER: [
    { id: 'decisions', label: 'My Decisions (0–15m)', icon: Sparkles },
    { id: 'pre_gate', label: 'Pre-Gate Gaps', icon: Layers },
    { id: 'cleanup', label: 'My Cleanup Debt', icon: ShieldAlert },
    { id: 'analytics', label: 'My Performance Analytics', icon: BarChart3 },
    { id: 'inbox', label: 'My Inbox', icon: Mail },
  ],
  MRPC: [
    { id: 'escalated', label: 'Escalations (15–30m)', icon: Sparkles },
    { id: 'radar', label: 'Line-Stop Radar', icon: Activity },
    { id: 'scorecard', label: 'Buyer Team Scorecard', icon: Users },
    { id: 'team_routing', label: 'Team & Routing', icon: Layers },
    { id: 'analytics', label: 'Team Analytics', icon: BarChart3 },
    { id: 'interventions', label: 'Agent Interventions', icon: ShieldAlert },
  ],
  LOGISTICS_MGR: [
    { id: 'yard', label: 'Yard & Detention', icon: Truck },
    { id: 'capacity', label: 'DEO Capacity & Shifts', icon: BarChart3 },
    { id: 'analytics', label: 'Yard & Gate Analytics', icon: Activity },
    { id: 'inbox', label: 'Gate Alerts', icon: Mail },
  ],
  SC_HEAD: [
    { id: 'final', label: 'Final Escalations (30–45m)', icon: Sparkles },
    { id: 'simulator', label: 'Policy Simulator', icon: Sliders },
    { id: 'autopilot', label: 'Autopilot & Green Channel', icon: Zap },
    { id: 'analytics', label: 'Supply Chain Analytics', icon: BarChart3 },
    { id: 'interventions', label: 'Agent Interventions', icon: ShieldAlert },
    { id: 'connector', label: 'ERP Connector', icon: Database, actionOnly: true },
  ],
  PLANT_HEAD: [
    { id: 'overview', label: 'Executive Overview', icon: Crown },
    { id: 'departments', label: 'Department Accountability', icon: Users },
    { id: 'analytics', label: 'Plant Executive Analytics', icon: BarChart3 },
    { id: 'interventions', label: 'Agent Interventions', icon: ShieldAlert },
  ],
};

function formatUtcClock(d) {
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} UTC`;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeTab, setActiveTab] = useState('');
  const [roleData, setRoleData] = useState(null);
  const [interventionsData, setInterventionsData] = useState(null);
  const [plantDays, setPlantDays] = useState(14);
  const [connectorOpen, setConnectorOpen] = useState(false);
  const [drilldown, setDrilldown] = useState({ open: false, data: null, loading: false });
  const [simBusy, setSimBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [simToast, setSimToast] = useState(null);
  const [utcNow, setUtcNow] = useState(() => formatUtcClock(new Date()));

  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('gateflow-theme-v2');
      return saved === 'light' || saved === 'dark' ? saved : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('gateflow-theme-v2', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    const id = setInterval(() => setUtcNow(formatUtcClock(new Date())), 1000);
    return () => clearInterval(id);
  }, []);

  const openDrilldown = useCallback(async (kpiType, scope = null) => {
    setDrilldown({ open: true, data: null, loading: true });
    try {
      const res = await api.getDrilldown(kpiType, scope);
      setDrilldown({ open: true, data: res, loading: false });
    } catch {
      setDrilldown({ open: true, data: { title: 'Unavailable', items: [] }, loading: false });
    }
  }, []);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    api
      .me()
      .then((u) => {
        setUser(u);
        setActiveTab(ROLE_NAV[u.role]?.[0]?.id || 'queue');
      })
      .catch(() => {
        setAuthToken(null);
        setUser(null);
      })
      .finally(() => setAuthChecking(false));
  }, []);

  const loadRoleData = useCallback(async () => {
    if (!user) return;
    try {
      if (user.role === 'DEO') {
        const res = await api.getRoleDeo('ALL');
        setRoleData(res);
      } else if (user.role === 'BUYER') {
        const res = await api.getRoleBuyer();
        setRoleData(res);
      } else if (user.role === 'MRPC') {
        const [res, ai] = await Promise.all([api.getRoleMrpc(), api.getAgentInterventions()]);
        setRoleData(res);
        setInterventionsData(ai);
      } else if (user.role === 'LOGISTICS_MGR') {
        const res = await api.getRoleLogistics();
        setRoleData(res);
      } else if (user.role === 'SC_HEAD') {
        const [res, ai] = await Promise.all([api.getRoleScHead(), api.getAgentInterventions()]);
        setRoleData(res);
        setInterventionsData(ai);
      } else if (user.role === 'PLANT_HEAD') {
        const [res, ai] = await Promise.all([
          api.getRolePlantHead(plantDays),
          api.getAgentInterventions(),
        ]);
        setRoleData(res);
        setInterventionsData(ai);
      }
    } catch (err) {
      if (err.status === 401) {
        setAuthToken(null);
        setUser(null);
      }
    }
  }, [user, plantDays]);

  useEffect(() => {
    loadRoleData();
  }, [loadRoleData]);

  useEffect(() => {
    if (!user) return;
    const id = setInterval(() => loadRoleData(), 15000);
    return () => clearInterval(id);
  }, [user, loadRoleData]);

  const handleAuthenticated = (token, userObj) => {
    setAuthToken(token);
    setRoleData(null);
    setInterventionsData(null);
    setSimToast(null);
    setUser(userObj);
    setActiveTab(ROLE_NAV[userObj.role]?.[0]?.id || 'queue');
  };

  const handleSignOut = () => {
    setAuthToken(null);
    setUser(null);
    setRoleData(null);
    setInterventionsData(null);
    setConnectorOpen(false);
    setDrilldown({ open: false, data: null, loading: false });
    setSimToast(null);
  };

  const handleSimulate15m = async () => {
    setSimBusy(true);
    setSimToast(null);
    try {
      const res = await api.advanceClock(15);
      const count = res.events?.length || 0;
      const summary =
        count > 0
          ? `Clock +15m: ${res.events.map((e) => `${e.asn_number} → ${e.event.replaceAll('_', ' ').toLowerCase()}`).join(' · ')}`
          : 'Clock +15m applied to open escalations.';
      setSimToast(summary);
      await loadRoleData();
    } catch (err) {
      setSimToast(err.message);
    } finally {
      setSimBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setResetBusy(true);
    setSimToast(null);
    try {
      const res = await api.resetDemoSandbox();
      setSimToast(res.message || 'Demo sandbox reset.');
      await loadRoleData();
    } catch (err) {
      setSimToast(err.message);
    } finally {
      setResetBusy(false);
    }
  };

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  if (authChecking) {
    return (
      <div
        className="mono-num flex h-screen w-screen items-center justify-center text-[12px] uppercase tracking-[0.08em]"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-muted)' }}
      >
        Initializing GateFlow…
      </div>
    );
  }

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <LoginPage
          onAuthenticated={handleAuthenticated}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      </MotionConfig>
    );
  }

  const navItems = ROLE_NAV[user.role] || [];
  const currentMeta = navItems.find((n) => n.id === activeTab) || navItems[0] || { label: 'Workspace' };

  const getBadgeCount = (tabId) => {
    if (!roleData) return 0;
    if (user.role === 'BUYER') {
      if (tabId === 'decisions') return roleData.my_decisions?.length || 0;
      if (tabId === 'cleanup') return (roleData.cleanup_debt || []).filter((d) => d.status === 'OPEN').length;
      if (tabId === 'inbox') return (roleData.inbox || []).filter((m) => !m.is_read).length;
    }
    if (user.role === 'MRPC') {
      if (tabId === 'escalated') return roleData.escalated_decisions?.length || 0;
      if (tabId === 'radar') return roleData.line_stop_radar?.length || 0;
      if (tabId === 'team_routing') return (roleData.master_data_gaps_count || 0) + (roleData.active_leave_delegations || 0);
      if (tabId === 'interventions') return roleData.agent_interventions_count || 0;
    }
    if (user.role === 'SC_HEAD') {
      if (tabId === 'final') return roleData.final_escalations?.length || 0;
      if (tabId === 'interventions') return roleData.agent_interventions_count || 0;
    }
    if (user.role === 'PLANT_HEAD' && tabId === 'interventions') {
      return roleData.agent_interventions_count || 0;
    }
    if ((user.role === 'DEO' || user.role === 'LOGISTICS_MGR') && tabId === 'inbox') {
      return (roleData.inbox || []).filter((m) => !m.is_read).length;
    }
    return 0;
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="gf-ambient-workspace flex h-screen w-screen overflow-hidden">
        {/* Compact 240px Fixed Obsidian Command Rail */}
        <aside className="gf-sidebar flex w-[240px] shrink-0 flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between border-b px-4" style={{ borderColor: 'var(--hairline)' }}>
            <div className="flex items-center gap-2.5">
              <span
                className="mono-num flex h-6 w-6 items-center justify-center rounded-[3px] border text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--hairline-strong)',
                  color: 'var(--bronze-bright)',
                }}
              >
                G
              </span>
              <span className="display-title text-[15px] font-semibold tracking-[0.04em]" style={{ color: 'var(--text-primary)' }}>
                GATEFLOW
              </span>
            </div>
            <span className="mono-num text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--bronze)' }}>
              {user.plant_code || 'PLANT_01'}
            </span>
          </div>

          <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-4">
            <div className="mono-num px-2.5 pb-2 text-[10px] font-medium uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>
              {ROLE_LABELS[user.role] || user.role}
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = !item.actionOnly && activeTab === item.id;
              const badge = getBadgeCount(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.actionOnly && item.id === 'connector') {
                      setConnectorOpen(true);
                    } else {
                      setActiveTab(item.id);
                    }
                  }}
                  style={{ color: active ? 'var(--text-primary)' : 'var(--text-muted)' }}
                  className="relative flex h-9 w-full items-center justify-between rounded-[4px] px-2.5 text-[12.5px] font-medium transition-colors hover:text-[var(--text-primary)] active:scale-[0.99]"
                >
                  {active && (
                    <motion.span
                      layoutId="atelier-nav-pill"
                      transition={SPRING_UI}
                      className="absolute inset-0 rounded-[4px] border"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--hairline-strong)',
                      }}
                    />
                  )}
                  <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                    <Icon
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: active ? 'var(--bronze-bright)' : 'inherit', opacity: active ? 1 : 0.72 }}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {badge > 0 && (
                    <span className="mono-num pill-err relative z-10 ml-2 rounded-[3px] px-1.5 py-[1px] text-[10px] font-semibold leading-tight">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Bottom Profile + Theme + Sign Out */}
          <div className="space-y-2 border-t p-3" style={{ borderColor: 'var(--hairline)' }}>
            <div className="gf-subcard flex flex-col gap-0.5 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {user.full_name}
                </span>
                <span className="mono-num rounded-[3px] border px-1.5 py-[1px] text-[9.5px] font-medium whitespace-nowrap" style={{ borderColor: 'var(--hairline)', color: 'var(--bronze-bright)' }}>
                  {user.purch_group || user.role}
                </span>
              </div>
              <span className="mono-num truncate text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                {user.email}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleTheme}
                className="gf-btn-secondary !h-8 flex-1 !px-2 !text-[11px]"
              >
                {theme === 'dark' ? <Sun className="h-3 w-3" /> : <Moon className="h-3 w-3" />}
                <span>{theme === 'dark' ? 'Alabaster' : 'Obsidian'}</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="gf-btn-secondary !h-8 !px-2.5 !text-[11px]"
              >
                <LogOut className="h-3 w-3" />
                <span>Exit</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Main Command Shell */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Fixed Executive Top Command Bar */}
          <header
            className="flex h-14 shrink-0 flex-wrap items-center justify-between gap-3 border-b px-6"
            style={{ backgroundColor: 'var(--bg-canvas-deep)', borderColor: 'var(--hairline)' }}
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <span className="display-title text-[14px] font-semibold tracking-[0.04em]" style={{ color: 'var(--text-primary)' }}>
                    {currentMeta.label}
                  </span>
                  <span className="mono-num hidden rounded-[3px] border px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] xl:inline-flex xl:items-center xl:gap-1.5" style={{ borderColor: 'var(--ok-border)', color: 'var(--ok-text)', backgroundColor: 'var(--ok-bg)' }}>
                    <span className="pulse-live h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--ok-bright)' }} />
                    FAILSAFE ACTIVE • T+45m
                  </span>
                </div>
                <div className="mono-num truncate text-[10px] uppercase tracking-[0.07em]" style={{ color: 'var(--text-muted)' }}>
                  GF-45M • AUTONOMOUS ESCALATION ENGINE • {user.plant_code || 'PLANT_01'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="mono-num hidden text-[11px] sm:inline" style={{ color: 'var(--text-secondary)' }}>
                {utcNow}
              </span>
              <button
                type="button"
                disabled={simBusy}
                onClick={handleSimulate15m}
                className="gf-btn-primary !h-8 !px-3 !text-[10.5px]"
              >
                <Clock className="h-3 w-3" />
                <span>{simBusy ? 'Advancing…' : 'Simulate +15m'}</span>
              </button>
              <button
                type="button"
                disabled={resetBusy}
                onClick={handleResetDemo}
                className="gf-btn-secondary !h-8 hidden !px-2.5 !text-[11px] md:inline-flex"
              >
                <RotateCcw className={`h-3 w-3 ${resetBusy ? 'animate-spin' : ''}`} />
                <span>Reset Demo Data</span>
              </button>
              <span
                className="mono-num hidden rounded-[3px] border px-2.5 py-1 text-[10.5px] font-medium uppercase tracking-[0.05em] lg:inline-flex"
                style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
              >
                {user.full_name} [{ROLE_LABELS[user.role] || user.role}]
              </span>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto p-6">
            <div className="mx-auto flex max-w-[1360px] flex-col gap-5">
              {simToast && (
                <div className="pill-warn rounded-[4px] px-4 py-2.5 text-[12.5px] font-medium">
                  {simToast}
                </div>
              )}

              {activeTab === 'analytics' ? (
                <ScopedAnalyticsView user={user} onOpenDrilldown={openDrilldown} />
              ) : activeTab === 'interventions' && (user.role === 'MRPC' || user.role === 'SC_HEAD' || user.role === 'PLANT_HEAD') ? (
                <AgentInterventionsView data={interventionsData} />
              ) : activeTab === 'team_routing' && user.role === 'MRPC' ? (
                <TeamRoutingView buyers={roleData?.buyers || []} onMutated={loadRoleData} />
              ) : user.role === 'DEO' ? (
                <DeoWorkspace data={roleData} tab={activeTab} onRefresh={loadRoleData} />
              ) : user.role === 'BUYER' ? (
                <BuyerWorkspace data={roleData} tab={activeTab} onRefresh={loadRoleData} onOpenDrilldown={openDrilldown} />
              ) : user.role === 'MRPC' ? (
                <MrpcWorkspace data={roleData} tab={activeTab} onRefresh={loadRoleData} onOpenDrilldown={openDrilldown} />
              ) : user.role === 'LOGISTICS_MGR' ? (
                <LogisticsWorkspace data={roleData} tab={activeTab} onRefresh={loadRoleData} onOpenDrilldown={openDrilldown} />
              ) : user.role === 'SC_HEAD' ? (
                <ScHeadWorkspace
                  data={roleData}
                  tab={activeTab}
                  onRefresh={loadRoleData}
                  onOpenConnector={() => setConnectorOpen(true)}
                  onOpenDrilldown={openDrilldown}
                />
              ) : user.role === 'PLANT_HEAD' ? (
                <PlantHeadWorkspace
                  data={roleData}
                  tab={activeTab}
                  days={plantDays}
                  onChangeDays={setPlantDays}
                  onOpenDrilldown={openDrilldown}
                />
              ) : null}
            </div>
          </main>
        </div>

        <KpiDrilldownDrawer
          isOpen={drilldown.open}
          data={drilldown.data}
          loading={drilldown.loading}
          onClose={() => setDrilldown((d) => ({ ...d, open: false }))}
        />

        {user.role === 'SC_HEAD' && (
          <ERPConnectorDrawer
            isOpen={connectorOpen}
            onClose={() => setConnectorOpen(false)}
            onDataMutated={loadRoleData}
          />
        )}
      </div>
    </MotionConfig>
  );
}

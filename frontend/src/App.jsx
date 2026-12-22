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
  DEO: 'Data Entry Operator',
  BUYER: 'Buyer',
  MRPC: 'MRP Controller',
  LOGISTICS_MGR: 'Logistics Control Mgr',
  SC_HEAD: 'Supply Chain Head',
  PLANT_HEAD: 'Plant Head',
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
  const [simToast, setSimToast] = useState(null);

  const openDrilldown = useCallback(async (kpiType, scope = null) => {
    setDrilldown({ open: true, data: null, loading: true });
    try {
      const res = await api.getDrilldown(kpiType, scope);
      setDrilldown({ open: true, data: res, loading: false });
    } catch {
      setDrilldown({ open: true, data: { title: 'Unavailable', items: [] }, loading: false });
    }
  }, []);

  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('gateflow-theme');
      return saved === 'dark' || saved === 'light' ? saved : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('gateflow-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  // Restore session on boot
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

  // Live 15s sync to match backend escalation ticker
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

  const toggleTheme = () => setTheme((t) => (t === 'light' ? 'dark' : 'light'));

  if (authChecking) {
    return (
      <div
        className="flex h-screen w-screen items-center justify-center text-[13px]"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-muted)' }}
      >
        Loading GateFlow…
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
        {/* Frosted Role-Isolated Sidebar */}
        <aside className="gf-sidebar flex w-[252px] shrink-0 flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between border-b px-4" style={{ borderColor: 'var(--hairline)' }}>
            <div className="flex items-center gap-2">
              <span
                className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[11px] font-bold text-white"
                style={{
                  background: 'linear-gradient(180deg, #1E8FFF 0%, #0066CC 100%)',
                  boxShadow: '0 2px 6px rgba(0, 113, 227, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.35)',
                }}
              >
                G
              </span>
              <span className="display-title text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                GateFlow
              </span>
              <span className="pill-neutral rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-semibold">
                {user.plant_code}
              </span>
            </div>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
            <div className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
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
                  style={{ color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                  className="relative flex h-9 w-full items-center justify-between rounded-[9px] px-3 text-[13px] font-medium transition-colors active:scale-[0.98]"
                >
                  {active && (
                    <motion.span
                      layoutId="rbac-nav-pill"
                      transition={SPRING_UI}
                      className="absolute inset-0 rounded-[9px]"
                      style={{ backgroundColor: 'var(--bg-surface)', boxShadow: 'var(--card-shadow-sm)' }}
                    />
                  )}
                  <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" style={{ opacity: active ? 1 : 0.72 }} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {badge > 0 && (
                    <span className="mono-num pill-err relative z-10 ml-2 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold leading-none">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Bottom User Profile Footer + Theme + Sign Out */}
          <div className="space-y-2 border-t p-3" style={{ borderColor: 'var(--hairline)' }}>
            <div className="gf-subcard flex flex-col gap-0.5 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {user.full_name}
                </span>
                <span className="pill-neutral rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap">
                  {user.purch_group || user.role}
                </span>
              </div>
              <span className="truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {user.email}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleTheme}
                className="gf-btn-secondary !h-8 flex-1 !px-2 !text-[12px]"
              >
                {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
                <span>{theme === 'light' ? 'Pro Dark' : 'Light'}</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="gf-btn-secondary !h-8 !px-2.5 !text-[12px]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Main Role Workspace */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <main className="flex-1 overflow-y-auto p-6">
            <div className="mx-auto flex max-w-[1320px] flex-col gap-5">
              <header className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="display-title text-[26px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {currentMeta.label}
                  </h1>
                  <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                    {ROLE_LABELS[user.role]}
                    {user.purch_group ? ` · ${user.purch_group}` : ''} · 45-minute escalation ladder active
                  </p>
                </div>

                {/* Unobtrusive muted macOS demo clock pill */}
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={handleSimulate15m}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.97] disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    boxShadow: 'var(--card-shadow-sm)',
                  }}
                >
                  <Clock className="h-3.5 w-3.5" style={{ color: 'var(--apple-blue)' }} />
                  <span>{simBusy ? 'Advancing…' : 'Simulate +15m'}</span>
                </button>
              </header>

              {simToast && (
                <div className="gf-card pill-warn px-4 py-3 text-[13px] font-medium">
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

        {/* ERP Connector Drawer strictly scoped to SC_HEAD */}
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

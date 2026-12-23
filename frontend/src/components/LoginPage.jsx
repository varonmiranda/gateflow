import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Moon, Sun, ArrowRight, ArrowUpRight, RotateCcw, CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import { SPRING_UI, STAGGER_CONTAINER, STAGGER_ITEM } from './MotionPrimitives';

const QUICK_ROLES = [
  { label: 'DEO', sub: 'Gate Queue', tier: 'DOCK', email: 'deo@plant.local' },
  { label: 'Buyer (PG-02)', sub: 'Tier 1 · 0–15m', tier: 'T1', email: 'buyer@plant.local' },
  { label: 'MRP Controller', sub: 'Tier 2 · 15–30m', tier: 'T2', email: 'mrpc@plant.local' },
  { label: 'Logistics Mgr', sub: 'Yard & Detention', tier: 'YARD', email: 'logistics@plant.local' },
  { label: 'Supply Chain Head', sub: 'Tier 3 · 30–45m', tier: 'T3', email: 'schead@plant.local' },
  { label: 'Plant Head', sub: 'Executive KPIs', tier: 'EXEC', email: 'planthead@plant.local' },
];

const TIMELINE_TIERS = [
  { time: 'T+0m', label: 'Buyer', note: 'Owner resolution' },
  { time: 'T+15m', label: 'MRPC', note: 'Controller review' },
  { time: 'T+30m', label: 'SC Head', note: 'Executive override' },
  { time: 'T+45m', label: 'Agent', note: 'Auto-failsafe' },
];

export function LoginPage({ onAuthenticated, theme, onToggleTheme }) {
  const [email, setEmail] = useState('deo@plant.local');
  const [password, setPassword] = useState('gateflow123');
  const [busy, setBusy] = useState(false);
  const [busyEmail, setBusyEmail] = useState(null);
  const [error, setError] = useState('');
  const [demoSandbox, setDemoSandbox] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [toast, setToast] = useState('');
  const [activeTier, setActiveTier] = useState(0);

  useEffect(() => {
    api
      .getHealth()
      .then((h) => setDemoSandbox(Boolean(h?.demo_sandbox)))
      .catch(() => setDemoSandbox(false));
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      setActiveTier((t) => (t + 1) % TIMELINE_TIERS.length);
    }, 1800);
    return () => clearInterval(id);
  }, []);

  const handleResetDemo = async () => {
    setResetting(true);
    setToast('');
    setError('');
    try {
      const res = await api.resetDemoSandbox();
      setToast(res.message || 'Demo data reset successfully.');
    } catch (err) {
      setError(err.message || 'Unable to reset demo data.');
    } finally {
      setResetting(false);
    }
  };

  const doSignIn = async (targetEmail, targetPw) => {
    setBusy(true);
    setBusyEmail(targetEmail);
    setError('');
    try {
      const res = await api.login(targetEmail, targetPw);
      onAuthenticated(res.access_token, res.user);
    } catch (err) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setBusy(false);
      setBusyEmail(null);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    doSignIn(email, password);
  };

  return (
    <div className="gf-login-canvas relative flex min-h-screen w-screen flex-col lg:flex-row">
      {/* Top-right subtle theme toggle */}
      <button
        type="button"
        onClick={onToggleTheme}
        className="gf-btn-secondary !h-8 fixed right-6 top-5 z-30 !px-3 !text-[11.5px]"
      >
        {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        <span>{theme === 'dark' ? 'Alabaster' : 'Obsidian'}</span>
      </button>

      {/* LEFT 55% — Architectural Atelier Display Column */}
      <section
        className="relative flex flex-1 flex-col justify-between overflow-hidden border-b px-8 py-12 sm:px-14 lg:w-[55%] lg:flex-none lg:border-b-0 lg:border-r lg:px-16 lg:py-14"
        style={{ borderColor: 'var(--hairline)' }}
      >
        {/* Fine 1px dot grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              theme === 'dark'
                ? 'radial-gradient(rgba(194, 164, 120, 0.22) 1px, transparent 1px)'
                : 'radial-gradient(rgba(30, 27, 30, 0.14) 1px, transparent 1px)',
            backgroundSize: '26px 26px',
            maskImage: 'radial-gradient(ellipse 85% 80% at 35% 42%, #000 30%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse 85% 80% at 35% 42%, #000 30%, transparent 100%)',
          }}
        />

        {/* Technical eyebrow status badge */}
        <div className="relative z-10 flex flex-wrap items-center gap-3">
          <span
            className="mono-num inline-flex items-center gap-2 rounded-[3px] border px-2.5 py-1 text-[10.5px] font-medium uppercase tracking-[0.08em]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--hairline-strong)',
              color: 'var(--bronze-bright)',
            }}
          >
            <span className="pulse-live h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--gold)' }} />
            SAP ECC S/4 • SHADOW MODE
          </span>
          <span className="mono-num text-[10.5px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>
            PLANT_01 • GF-45M
          </span>
        </div>

        {/* Center editorial focal moment */}
        <div className="relative z-10 my-12 max-w-[560px] lg:my-0">
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING_UI}
            className="display-title text-[44px] font-semibold tracking-[-0.035em] sm:text-[56px]"
            style={{ color: 'var(--text-primary)' }}
          >
            GateFlow<span style={{ color: 'var(--bronze)' }}>.</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...SPRING_UI, delay: 0.06 }}
            className="mt-4 max-w-[480px] text-[17px] leading-[1.55]"
            style={{ color: 'var(--text-secondary)' }}
          >
            Supply Chain Decision Engine — 45-minute autonomous failsafe for inbound factory gates.
          </motion.p>

          {/* Animated horizontal 4-tier escalation timeline */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...SPRING_UI, delay: 0.12 }}
            className="mt-10 rounded-[6px] border p-5"
            style={{
              backgroundColor: theme === 'dark' ? 'rgba(29, 25, 29, 0.72)' : 'rgba(255, 255, 255, 0.84)',
              borderColor: 'var(--hairline)',
            }}
          >
            <div className="mono-num mb-4 flex items-center justify-between text-[10.5px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>
              <span>Autonomous Escalation Protocol</span>
              <span style={{ color: 'var(--bronze-bright)' }}>45m Failsafe Active</span>
            </div>
            <div className="relative grid grid-cols-4 gap-2">
              <div
                aria-hidden="true"
                className="absolute left-3 right-3 top-[11px] h-px"
                style={{ backgroundColor: 'var(--hairline)' }}
              />
              {TIMELINE_TIERS.map((step, idx) => {
                const isActive = idx === activeTier;
                const isPassed = idx < activeTier;
                return (
                  <div key={step.time} className="relative flex flex-col items-start">
                    <div
                      className="relative z-10 flex h-[22px] items-center justify-center rounded-[3px] border px-1.5 transition-colors duration-300"
                      style={{
                        backgroundColor: isActive ? 'var(--btn-primary-bg)' : 'var(--bg-subtle)',
                        borderColor: isActive ? 'var(--bronze-bright)' : isPassed ? 'var(--ok-border)' : 'var(--hairline)',
                      }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full transition-colors duration-300"
                        style={{
                          backgroundColor: isActive ? 'var(--gold)' : isPassed ? 'var(--ok-bright)' : 'var(--text-muted)',
                        }}
                      />
                    </div>
                    <span
                      className="mono-num mt-2.5 text-[11px] font-semibold"
                      style={{ color: isActive ? 'var(--bronze-bright)' : 'var(--text-primary)' }}
                    >
                      {step.time}
                    </span>
                    <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {step.label}
                    </span>
                    <span className="mt-0.5 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      {step.note}
                    </span>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </div>

        {/* Bottom specification row */}
        <div className="mono-num relative z-10 flex flex-wrap items-center gap-x-6 gap-y-2 text-[10.5px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
          <span>6 RBAC Workspaces</span>
          <span>ERP-Agnostic Adapters</span>
          <span>Live Regression Engine</span>
        </div>
      </section>

      {/* RIGHT 45% — Translucent Warm Obsidian Sign-In & Role Selector */}
      <section className="relative flex flex-1 items-center justify-center px-6 py-12 sm:px-10 lg:w-[45%] lg:flex-none">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING_UI}
          className="w-full max-w-[440px] rounded-[6px] border p-7 sm:p-8"
          style={{
            backgroundColor: theme === 'dark' ? 'rgba(29, 25, 29, 0.88)' : 'rgba(255, 255, 255, 0.94)',
            borderColor: 'var(--hairline-strong)',
          }}
        >
          <div className="mb-6">
            <div className="mono-num text-[10.5px] uppercase tracking-[0.08em]" style={{ color: 'var(--bronze)' }}>
              Authenticated Access
            </div>
            <h2 className="display-title mt-1 text-[22px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Enter Plant Atelier
            </h2>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && (
              <div className="pill-err rounded-[4px] px-3 py-2 text-[12px] font-medium">
                {error}
              </div>
            )}

            <label className="block space-y-1">
              <span className="mono-num text-[10.5px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                Work Email
              </span>
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@plant.local"
                className="gf-input w-full"
              />
            </label>

            <label className="block space-y-1">
              <span className="mono-num text-[10.5px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                Password
              </span>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="gf-input w-full"
              />
            </label>

            <button
              type="submit"
              disabled={busy}
              className="gf-btn-primary mt-1 !h-10 w-full"
            >
              <span>{busy && !busyEmail ? 'Signing in…' : 'Sign In'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>

          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1" style={{ backgroundColor: 'var(--hairline)' }} />
            <span className="mono-num text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-muted)' }}>
              Quick Role Selector
            </span>
            <div className="h-px flex-1" style={{ backgroundColor: 'var(--hairline)' }} />
          </div>

          <motion.div
            variants={STAGGER_CONTAINER}
            initial="hidden"
            animate="visible"
            className="grid grid-cols-2 gap-2.5"
          >
            {QUICK_ROLES.map((r) => {
              const loadingThis = busy && busyEmail === r.email;
              return (
                <motion.button
                  variants={STAGGER_ITEM}
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.985 }}
                  key={r.email}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEmail(r.email);
                    setPassword('gateflow123');
                    doSignIn(r.email, 'gateflow123');
                  }}
                  className="group flex flex-col items-start rounded-[4px] border px-3 py-2.5 text-left transition-colors duration-150 hover:border-[var(--hairline-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--hairline)',
                  }}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {loadingThis ? 'Entering…' : r.label}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" style={{ color: 'var(--bronze-bright)' }} />
                  </div>
                  <div className="mt-1 flex w-full items-center justify-between gap-1.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {r.sub}
                    </span>
                    <span className="mono-num rounded-[3px] border px-1.5 py-[1px] text-[9.5px] font-medium" style={{ borderColor: 'var(--hairline)', color: 'var(--bronze-bright)' }}>
                      {r.tier}
                    </span>
                  </div>
                </motion.button>
              );
            })}
          </motion.div>

          {demoSandbox && (
            <div className="mt-5 flex flex-col items-center gap-2 border-t pt-4" style={{ borderColor: 'var(--hairline)' }}>
              {toast && (
                <div className="pill-ok flex items-center gap-1.5 rounded-[3px] px-2.5 py-1 text-[11px] font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{toast}</span>
                </div>
              )}
              <button
                type="button"
                disabled={resetting}
                onClick={handleResetDemo}
                className="mono-num inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.05em] transition-colors hover:text-[var(--bronze-bright)] disabled:opacity-45"
                style={{ color: 'var(--text-muted)' }}
              >
                <RotateCcw className={`h-3 w-3 ${resetting ? 'animate-spin' : ''}`} />
                <span>{resetting ? 'Resetting…' : 'Reset Demo Data'}</span>
              </button>
            </div>
          )}

          <p className="mono-num mt-4 text-center text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            DEMO PASS: gateflow123 · PG-01 k.mehta · PG-03 d.nair
          </p>
        </motion.div>
      </section>
    </div>
  );
}

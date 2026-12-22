import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Moon, Sun, ArrowRight, ArrowUpRight, ShieldCheck, RotateCcw, CheckCircle2, Layers, Clock, Cpu } from 'lucide-react';
import { api } from '../api';
import { SPRING_UI, STAGGER_CONTAINER, STAGGER_ITEM } from './MotionPrimitives';

const QUICK_ROLES = [
  { label: 'DEO', sub: 'Gate Queue', tier: 'Dock', email: 'deo@plant.local' },
  { label: 'Buyer (PG-02)', sub: 'Tier 1 · 0–15m', tier: 'T1', email: 'buyer@plant.local' },
  { label: 'MRP Controller', sub: 'Tier 2 · 15–30m', tier: 'T2', email: 'mrpc@plant.local' },
  { label: 'Logistics Mgr', sub: 'Yard & Detention', tier: 'Yard', email: 'logistics@plant.local' },
  { label: 'Supply Chain Head', sub: 'Tier 3 · 30–45m', tier: 'T3', email: 'schead@plant.local' },
  { label: 'Plant Head', sub: 'Executive KPIs', tier: 'Exec', email: 'planthead@plant.local' },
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

  useEffect(() => {
    api
      .getHealth()
      .then((h) => setDemoSandbox(Boolean(h?.demo_sandbox)))
      .catch(() => setDemoSandbox(false));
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

  const cardBg =
    theme === 'dark' ? 'rgba(20, 21, 26, 0.78)' : 'rgba(255, 255, 255, 0.8)';

  return (
    <div className="gf-login-canvas relative flex min-h-screen w-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      {/* Subtle precision grid texture */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          backgroundImage:
            theme === 'dark'
              ? 'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)'
              : 'linear-gradient(to right, rgba(15,23,42,0.032) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,23,42,0.032) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse 75% 65% at 50% 45%, #000 35%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 75% 65% at 50% 45%, #000 35%, transparent 100%)',
        }}
      />

      {/* Top-right subtle theme toggle */}
      <button
        type="button"
        onClick={onToggleTheme}
        className="gf-btn-secondary !h-8 fixed right-5 top-5 z-20 !rounded-full !px-3.5 !text-[12px]"
      >
        {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
        <span>{theme === 'light' ? 'Pro Dark' : 'Light'}</span>
      </button>

      {/* Elevated eyebrow status bar */}
      <motion.div
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={SPRING_UI}
        className="relative z-10 mb-5 flex flex-wrap items-center justify-center gap-2"
      >
        <span className="pill-neutral inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium" style={{ backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}>
          <span className="pulse-live h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--ok-solid)' }} />
          Plant 01 · Live Sandbox
        </span>
        <span className="pill-neutral inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium" style={{ backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}>
          <Clock className="h-3 w-3" /> 45m Escalation Ladder
        </span>
      </motion.div>

      {/* Frosted glass sign-in card */}
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_UI}
        className="relative z-10 w-full max-w-[468px] rounded-[24px] p-8"
        style={{
          backgroundColor: cardBg,
          backdropFilter: 'blur(32px) saturate(190%)',
          WebkitBackdropFilter: 'blur(32px) saturate(190%)',
          boxShadow: 'var(--tip-shadow)',
        }}
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <div
            className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-[14px]"
            style={{
              background: 'linear-gradient(180deg, #1E8FFF 0%, #0066CC 100%)',
              color: '#FFFFFF',
              boxShadow: '0 6px 20px rgba(0, 113, 227, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.4)',
            }}
          >
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="display-title text-[28px] font-semibold tracking-[-0.03em]" style={{ color: 'var(--text-primary)' }}>
            GateFlow
          </h1>
          <p className="mt-1.5 max-w-[330px] text-[13.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Inbound supply chain decision engine with role-isolated workspaces and live escalation governance.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="pill-err rounded-[10px] px-3.5 py-2.5 text-[12.5px] font-medium">
              {error}
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Work email
            </span>
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@plant.local"
              className="gf-input !h-10 w-full !rounded-[10px]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Password
            </span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="gf-input !h-10 w-full !rounded-[10px]"
            />
          </label>

          <button
            type="submit"
            disabled={busy}
            className="gf-btn-primary !h-10 w-full !rounded-[10px]"
          >
            <span>{busy && !busyEmail ? 'Signing in…' : 'Sign In'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1" style={{ backgroundColor: 'var(--hairline-strong)' }} />
          <span className="text-[11px] font-medium uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
            Quick Demo Sign-In
          </span>
          <div className="h-px flex-1" style={{ backgroundColor: 'var(--hairline-strong)' }} />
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
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.97 }}
                key={r.email}
                type="button"
                disabled={busy}
                onClick={() => {
                  setEmail(r.email);
                  setPassword('gateflow123');
                  doSignIn(r.email, 'gateflow123');
                }}
                className="group flex flex-col items-start rounded-[12px] px-3.5 py-2.5 text-left transition-shadow duration-200 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  boxShadow: '0 0 0 1px var(--hairline), var(--card-highlight)',
                }}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {loadingThis ? 'Signing in…' : r.label}
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-all duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" style={{ color: 'var(--apple-blue)' }} />
                </div>
                <div className="mt-1 flex w-full items-center justify-between gap-2">
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {r.sub}
                  </span>
                  <span className="mono-num rounded-[5px] px-1.5 py-[1px] text-[9.5px] font-semibold" style={{ backgroundColor: 'var(--bg-segmented)', color: 'var(--text-secondary)' }}>
                    {r.tier}
                  </span>
                </div>
              </motion.button>
            );
          })}
        </motion.div>

        {demoSandbox && (
          <div className="mt-5 flex flex-col items-center gap-2">
            {toast && (
              <div className="pill-ok flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>{toast}</span>
              </div>
            )}
            <button
              type="button"
              disabled={resetting}
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium transition-opacity hover:opacity-100 disabled:opacity-45"
              style={{ color: 'var(--text-muted)', opacity: 0.85 }}
            >
              <RotateCcw className={`h-3 w-3 ${resetting ? 'animate-spin' : ''}`} />
              <span>{resetting ? 'Resetting demo data…' : 'Reset Demo Data'}</span>
            </button>
          </div>
        )}
      </motion.div>

      <div className="relative z-10 mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
        <span className="inline-flex items-center gap-1.5"><Layers className="h-3 w-3" /> 6 RBAC Workspaces</span>
        <span className="inline-flex items-center gap-1.5"><Cpu className="h-3 w-3" /> ERP-Agnostic Adapters</span>
        <span>Demo password: <span className="mono-num font-medium" style={{ color: 'var(--text-secondary)' }}>gateflow123</span></span>
      </div>
      <p className="relative z-10 mt-1 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Additional buyers: <span className="mono-num">k.mehta@plant.local</span> (PG-01) · <span className="mono-num">d.nair@plant.local</span> (PG-03)
      </p>
    </div>
  );
}

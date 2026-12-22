import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Moon, Sun, ArrowRight, ShieldCheck, RotateCcw, CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import { SPRING_UI } from './MotionPrimitives';

const QUICK_ROLES = [
  { label: 'DEO', sub: 'Gate Queue', email: 'deo@plant.local' },
  { label: 'Buyer (PG-02)', sub: 'Tier 1 · 0–15m', email: 'buyer@plant.local' },
  { label: 'MRP Controller', sub: 'Tier 2 · 15–30m', email: 'mrpc@plant.local' },
  { label: 'Logistics Mgr', sub: 'Yard & Detention', email: 'logistics@plant.local' },
  { label: 'Supply Chain Head', sub: 'Tier 3 · 30–45m', email: 'schead@plant.local' },
  { label: 'Plant Head', sub: 'Executive KPIs', email: 'planthead@plant.local' },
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
    theme === 'dark' ? 'rgba(28, 28, 30, 0.82)' : 'rgba(255, 255, 255, 0.82)';

  return (
    <div
      className="relative flex min-h-screen w-screen flex-col items-center justify-center px-4 py-10"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      {/* Top-right subtle theme toggle */}
      <button
        type="button"
        onClick={onToggleTheme}
        className="gf-btn-secondary !h-8 fixed right-5 top-5 !px-3 !text-[12px]"
      >
        {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
        <span>{theme === 'light' ? 'Pro Dark' : 'Light'}</span>
      </button>

      {/* Subtle ambient glow (pure restraint) */}
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_UI}
        className="w-full max-w-[440px] rounded-[24px] p-8"
        style={{
          backgroundColor: cardBg,
          backdropFilter: 'blur(28px) saturate(180%)',
          WebkitBackdropFilter: 'blur(28px) saturate(180%)',
          boxShadow: 'var(--tip-shadow)',
        }}
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <div
            className="mb-3 flex h-11 w-11 items-center justify-center rounded-[12px]"
            style={{ backgroundColor: 'var(--apple-blue)', color: '#FFFFFF' }}
          >
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="display-title text-[24px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            GateFlow
          </h1>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Sign in to your plant operations workspace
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
          <span className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            Quick Demo Sign-In
          </span>
          <div className="h-px flex-1" style={{ backgroundColor: 'var(--hairline-strong)' }} />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {QUICK_ROLES.map((r) => {
            const loadingThis = busy && busyEmail === r.email;
            return (
              <button
                key={r.email}
                type="button"
                disabled={busy}
                onClick={() => {
                  setEmail(r.email);
                  setPassword('gateflow123');
                  doSignIn(r.email, 'gateflow123');
                }}
                className="flex flex-col items-start rounded-[12px] px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)] active:scale-[0.97] disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  boxShadow: '0 0 0 1px var(--hairline)',
                }}
              >
                <span className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {loadingThis ? 'Signing in…' : r.label}
                </span>
                <span className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {r.sub}
                </span>
              </button>
            );
          })}
        </div>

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

      <p className="mt-5 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
        Demo password: <span className="mono-num font-medium">gateflow123</span> · Role-isolated RBAC enforced
        <br />
        Additional buyers: <span className="mono-num">k.mehta@plant.local</span> (PG-01) · <span className="mono-num">d.nair@plant.local</span> (PG-03)
      </p>
    </div>
  );
}

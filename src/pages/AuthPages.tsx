import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { formatAuthError, useAuth } from '../context/AuthContext';

const HERO_IMG = '/src/assets/images/sample_portrait_studio_1797955014469.jpg';

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function AuthShell({ children, title, subtitle }: { children: React.ReactNode; title: string; subtitle: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#E8EAEE] p-4 dark:bg-[#0E1015]">
      <div className="grid w-full max-w-5xl grid-cols-1 overflow-hidden rounded-3xl border border-[#DCE0E8] bg-white shadow-sm lg:grid-cols-2 dark:border-[#262B36] dark:bg-[#171A21]">
        {/* Visual Preview Panel */}
        <div className="relative hidden flex-col justify-between overflow-hidden bg-[#14171F] p-8 text-white lg:flex">
          <img
            src={HERO_IMG}
            alt="Studio calibration portrait"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#10131A]/95 via-[#10131A]/50 to-[#10131A]/40" />

          <div className="relative z-10 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#4F5CEB] text-white">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="18" height="18" rx="4" />
                <path d="M12 3v18" strokeOpacity="0.65" />
                <circle cx="8" cy="12" r="2" fill="currentColor" stroke="none" />
                <path d="M15 9l3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <span className="text-lg font-bold tracking-tight">DIES Studio</span>
          </div>

          <div className="relative z-10">
            <h2 className="text-2xl font-semibold leading-tight text-balance">
              Digital Image Enhancement System
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Server-side spatial filtering, CLAHE histogram equalization, edge detection, segmentation, and full-reference MSE, PSNR, and SSIM analysis in one workspace.
            </p>
            <div className="mt-6 flex items-center gap-2 text-xs text-slate-300">
              <ShieldCheck className="h-4 w-4 text-[#8B95F6]" />
              <span>Protected per-user history and saved presets</span>
            </div>
          </div>
        </div>

        {/* Form Column */}
        <div className="flex flex-col justify-center p-8 sm:p-10">
          <div className="mb-6 lg:hidden">
            <span className="text-lg font-bold tracking-tight text-[#14171F] dark:text-[#F1F3F7]">
              DIES Studio
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#14171F] dark:text-[#F1F3F7]">
            {title}
          </h1>
          <p className="mt-1.5 text-sm text-[#5C6370] dark:text-[#9CA3AF]">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}

export function Login() {
  const { signInWithGoogle, signInWithEmail, resetPassword } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleGoogle = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithGoogle();
      navigate('/studio', { replace: true });
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (resetMode) {
        await resetPassword(email);
        setNotice('Password reset instructions have been sent to your email.');
      } else {
        await signInWithEmail(email, password);
        navigate('/studio', { replace: true });
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title={resetMode ? 'Reset your password' : 'Sign in to DIES Studio'}
      subtitle={
        resetMode
          ? 'Enter your account email and we will send a recovery link.'
          : 'Access your image enhancement workspace, presets, and processing history.'
      }
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {!resetMode && (
        <>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogle()}
            className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[#DCE0E8] bg-white px-4 py-2.5 text-sm font-medium text-[#14171F] transition-colors hover:bg-[#F5F6F8] disabled:opacity-60 dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7] dark:hover:bg-[#262B36]"
          >
            <GoogleGlyph />
            Continue with Google
          </button>

          <div className="my-5 flex items-center gap-3 text-xs text-[#7A8291]">
            <div className="h-px flex-1 bg-[#E2E5EB] dark:bg-[#262B36]" />
            <span>or email sign-in</span>
            <div className="h-px flex-1 bg-[#E2E5EB] dark:bg-[#262B36]" />
          </div>
        </>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">
            Email address
          </label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@university.edu"
            className="w-full rounded-xl border border-[#DCE0E8] bg-[#F8F9FB] px-3.5 py-2.5 text-sm text-[#14171F] outline-none transition-colors focus:border-[#4F5CEB] focus:bg-white dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
          />
        </div>

        {!resetMode && (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">
                Password
              </label>
              <button
                type="button"
                onClick={() => {
                  setResetMode(true);
                  setError('');
                  setNotice('');
                }}
                className="text-xs font-medium text-[#4F5CEB] hover:underline"
              >
                Forgot password?
              </button>
            </div>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full rounded-xl border border-[#DCE0E8] bg-[#F8F9FB] px-3.5 py-2.5 text-sm text-[#14171F] outline-none transition-colors focus:border-[#4F5CEB] focus:bg-white dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#404CD6] disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : resetMode ? (
            <KeyRound className="h-4 w-4" />
          ) : (
            <ArrowRight className="h-4 w-4" />
          )}
          {resetMode ? 'Send reset link' : 'Sign in'}
        </button>
      </form>

      <div className="mt-5 text-center text-xs text-[#5C6370] dark:text-[#9CA3AF]">
        {resetMode ? (
          <button
            type="button"
            onClick={() => {
              setResetMode(false);
              setNotice('');
              setError('');
            }}
            className="font-medium text-[#4F5CEB] hover:underline"
          >
            Back to sign in
          </button>
        ) : (
          <>
            Need an account?{' '}
            <Link to="/register" className="font-medium text-[#4F5CEB] hover:underline">
              Create one
            </Link>
          </>
        )}
      </div>
    </AuthShell>
  );
}

export function Register() {
  const { signInWithGoogle, registerWithEmail } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGoogle = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithGoogle();
      navigate('/studio', { replace: true });
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await registerWithEmail(name, email, password);
      navigate('/studio', { replace: true });
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Create your workspace"
      subtitle="Start enhancing, analyzing, and exporting digital images with persistent history."
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      <button
        type="button"
        disabled={loading}
        onClick={() => void handleGoogle()}
        className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[#DCE0E8] bg-white px-4 py-2.5 text-sm font-medium text-[#14171F] transition-colors hover:bg-[#F5F6F8] disabled:opacity-60 dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7] dark:hover:bg-[#262B36]"
      >
        <GoogleGlyph />
        Sign up with Google
      </button>

      <div className="my-5 flex items-center gap-3 text-xs text-[#7A8291]">
        <div className="h-px flex-1 bg-[#E2E5EB] dark:bg-[#262B36]" />
        <span>or register with email</span>
        <div className="h-px flex-1 bg-[#E2E5EB] dark:bg-[#262B36]" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">
            Full name
          </label>
          <input
            type="text"
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alex Rivera"
            className="w-full rounded-xl border border-[#DCE0E8] bg-[#F8F9FB] px-3.5 py-2.5 text-sm text-[#14171F] outline-none focus:border-[#4F5CEB] focus:bg-white dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">
            Email address
          </label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@university.edu"
            className="w-full rounded-xl border border-[#DCE0E8] bg-[#F8F9FB] px-3.5 py-2.5 text-sm text-[#14171F] outline-none focus:border-[#4F5CEB] focus:bg-white dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">
            Password
          </label>
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 6 characters"
            className="w-full rounded-xl border border-[#DCE0E8] bg-[#F8F9FB] px-3.5 py-2.5 text-sm text-[#14171F] outline-none focus:border-[#4F5CEB] focus:bg-white dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#404CD6] disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
          Create account
        </button>
      </form>

      <p className="mt-5 text-center text-xs text-[#5C6370] dark:text-[#9CA3AF]">
        Already registered?{' '}
        <Link to="/login" className="font-medium text-[#4F5CEB] hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}

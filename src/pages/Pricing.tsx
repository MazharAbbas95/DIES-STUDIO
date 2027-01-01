import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Sparkles } from 'lucide-react';
import { PLAN_LIMITS, PRO_CHECKOUT_URL, PRO_PRICE_USD } from '../config/plans';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { joinProWaitlist } from '../services/firestoreService';

const ROWS: { label: string; free: string; pro: string }[] = [
  { label: 'All 12 processing modules', free: 'Included', pro: 'Included' },
  { label: 'Operations per day', free: String(PLAN_LIMITS.free.dailyOperations), pro: 'Unlimited' },
  { label: 'Max image size (editing)', free: `${PLAN_LIMITS.free.maxImageMb} MB`, pro: `${PLAN_LIMITS.pro.maxImageMb} MB` },
  { label: 'Batch processing', free: `Up to ${PLAN_LIMITS.free.batchMaxFiles} images`, pro: `Up to ${PLAN_LIMITS.pro.batchMaxFiles} images` },
  { label: 'Compression queue', free: `Up to ${PLAN_LIMITS.free.compressionMaxFiles} images`, pro: `Up to ${PLAN_LIMITS.pro.compressionMaxFiles} images` },
  { label: 'Processing history & metrics', free: 'Included', pro: 'Included' },
  { label: 'Priority processing', free: '—', pro: 'Planned' },
];

export function Pricing() {
  const { user, profile } = useAuth();
  const { plan } = useWorkspace();
  const [email, setEmail] = useState(profile?.email || user?.email || '');
  const [waitlistState, setWaitlistState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');
  const [waitlistError, setWaitlistError] = useState('');

  // Prefill Polar checkout with the signed-in user's email and stamp our uid
  // as reference_id (copied to subscription metadata) so the webhook can
  // match the payment to this account.
  const checkoutUrl = (() => {
    if (!PRO_CHECKOUT_URL) return '';
    try {
      const url = new URL(PRO_CHECKOUT_URL);
      const userEmail = profile?.email || user?.email;
      if (userEmail) url.searchParams.set('customer_email', userEmail);
      if (user?.uid) url.searchParams.set('reference_id', user.uid);
      return url.toString();
    } catch {
      return PRO_CHECKOUT_URL;
    }
  })();

  const submitWaitlist = async (e: React.FormEvent) => {    e.preventDefault();
    setWaitlistState('saving');
    try {
      await joinProWaitlist(email);
      setWaitlistState('done');
    } catch (err) {
      setWaitlistState('error');
      setWaitlistError(err instanceof Error ? err.message : 'Could not join the waitlist. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F5F9] text-[#14171F] dark:bg-[#0E1015] dark:text-[#F1F3F7]">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5">
        <Link to="/" className="font-bold tracking-tight">DIES Studio</Link>
        <nav className="flex items-center gap-2 text-sm font-medium" aria-label="Primary">
          <Link to="/" className="rounded-lg px-3 py-2 hover:bg-white/70 dark:hover:bg-white/10">Home</Link>
          {user ? (
            <Link to="/dashboard" className="rounded-lg bg-[#4F5CEB] px-4 py-2 text-white hover:bg-[#404CD6]">Dashboard</Link>
          ) : (
            <Link to="/register" className="rounded-lg bg-[#4F5CEB] px-4 py-2 text-white hover:bg-[#404CD6]">Try free</Link>
          )}
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-16">
        <h1 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">Simple pricing</h1>
        <p className="mx-auto mt-3 max-w-xl text-center text-sm text-[#5C6370] dark:text-[#9CA3AF]">
          Every module is free to use. Pro removes the daily limit and raises batch sizes.
          {PRO_CHECKOUT_URL ? '' : ' Checkout is coming soon — join the waitlist and we will email you at launch.'}
        </p>

        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <section className="rounded-2xl border border-[#DFE3EA] bg-white p-6 dark:border-[#262B36] dark:bg-[#171A21]" aria-label="Free plan">
            <h2 className="text-lg font-semibold">Free</h2>
            <p className="mt-2 text-3xl font-bold">$0</p>
            <p className="text-xs text-[#5C6370] dark:text-[#9CA3AF]">forever</p>
            {user && plan === 'free' && (
              <p className="mt-3 inline-block rounded-full bg-[#F0F2FD] px-3 py-1 text-xs font-semibold text-[#4F5CEB] dark:bg-[#4F5CEB]/15">Your current plan</p>
            )}
            <ul className="mt-5 space-y-2 text-sm">
              {ROWS.map((r) => (
                <li key={r.label} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#4F5CEB]" />
                  <span>{r.label}: <strong>{r.free}</strong></span>
                </li>
              ))}
            </ul>
            {!user && (
              <Link to="/register" className="mt-6 block rounded-xl border border-[#4F5CEB] px-4 py-2.5 text-center text-sm font-semibold text-[#4F5CEB] hover:bg-[#F0F2FD] dark:hover:bg-[#4F5CEB]/15">
                Create free account
              </Link>
            )}
          </section>

          <section className="rounded-2xl border-2 border-[#4F5CEB] bg-white p-6 dark:bg-[#171A21]" aria-label="Pro plan">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              Pro <Sparkles className="h-4 w-4 text-[#4F5CEB]" />
            </h2>
            <p className="mt-2 text-3xl font-bold">${PRO_PRICE_USD.toFixed(2)}</p>
            <p className="text-xs text-[#5C6370] dark:text-[#9CA3AF]">per month, cancel anytime</p>
            {user && plan === 'pro' && (
              <p className="mt-3 inline-block rounded-full bg-[#F0F2FD] px-3 py-1 text-xs font-semibold text-[#4F5CEB] dark:bg-[#4F5CEB]/15">Your current plan</p>
            )}
            <ul className="mt-5 space-y-2 text-sm">
              {ROWS.map((r) => (
                <li key={r.label} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#4F5CEB]" />
                  <span>{r.label}: <strong>{r.pro}</strong></span>
                </li>
              ))}
            </ul>

            {plan === 'pro' ? null : checkoutUrl ? (
              <a href={checkoutUrl} className="mt-6 block rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-[#404CD6]">
                Upgrade to Pro
              </a>
            ) : waitlistState === 'done' ? (
              <p className="mt-6 rounded-xl bg-[#F0F2FD] px-4 py-3 text-center text-sm font-medium text-[#4F5CEB] dark:bg-[#4F5CEB]/15">
                You are on the waitlist. We will email you when Pro launches.
              </p>
            ) : (
              <form onSubmit={submitWaitlist} className="mt-6 space-y-2">
                <label htmlFor="waitlist-email" className="text-xs font-medium text-[#5C6370] dark:text-[#9CA3AF]">
                  Checkout coming soon — join the Pro waitlist
                </label>
                <div className="flex gap-2">
                  <input
                    id="waitlist-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="min-w-0 flex-1 rounded-xl border border-[#DFE3EA] bg-transparent px-3 py-2.5 text-sm dark:border-[#262B36]"
                  />
                  <button
                    type="submit"
                    disabled={waitlistState === 'saving'}
                    className="shrink-0 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#404CD6] disabled:opacity-50"
                  >
                    {waitlistState === 'saving' ? 'Joining…' : 'Join waitlist'}
                  </button>
                </div>
                {waitlistState === 'error' && <p className="text-xs text-red-600">{waitlistError}</p>}
              </form>
            )}
          </section>
        </div>

        <p className="mt-8 text-center text-xs text-[#5C6370] dark:text-[#9CA3AF]">
          Secure checkout by Polar. Cancel anytime from your Polar customer portal.
        </p>
      </main>
    </div>
  );
}

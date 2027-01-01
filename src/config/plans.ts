export type PlanId = 'free' | 'pro';

export interface PlanLimits {
  dailyOperations: number | null; // null = unlimited
  maxImageMb: number;
  batchMaxFiles: number;
  compressionMaxFiles: number;
}

export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  free: { dailyOperations: 20, maxImageMb: 12, batchMaxFiles: 5, compressionMaxFiles: 5 },
  pro: { dailyOperations: null, maxImageMb: 12, batchMaxFiles: 12, compressionMaxFiles: 10 },
};

export const PRO_PRICE_USD = 4.99;

/** Payment-ready: set VITE_PRO_CHECKOUT_URL (e.g. Lemon Squeezy checkout)
 *  to enable the upgrade button. Empty = checkout coming soon + waitlist. */
export const PRO_CHECKOUT_URL: string = String(import.meta.env.VITE_PRO_CHECKOUT_URL || '').trim();

export function planOf(profile: { plan?: string } | null | undefined): PlanId {
  return profile?.plan === 'pro' ? 'pro' : 'free';
}

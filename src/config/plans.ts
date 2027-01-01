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

/** Polar checkout for DIES Studio Pro ($4.99/month). VITE_PRO_CHECKOUT_URL
 *  env overrides the default. Empty (env set to a blank override is not
 *  possible) would fall back to the waitlist UI on the pricing page. */
const DEFAULT_PRO_CHECKOUT_URL = 'https://buy.polar.sh/polar_cl_MMKKU7DiYOzkQxNV5BtjLcaoFZuSLPLWRpoPV0KAvcz';
export const PRO_CHECKOUT_URL: string = String(import.meta.env.VITE_PRO_CHECKOUT_URL || DEFAULT_PRO_CHECKOUT_URL).trim();

export function planOf(profile: { plan?: string } | null | undefined): PlanId {
  return profile?.plan === 'pro' ? 'pro' : 'free';
}

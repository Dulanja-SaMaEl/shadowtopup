import { Package, Product, UserRole } from '@/types/database';

export function calculatePackagePrice(pkg: Package, role?: UserRole | string | null): number {
  const normalizedRole = (role || '').toLowerCase();
  if ((normalizedRole === 'gold' || normalizedRole === 'admin') && pkg.gold_price && Number(pkg.gold_price) > 0) {
    return Number(pkg.gold_price);
  }
  if (normalizedRole === 'silver' && pkg.silver_price && Number(pkg.silver_price) > 0) {
    return Number(pkg.silver_price);
  }
  return Number(pkg.normal_price || (pkg as any).price || 0);
}

export function calculateProductPrice(product: Product, role?: UserRole | string | null): number {
  const normalizedRole = (role || '').toLowerCase();
  if ((normalizedRole === 'gold' || normalizedRole === 'admin') && product.gold_price && Number(product.gold_price) > 0) {
    return Number(product.gold_price);
  }
  if (normalizedRole === 'silver' && product.silver_price && Number(product.silver_price) > 0) {
    return Number(product.silver_price);
  }
  return Number(product.price);
}

export function formatCurrency(amount: number): string {
  return `LKR ${Number(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface PeakSaleInfo {
  peakPrice: number;
  savedAmount: number;
  percentOff: string;
}

/**
 * Display-only historical all-time peak reference prices for featured Membership packs
 * (Sep 2026 normal-tier launch peaks verified in live orders history).
 * Purely visual — never alters checkout or billing amounts.
 */
export function getMembershipPeakSale(
  pkg: { id?: string; package_name?: string; package_type?: string } | null | undefined,
  currentPrice: number
): PeakSaleInfo | null {
  if (!pkg || !Number.isFinite(currentPrice) || currentPrice <= 0) return null;

  const id = String(pkg.id || '');
  const name = String(pkg.package_name || '').toLowerCase();
  const type = String(pkg.package_type || '').toLowerCase();

  let peakPrice = 0;
  if (id === '11111111-1111-1111-1111-111111111009' || name.includes('lite')) {
    peakPrice = 155;
  } else if (
    id === '11111111-1111-1111-1111-111111111010' ||
    (name.includes('weekly') && !name.includes('lite')) ||
    (type === 'weekly_pass' && !name.includes('lite'))
  ) {
    peakPrice = 650;
  } else if (
    id === '11111111-1111-1111-1111-111111111011' ||
    name.includes('monthly') ||
    type === 'monthly_pass'
  ) {
    peakPrice = 3200;
  }

  if (peakPrice <= currentPrice) return null;

  const savedAmount = Math.round((peakPrice - currentPrice) * 100) / 100;
  const percentOff = ((savedAmount / peakPrice) * 100).toFixed(1);

  return {
    peakPrice,
    savedAmount,
    percentOff,
  };
}

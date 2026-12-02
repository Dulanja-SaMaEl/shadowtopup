'use client';

import { usePathname } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import SeasonalStorefrontShell from '@/components/SeasonalStorefrontShell';
import { CartProvider } from '@/context/CartContext';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdminRoute = pathname?.startsWith('/admin');

  if (isAdminRoute) {
    return (
      <CartProvider>
        <main className="min-h-screen bg-[#0a0814]">{children}</main>
      </CartProvider>
    );
  }

  return (
    <CartProvider>
      <SeasonalStorefrontShell />
      <Navbar />
      <main className="flex-1">{children}</main>
      <Footer />
    </CartProvider>
  );
}

import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Dukan Sathi AI - Admin',
  description: 'Super admin panel for Dukan Sathi AI platform',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

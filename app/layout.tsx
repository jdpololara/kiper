import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Kiper · Talleres contables',
  description: 'Portal de talleres de práctica contable: Costos II, Activos I y Activos II.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}

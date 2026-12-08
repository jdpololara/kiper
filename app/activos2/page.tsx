import Link from 'next/link';

export default function Taller() {
  return (
    <main>
      <h1>Activos II</h1>
      <p className="nota">Este taller todavía corre en PythonAnywhere. Se está portando a Next.js.</p>
      <Link href="/">← Volver al portal</Link>
    </main>
  );
}

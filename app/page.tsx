import Link from 'next/link';

// Portal de talleres (kiper.in/). Reemplaza a /portal de la app Flask. Por ahora solo enlaza a los talleres.
const TALLERES = [
  { ruta: '/costos', nombre: 'Costos II', desc: 'Estado de costos: procesos, pedidos, estándar y ABC por grupo colaborativo.' },
  { ruta: '/activos', nombre: 'Activos I', desc: 'Sistema contable: ventas, POS, caja, bancos, arqueo y conciliación bancaria.' },
  { ruta: '/activos2', nombre: 'Activos II', desc: 'Inventarios con kárdex, propiedad planta y equipo y cierre.' },
];

export default function Portal() {
  return (
    <main>
      <h1>Kiper · Portal de talleres</h1>
      <p className="nota">Versión en migración desde PythonAnywhere. Aún no hay inicio de sesión.</p>
      <div className="tarjetas">
        {TALLERES.map((t) => (
          <Link key={t.ruta} href={t.ruta} className="tarjeta">
            <h2>{t.nombre}</h2>
            <p>{t.desc}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}

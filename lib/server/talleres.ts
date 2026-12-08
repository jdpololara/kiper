/** Talleres que existen. ruta = donde está montado en kiper.in; schema = su base en Postgres. */
export type TallerBase = {
  id: string; nombre: string; ruta: string; tipo: string; desc: string;
  schema: 'costos' | 'activos1' | 'activos2'; campo_pw: 'password' | 'pw'; color: string;
  copia?: boolean; activo?: boolean; creado?: string;
};

export const BASE: TallerBase[] = [
  { id: 'costos', nombre: 'Costos II', ruta: '/costos/', tipo: 'costos', schema: 'costos', campo_pw: 'password', color: '#178a80',
    desc: 'Estado de costos: procesos, pedidos, estándar y ABC por Grupo Colaborativo.' },
  { id: 'activos1', nombre: 'Activos I', ruta: '/activos/', tipo: 'activos1', schema: 'activos1', campo_pw: 'pw', color: '#2f6fb0',
    desc: 'Sistema contable: ventas, POS, caja, bancos, arqueo y conciliación bancaria.' },
  { id: 'activos2', nombre: 'Activos II', ruta: '/activos2/', tipo: 'activos2', schema: 'activos2', campo_pw: 'pw', color: '#8a5a17',
    desc: 'Inventarios con kárdex, propiedad, planta y equipo y depreciación.' },
];

export const NOMBRE_TIPO: Record<string, string> = {
  costos: 'Costos (estado de costos)',
  activos1: 'Sistema contable (como Activos I)',
  activos2: 'Inventarios y activos fijos (como Activos II)',
};

// Los talleres copia (/t/<slug>/) del montador todavía no se portan: hoy no hay ninguno activo.
export const todos = (_incluirArchivados = false): TallerBase[] => BASE;
export const porId = (id: string) => todos(true).find((t) => t.id === id);

import { err } from '@/lib/server/http';

// Talleres copia (/t/<slug>/): se portan después; hoy no hay ninguno activo.
export async function POST() {
  return err('Crear, archivar o eliminar talleres nuevos todavía no está disponible en esta versión.', 501);
}

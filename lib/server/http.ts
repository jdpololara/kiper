/** Respuestas con la misma forma que las de Flask ({"error": ...} con su código). */
export const err = (mensaje: string, codigo = 400) => Response.json({ error: mensaje }, { status: codigo });
export const ok = (extra: Record<string, unknown> = {}) => Response.json({ ok: true, ...extra });

export async function cuerpo<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

/** Fecha y hora de Colombia como la guardaba la app Flask: "2026-12-08 17:30". */
export function ahora(conSegundos = false): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date()).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}${conSegundos ? ':' + p.second : ''}`;
}

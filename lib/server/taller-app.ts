/**
 * Enrutador mínimo con la forma de Flask para portar los talleres ruta por ruta:
 *   app.get('/api/empresas/<int:cid>', async (c) => ...)
 * - Una transacción por petición con search_path en el schema del taller. Como en Flask (que solo guarda con
 *   commit()), si la respuesta es un error (>= 400) se deshace todo lo escrito en esa petición.
 * - Sesión en cookie propia del taller (c.sesion), como la sesión de Flask.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { enTaller, type Taller } from './db';
import { borrarSesion, guardarSesion, leerSesion, type Sesion } from './sesion';
import { MAX_SUBIDA, firmarSubida, resolverSubidas } from './subidas';

export class HttpError extends Error {
  constructor(public status: number, public mensaje?: string) {
    super(mensaje ?? String(status));
  }
}
/** abort(404) de Flask. */
export function abort(status: number, mensaje?: string): never {
  throw new HttpError(status, mensaje);
}

export type Ctx = {
  req: Request;
  url: URL;
  ruta: string;
  params: Record<string, string>;
  args: URLSearchParams;
  sesion: Sesion;
  cache: Map<string, unknown>;
  /** request.endpoint: el nombre de la ruta que atiende la petición. */
  endpoint?: string;
  /** session.clear() */
  limpiarSesion(): void;
  /** request.get_json(force=True, silent=True) or {} */
  json<T = Record<string, unknown>>(): Promise<T>;
  form(): Promise<FormData>;
};

/** La petición en curso (como `g` / has_request_context() de Flask), para funciones que no reciben el Ctx. */
const peticion = new AsyncLocalStorage<Ctx>();
export const ctxActual = (): Ctx | undefined => peticion.getStore();

export type Manejador = (c: Ctx) => Promise<Response | unknown> | Response | unknown;
type Ruta = { metodo: string; re: RegExp; nombres: string[]; fn: Manejador; nombre?: string };

/** jsonify(...) con código opcional. */
export const json = (datos: unknown, status = 200, headers?: Record<string, string>) =>
  Response.json(datos, { status, headers });
export const error = (mensaje: string, status = 400) => json({ error: mensaje }, status);

class Deshacer extends Error {
  constructor(public resp: Response) {
    super('deshacer');
  }
}

export class TallerApp {
  rutas: Ruta[] = [];
  antes: ((c: Ctx) => Promise<Response | void>)[] = [];
  despues: ((c: Ctx, r: Response) => Promise<Response | void>)[] = [];

  /** opts.mensajes: textos de abort() sin mensaje (Activos usa los de werkzeug, como su errorhandler). */
  constructor(public opts: { schema: Taller; cookie: string; base: string; mensajes?: Record<number, string> }) {
    // Permiso para subir un archivo grande directo a Storage (lib/server/subidas.ts). Solo con sesión iniciada.
    this.post('/api/subida', async (c) => {
      if (!c.sesion.uid) return Response.json({ error: 'Inicie sesión de nuevo.' }, { status: 401 });
      const d = await c.json<{ nombre?: unknown; tam?: unknown }>();
      const tam = Number(d.tam || 0);
      if (!(tam > 0) || tam > MAX_SUBIDA) return Response.json({ error: 'El archivo pasa de 50 MB.' }, { status: 400 });
      return Response.json(await firmarSubida(String(d.nombre || 'archivo'), tam));
    }, 'subida_firmar');
  }
  private defecto(status: number) {
    return this.opts.mensajes?.[status] ?? (status === 404 ? 'No encontrado.' : status === 403 ? 'No tienes acceso.' : 'Error');
  }

  route(metodo: string, patron: string, fn: Manejador, nombre?: string) {
    const nombres: string[] = [];
    const re = new RegExp('^' + patron.replace(/<(?:(int|path):)?(\w+)>/g, (_, tipo, n) => {
      nombres.push(n);
      return tipo === 'int' ? '(\\d+)' : tipo === 'path' ? '(.+)' : '([^/]+)';
    }) + '$');
    // La misma ruta (método y patrón) registrada otra vez reemplaza la anterior. Un nombre puede servir varias rutas,
    // como un endpoint de Flask con varios @app.route.
    this.rutas = this.rutas.filter((r) => !(r.metodo === metodo && r.re.source === re.source));
    this.rutas.push({ metodo, re, nombres, fn, nombre });
  }
  /** app.view_functions[nombre]: la función actual de una ruta con nombre. */
  vista(nombre: string): Manejador | undefined {
    return this.rutas.find((r) => r.nombre === nombre)?.fn;
  }
  /** app.view_functions[nombre] = fn: cambia la función de todas las rutas con ese nombre y las deja donde estaban. */
  reemplazar(nombre: string, fn: (anterior: Manejador) => Manejador) {
    const rs = this.rutas.filter((x) => x.nombre === nombre);
    if (!rs.length) return;
    const nueva = fn(rs[0].fn);
    for (const r of rs) r.fn = nueva;
  }
  get = (p: string, fn: Manejador, n?: string) => this.route('GET', p, fn, n);
  post = (p: string, fn: Manejador, n?: string) => this.route('POST', p, fn, n);
  put = (p: string, fn: Manejador, n?: string) => this.route('PUT', p, fn, n);
  delete = (p: string, fn: Manejador, n?: string) => this.route('DELETE', p, fn, n);
  /** @app.before_request: si devuelve una respuesta, la ruta no se ejecuta. */
  beforeRequest(fn: (c: Ctx) => Promise<Response | void>) {
    this.antes.push(fn);
  }
  /** @app.after_request: se ejecuta con la respuesta, dentro de la misma transacción; puede devolver otra respuesta.
   *  Como en Flask, el último registrado corre primero. */
  afterRequest(fn: (c: Ctx, r: Response) => Promise<Response | void>) {
    this.despues.unshift(fn);
  }

  async handle(req: Request, ruta: string): Promise<Response> {
    const url = new URL(req.url);
    const candidatas = this.rutas.filter((r) => r.re.test(ruta));
    const r = candidatas.find((x) => x.metodo === req.method) ?? (req.method === 'HEAD' ? candidatas.find((x) => x.metodo === 'GET') : undefined);
    if (!r) {
      if (candidatas.length) return error('Método no permitido.', 405);
      return ruta.startsWith('/api/') ? error(this.defecto(404), 404) : new Response('No encontrado', { status: 404 });
    }
    const m = ruta.match(r.re)!;
    const params = Object.fromEntries(r.nombres.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
    const original = await leerSesion(this.opts.cookie);
    let cuerpoLeido: unknown;
    let formLeido: Promise<FormData> | undefined;
    const c: Ctx = {
      req, url, ruta, params, args: url.searchParams, sesion: { ...original }, cache: new Map(), endpoint: r.nombre,
      limpiarSesion() {
        for (const k of Object.keys(c.sesion)) delete c.sesion[k];
      },
      async json<T>() {
        if (cuerpoLeido === undefined) {
          try {
            cuerpoLeido = await req.json();
          } catch {
            cuerpoLeido = null;
          }
        }
        return (cuerpoLeido && typeof cuerpoLeido === 'object' ? cuerpoLeido : {}) as T;
      },
      form: () => (formLeido ??= req.formData().then(resolverSubidas)),
    };
    let resp: Response;
    try {
      resp = await peticion.run(c, () => enTaller(this.opts.schema, async () => {
        let out: unknown;
        for (const f of this.antes) {
          out = await f(c);
          if (out) break;
        }
        if (!out) out = await r.fn(c);
        let res = out instanceof Response ? out : json(out);
        if (res.status >= 400) throw new Deshacer(res);
        for (const f of this.despues) res = (await f(c, res)) || res;
        return res;
      }));
    } catch (e) {
      if (e instanceof Deshacer) resp = e.resp;
      else if (e instanceof HttpError) {
        resp = ruta.startsWith('/api/') || e.status !== 404
          ? error(e.mensaje ?? this.defecto(e.status), e.status)
          : new Response('No encontrado', { status: 404 });
      } else throw e;
    }
    if (JSON.stringify(c.sesion) !== JSON.stringify(original)) {
      if (Object.keys(c.sesion).length) await guardarSesion(this.opts.cookie, c.sesion, this.opts.base);
      else await borrarSesion(this.opts.cookie, this.opts.base);
    }
    return resp;
  }
}

import { activos2 } from '@/lib/activos';

/** Todo lo que está bajo /activos2/ (la página, la API y el pase del portal) pasa por el enrutador del taller. */
async function manejar(req: Request, ctx: RouteContext<'/activos2/[[...r]]'>) {
  const { r } = await ctx.params;
  return activos2.app.handle(req, '/' + (r ?? []).join('/'));
}
export { manejar as GET, manejar as POST, manejar as PUT, manejar as DELETE };

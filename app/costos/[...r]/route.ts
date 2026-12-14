import { app } from '@/lib/costos';

/** Todo lo que está bajo /costos/ (la API y el pase del portal) pasa por el enrutador del taller. */
async function manejar(req: Request, ctx: RouteContext<'/costos/[...r]'>) {
  const { r } = await ctx.params;
  return app.handle(req, '/' + r.join('/'));
}
export { manejar as GET, manejar as POST, manejar as PUT, manejar as DELETE };

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    // Temporal: los talleres aún no reciben el pase del portal; se quita al portar cada taller (fases 3 y 4).
    return [{ source: "/:taller(activos|activos2)/sso", destination: "/:taller", permanent: false }];
  },
  async rewrites() {
    return {
      // El portal (/) es por ahora la página de la app Flask, servida tal cual desde public/portal/.
      beforeFiles: [
        { source: "/", destination: "/portal/index.html" },
        // Costos: su página de siempre (JS sin framework) desde public/costos/; la API va por app/costos/[...r].
        { source: "/costos", destination: "/costos/index.html" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    // Temporal: los talleres aún no reciben el pase del portal; se quita al portar cada taller (fases 3 y 4).
    return [{ source: "/:taller(costos|activos|activos2)/sso", destination: "/:taller", permanent: false }];
  },
  async rewrites() {
    return {
      // El portal (/) es por ahora la página de la app Flask, servida tal cual desde public/portal/.
      beforeFiles: [{ source: "/", destination: "/portal/index.html" }],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;

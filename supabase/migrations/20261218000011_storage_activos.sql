-- Buckets privados para los archivos de Activos I y II: documentos de las empresas de taller (firmas_docs/),
-- adjuntos del correo interno (correo/) y el archivo de documentos (archivo/). Se leen y escriben solo desde el
-- servidor con la clave secreta; no tienen políticas públicas.
INSERT INTO storage.buckets (id, name, public) VALUES ('activos1', 'activos1', false) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('activos2', 'activos2', false) ON CONFLICT (id) DO NOTHING;

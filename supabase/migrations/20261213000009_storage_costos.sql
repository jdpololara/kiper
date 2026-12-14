-- Bucket privado para los archivos de Costos (logos e imágenes de las empresas). Se lee y escribe solo desde
-- el servidor con la clave secreta; no tiene políticas públicas.
INSERT INTO storage.buckets (id, name, public) VALUES ('costos', 'costos', false) ON CONFLICT (id) DO NOTHING;

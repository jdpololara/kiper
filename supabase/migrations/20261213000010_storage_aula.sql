-- Bucket privado para los archivos del Aula común (talleres, guías y entregas de los aprendices).
-- Se lee y escribe solo desde el servidor con la clave secreta; no tiene políticas públicas.
INSERT INTO storage.buckets (id, name, public) VALUES ('aula', 'aula', false) ON CONFLICT (id) DO NOTHING;

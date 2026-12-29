-- Bucket privado para las subidas grandes (lib/server/subidas.ts): el navegador sube ahí con un permiso firmado
-- de un solo uso y el servidor lo pasa al bucket del taller. Lo que quede sin usar lo borra el cron diario.
INSERT INTO storage.buckets (id, name, public, file_size_limit) VALUES ('subidas', 'subidas', false, 52428800) ON CONFLICT (id) DO NOTHING;

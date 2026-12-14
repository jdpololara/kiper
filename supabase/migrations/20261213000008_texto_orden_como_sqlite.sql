-- SQLite ordena el texto byte a byte; Supabase usa en_US.UTF-8 (ana < Ángela < Bruno). Para que las listas
-- (empresas, aprendices, usuarios) salgan en el mismo orden que en PythonAnywhere, todas las columnas de texto
-- de los schemas de los talleres usan la intercalación "C" (orden por bytes, igual que SQLite).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.table_schema, c.table_name, c.column_name
    FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
    WHERE c.table_schema IN ('costos', 'activos1', 'activos2', 'portal', 'aula', 'perfiles')
      AND c.data_type = 'text' AND coalesce(c.collation_name, '') <> 'C'
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ALTER COLUMN %I TYPE text COLLATE "C"', r.table_schema, r.table_name, r.column_name);
  END LOOP;
END $$;

-- Schema portal: generado por scripts/sqlite_a_postgres.py
CREATE SCHEMA IF NOT EXISTS portal;

CREATE TABLE portal.entradas (
  username text,
  taller text,
  cuando text
);
CREATE TABLE portal.tarjetas (
  id text,
  nombre text,
  descr text,
  color text,
  visible bigint DEFAULT 1,
  orden bigint DEFAULT 0,
  tipo text DEFAULT 'taller',
  url text,
  creado text,
  PRIMARY KEY (id)
);



REVOKE ALL ON SCHEMA portal FROM anon, authenticated;

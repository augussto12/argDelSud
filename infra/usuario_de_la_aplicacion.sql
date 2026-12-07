-- =====================================================
-- usuario_de_la_aplicacion.sql — El usuario con el que el sistema entra a la base
-- =====================================================
-- Crea (o actualiza) un usuario que puede leer, cargar y modificar, pero NO borrar:
-- sin DELETE, sin TRUNCATE y sin poder crear ni cambiar tablas. El sistema no lo necesita,
-- porque nada se borra: todo se da de baja o se anula. Si alguien llegara a robar esa
-- clave, no podría vaciar la base.
--
-- Los scripts de `database/` se siguen corriendo como `postgres` (el dueño de las tablas),
-- nunca con este usuario.
--
-- Uso, parado en la raíz del proyecto (la clave va entre comillas simples):
--
--   docker exec -i postgres-db psql -U postgres -d <base> \
--     -v usuario=club_app -v clave='una-clave-larga-al-azar' < infra/usuario_de_la_aplicacion.sql
--
-- Se puede correr más de una vez: vuelve a dejar los permisos como corresponde y cambia la clave.
-- Correrlo de nuevo después de cada script de `database/` que cree tablas no hace falta: las
-- tablas nuevas que cree `postgres` ya nacen con estos mismos permisos.
\set ON_ERROR_STOP on

SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'usuario', :'clave')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'usuario') \gexec
SELECT format('ALTER ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE', :'usuario', :'clave') \gexec

SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'usuario') \gexec
SELECT format('GRANT USAGE ON SCHEMA argentinos_del_sud TO %I', :'usuario') \gexec

-- Se le saca todo y se le da solo lo que usa
SELECT format('REVOKE ALL ON ALL TABLES IN SCHEMA argentinos_del_sud FROM %I', :'usuario') \gexec
SELECT format('REVOKE CREATE ON SCHEMA argentinos_del_sud FROM %I', :'usuario') \gexec
SELECT format('GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA argentinos_del_sud TO %I', :'usuario') \gexec
SELECT format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA argentinos_del_sud TO %I', :'usuario') \gexec
SELECT format('GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA argentinos_del_sud TO %I', :'usuario') \gexec
-- La auditoría es de solo agregado: ni siquiera se puede modificar un registro
SELECT format('REVOKE UPDATE ON argentinos_del_sud.audit_logs FROM %I', :'usuario') \gexec

-- Las tablas que se creen más adelante (con los scripts de database/) nacen con lo mismo
SELECT format('ALTER DEFAULT PRIVILEGES IN SCHEMA argentinos_del_sud GRANT SELECT, INSERT, UPDATE ON TABLES TO %I', :'usuario') \gexec
SELECT format('ALTER DEFAULT PRIVILEGES IN SCHEMA argentinos_del_sud GRANT USAGE, SELECT ON SEQUENCES TO %I', :'usuario') \gexec

-- Comprobación: no tiene que poder borrar en ninguna tabla
SELECT CASE WHEN count(*) = 0 THEN 'ok: sin permiso de borrado en ninguna tabla'
            ELSE 'ATENCIÓN: todavía puede borrar en ' || string_agg(table_name, ', ') END AS resultado
  FROM information_schema.table_privileges
 WHERE table_schema = 'argentinos_del_sud' AND grantee = :'usuario' AND privilege_type IN ('DELETE', 'TRUNCATE');

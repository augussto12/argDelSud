-- =====================================================
-- 20_importacion.sql — Socios sin documento cargado
-- =====================================================
-- Para la carga inicial desde las planillas del club: muchas filas no traen el documento del
-- chico, y eso no puede frenar la importación. Desde ahora un socio puede existir sin
-- documento (queda marcado como «falta documento» y se completa después).
--
--   · alumnos.dni deja de ser obligatorio. Sigue siendo único: no puede haber dos socios con
--     el mismo documento (varios sin documento sí).
--
-- La importación en sí no necesita tablas nuevas: crea socios, familias, inscripciones y,
-- si la planilla trae deuda anterior, un cargo «Saldo anterior» por socio (una cuota con
-- concepto 'otro').
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 19_compromisos.sql.
--
-- Es idempotente (se puede correr más de una vez) y no modifica datos existentes.

SET search_path TO argentinos_del_sud;

ALTER TABLE alumnos ALTER COLUMN dni DROP NOT NULL;

-- Un documento vacío se guarda como NULL, no como texto vacío (dos vacíos chocarían por la unicidad)
UPDATE alumnos SET dni = NULL WHERE btrim(dni) = '';

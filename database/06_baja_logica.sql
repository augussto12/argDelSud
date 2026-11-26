-- =====================================================
-- 06_baja_logica.sql — Baja lógica en pagos y horarios
-- =====================================================
-- Regla del sistema: NADA se borra físicamente. Todo se desactiva o se anula.
--
-- Este script agrega las columnas que faltaban para cumplirla en los dos lugares
-- donde la aplicación todavía hacía DELETE:
--   · pagos        → un pago mal cargado se ANULA (queda el registro, quién y cuándo)
--   · taller_dias  → al quitar un día de un taller la fila se DESACTIVA
--
-- ⚠️  Correr ANTES de deployar el backend nuevo: sin estas columnas el backend
--     no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente: se puede correr más de una vez sin problema.
-- No modifica ni borra ningún dato existente.

SET search_path TO argentinos_del_sud;

ALTER TABLE pagos ADD COLUMN IF NOT EXISTS anulado        BOOLEAN   NOT NULL DEFAULT FALSE;
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS anulado_at     TIMESTAMP;
ALTER TABLE pagos ADD COLUMN IF NOT EXISTS anulado_por_id INT REFERENCES usuarios(id);

ALTER TABLE taller_dias ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT TRUE;

-- =====================================================
-- 21_resguardos.sql — Resguardos que salieron de la revisión de seguridad
-- =====================================================
-- Tres cosas que hasta acá cuidaba solo la aplicación y ahora también cuida la base:
--
--   · Cerrar sesión de verdad: cada usuario guarda desde cuándo valen sus sesiones. Al cerrar
--     sesión (o cuando un administrador le reinicia los dos pasos) las sesiones abiertas antes
--     dejan de servir, aunque alguien se haya copiado el acceso.
--   · La auditoría no se toca: un registro de auditoría no se modifica ni se borra.
--   · Un pago anulado no se «des-anula»: si se anuló por error, se cobra de nuevo.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 20_importacion.sql: sin la columna
--     `usuarios.sesiones_desde` el backend no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez) y no cambia ningún dato.

SET search_path TO argentinos_del_sud;

-- ─── Sesiones ────────────────────────────────────────────────
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS sesiones_desde TIMESTAMP(6);

-- ─── La auditoría es de solo agregado ────────────────────────
CREATE OR REPLACE FUNCTION audit_logs_inmutables() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'El registro de auditoría no se modifica ni se borra.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_inmutables ON audit_logs;
CREATE TRIGGER trg_audit_logs_inmutables
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION audit_logs_inmutables();

-- ─── Un pago anulado queda anulado ───────────────────────────
CREATE OR REPLACE FUNCTION pagos_no_se_desanulan() RETURNS trigger AS $$
BEGIN
    IF OLD.anulado AND NOT NEW.anulado THEN
        RAISE EXCEPTION 'Un pago anulado no se vuelve a activar: si se anuló por error, se registra el cobro de nuevo.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pagos_no_se_desanulan ON pagos;
CREATE TRIGGER trg_pagos_no_se_desanulan
    BEFORE UPDATE ON pagos
    FOR EACH ROW EXECUTE FUNCTION pagos_no_se_desanulan();

-- =====================================================
-- 17_cierres.sql — Cierre de mes y arqueo de caja
-- =====================================================
-- Dos controles de tesorería:
--
--   · CIERRE DE MES (cierres_mes). Cuando tesorería cierra un mes, ese mes y los anteriores
--     quedan fijos: no se cargan más movimientos con fecha de un mes cerrado. Lo que haya que
--     corregir va con fecha de hoy (un contramovimiento o un movimiento nuevo), y así un
--     reporte ya presentado no cambia. El cierre guarda la foto del mes: saldo de cada caja,
--     ingresos, egresos y totales por cuenta.
--     Solo se puede reabrir el ÚLTIMO mes cerrado, con motivo; queda registrado quién y cuándo.
--
--   · ARQUEO DE CAJA (cierres_caja). Quien maneja una caja cuenta la plata y carga cuánto hay.
--     El sistema guarda lo que debería haber, lo contado y la diferencia. Si se decide
--     registrarla, la diferencia entra como un movimiento a «Sobrantes de caja» o «Faltantes
--     de caja», y el saldo del sistema queda igual a lo contado.
--     Un arqueo mal cargado no se borra: se anula, con motivo (y se revierte su movimiento).
--
-- Regla que cuida la base: un movimiento con fecha de un mes cerrado se rechaza (trigger),
-- lo cargue quien lo cargue.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 16_seguridad_cuentas.sql: sin
--     estas tablas el backend no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez) y no modifica datos existentes.

SET search_path TO argentinos_del_sud;

-- ─── Cierre de mes ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cierres_mes (
    id                SERIAL PRIMARY KEY,
    anio              INTEGER NOT NULL CHECK (anio BETWEEN 2000 AND 2100),
    mes               INTEGER NOT NULL CHECK (mes BETWEEN 1 AND 12),
    -- La foto del mes al cerrarlo
    ingresos          NUMERIC(14, 2) NOT NULL,
    egresos           NUMERIC(14, 2) NOT NULL,
    saldos            JSONB NOT NULL,   -- [{ caja_id, nombre, saldo }] al último día del mes
    totales           JSONB NOT NULL,   -- [{ cuenta_id, nombre, tipo, total }] del mes
    observaciones     TEXT,
    cerrado_por_id    INTEGER REFERENCES usuarios (id),
    cerrado_at        TIMESTAMP(6) NOT NULL DEFAULT NOW(),
    -- Reapertura (baja lógica): la fila queda como historial
    activo            BOOLEAN NOT NULL DEFAULT TRUE,
    reabierto_por_id  INTEGER REFERENCES usuarios (id),
    reabierto_at      TIMESTAMP(6),
    motivo_reapertura TEXT,
    CHECK (activo OR (reabierto_at IS NOT NULL AND motivo_reapertura IS NOT NULL))
);

-- Un mes tiene un solo cierre vigente (puede tener otros anteriores, reabiertos)
CREATE UNIQUE INDEX IF NOT EXISTS cierres_mes_periodo_key ON cierres_mes (anio, mes) WHERE activo;

-- El candado: no entra ningún movimiento con fecha de un mes cerrado (ni de uno anterior).
CREATE OR REPLACE FUNCTION movimientos_mes_abierto() RETURNS trigger AS $$
DECLARE
    cerrado RECORD;
BEGIN
    SELECT c.anio, c.mes INTO cerrado
      FROM argentinos_del_sud.cierres_mes c
     WHERE c.activo
       AND (c.anio, c.mes) >= (EXTRACT(YEAR FROM NEW.fecha)::int, EXTRACT(MONTH FROM NEW.fecha)::int)
     ORDER BY c.anio DESC, c.mes DESC
     LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'Tesorería está cerrada hasta %/%: no se cargan movimientos con fecha %.',
            LPAD(cerrado.mes::text, 2, '0'), cerrado.anio, NEW.fecha;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_movimientos_mes_abierto ON movimientos;
CREATE TRIGGER trg_movimientos_mes_abierto
    BEFORE INSERT ON movimientos
    FOR EACH ROW EXECUTE FUNCTION movimientos_mes_abierto();

-- ─── Arqueo de caja ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cierres_caja (
    id               SERIAL PRIMARY KEY,
    caja_id          INTEGER NOT NULL REFERENCES cajas (id),
    fecha            DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date,
    saldo_sistema    NUMERIC(12, 2) NOT NULL,   -- lo que debería haber según los movimientos
    saldo_contado    NUMERIC(12, 2) NOT NULL,   -- lo que se contó
    diferencia       NUMERIC(12, 2) NOT NULL,   -- contado − sistema: positivo sobra, negativo falta
    -- El movimiento que registró la diferencia, si se decidió registrarla
    movimiento_id    INTEGER REFERENCES movimientos (id),
    observaciones    TEXT,
    cerrado_por_id   INTEGER REFERENCES usuarios (id),
    creado_at        TIMESTAMP(6) NOT NULL DEFAULT NOW(),
    -- Anulación (baja lógica)
    activo           BOOLEAN NOT NULL DEFAULT TRUE,
    anulado_por_id   INTEGER REFERENCES usuarios (id),
    anulado_at       TIMESTAMP(6),
    motivo_anulacion TEXT,
    CHECK (diferencia = saldo_contado - saldo_sistema),
    CHECK (activo OR (anulado_at IS NOT NULL AND motivo_anulacion IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_cierres_caja_caja ON cierres_caja (caja_id, creado_at DESC);

-- La diferencia de un arqueo es un movimiento con origen propio
ALTER TABLE movimientos DROP CONSTRAINT IF EXISTS movimientos_origen_check;
ALTER TABLE movimientos ADD CONSTRAINT movimientos_origen_check
    CHECK (origen IN ('manual', 'cuota', 'contramovimiento', 'saldo_a_favor', 'reclasificacion', 'arqueo'));

-- Las dos cuentas donde quedan las diferencias (el club les puede cambiar el nombre)
INSERT INTO cuentas (nombre, tipo, clave) VALUES
    ('Sobrantes de caja', 'ingreso', 'sobrante_caja'),
    ('Faltantes de caja', 'egreso', 'faltante_caja')
ON CONFLICT (clave) DO NOTHING;

-- ─── Permiso nuevo: cerrar el mes ────────────────────────────
-- Lo reciben los roles que ya definían cuentas y cajas. Si después el club se lo quita a un
-- rol, volver a correr este script no se lo devuelve.
INSERT INTO rol_permisos (rol_id, permiso)
SELECT rp.rol_id, 'tesoreria.cierres'
  FROM rol_permisos rp
 WHERE rp.permiso = 'tesoreria.cuentas' AND rp.activo
ON CONFLICT DO NOTHING;

-- Si la aplicación se conecta con un usuario que no es el dueño de las tablas:
-- GRANT SELECT, INSERT, UPDATE ON cierres_mes, cierres_caja TO tu_usuario;
-- GRANT USAGE, SELECT ON SEQUENCE cierres_mes_id_seq, cierres_caja_id_seq TO tu_usuario;

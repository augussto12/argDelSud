-- =====================================================
-- 15_recibos.sql — Recibos: un cobro a una familia
-- =====================================================
-- Hasta acá cada pago era suelto: cancelaba una cuota y nada más. Desde ahora todo cobro
-- sale con un RECIBO, que es de una familia y junta los pagos de varias cuotas (las de
-- todos los hermanos, en un solo paso).
--
--   · recibos        → número correlativo sin huecos, familia, fecha, total y un código de
--                      verificación (el del QR). No se borra: se anula, con motivo.
--   · recibo_medios  → cómo se pagó ese recibo (efectivo, transferencia…): puede ser más de uno.
--   · pagos.recibo_id → cada pago es la parte de un recibo que cancela una cuota.
--   · contadores     → de dónde sale el número de recibo (una fila que se bloquea al cobrar).
--
-- Reglas que cuida la base:
--   · El total de un recibo es la suma de sus medios. La suma de sus pagos no lo supera: la
--     diferencia es SALDO A FAVOR de la familia, que se aplica solo a sus próximas cuotas.
--   · En tesorería ese sobrante entra a la cuenta «Pagos a cuenta» y pasa a la cuenta que
--     corresponde cuando se aplica, sin mover la caja.
--   · Un recibo, sus medios y el importe de un pago no se modifican ni se borran.
--
-- Este script crea la estructura. Los pagos que ya existían reciben su recibo cuando arranca
-- el backend nuevo (necesita que cada socio ya tenga familia, y eso también lo completa el backend).
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 14_descuentos.sql: sin estas
--     tablas el backend no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez) y no modifica datos existentes.

SET search_path TO argentinos_del_sud;

-- ─── Numeración ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS contadores (
    clave VARCHAR(30) PRIMARY KEY,
    valor INT         NOT NULL DEFAULT 0
);

INSERT INTO contadores (clave) VALUES ('recibo') ON CONFLICT (clave) DO NOTHING;

-- ─── Recibos ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS recibos (
    id                SERIAL        PRIMARY KEY,
    -- Correlativo. El número de un recibo anulado no se vuelve a usar.
    numero            INT           NOT NULL UNIQUE,
    familia_id        INT           NOT NULL REFERENCES familias(id),
    fecha             DATE          NOT NULL,
    -- Lo que entregó la familia: la suma de los medios
    total             NUMERIC(12,2) NOT NULL CHECK (total > 0),
    -- Identificador único del cobro: si llega dos veces (doble clic), se carga una sola
    idempotencia      VARCHAR(64)   UNIQUE,
    -- El código del QR: abre la página pública que confirma que el recibo es auténtico
    codigo            VARCHAR(40)   NOT NULL UNIQUE,
    observaciones     TEXT,
    registrado_por_id INT           REFERENCES usuarios(id),
    creado_at         TIMESTAMP(6)  NOT NULL DEFAULT NOW(),
    anulado           BOOLEAN       NOT NULL DEFAULT FALSE,
    anulado_at        TIMESTAMP(6),
    anulado_por_id    INT           REFERENCES usuarios(id),
    motivo_anulacion  TEXT,
    -- Toda anulación lleva su motivo
    CHECK (NOT anulado OR motivo_anulacion IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_recibos_familia ON recibos(familia_id);
CREATE INDEX IF NOT EXISTS idx_recibos_fecha   ON recibos(fecha);

CREATE TABLE IF NOT EXISTS recibo_medios (
    id               SERIAL        PRIMARY KEY,
    recibo_id        INT           NOT NULL REFERENCES recibos(id),
    -- La clave del medio de cobro (efectivo, transferencia, debito…)
    medio            VARCHAR(30)   NOT NULL,
    monto            NUMERIC(12,2) NOT NULL CHECK (monto > 0),
    -- A qué caja entró
    caja_id          INT           NOT NULL REFERENCES cajas(id),
    -- Número de la transferencia o del cupón, si lo hay
    numero_operacion VARCHAR(60)
);

CREATE INDEX IF NOT EXISTS idx_recibo_medios_recibo ON recibo_medios(recibo_id);

ALTER TABLE pagos ADD COLUMN IF NOT EXISTS recibo_id INT REFERENCES recibos(id);
CREATE INDEX IF NOT EXISTS idx_pagos_recibo ON pagos(recibo_id);

-- ─── Tesorería: saldo a favor ────────────────────────
ALTER TABLE movimientos ADD COLUMN IF NOT EXISTS recibo_id INT REFERENCES recibos(id);
CREATE INDEX IF NOT EXISTS idx_movimientos_recibo ON movimientos(recibo_id) WHERE recibo_id IS NOT NULL;

-- Orígenes nuevos: «saldo_a_favor» (lo que una familia pagó de más) y «reclasificacion»
-- (ese saldo, cuando se aplica a una cuota, pasa de «Pagos a cuenta» a la cuenta que corresponde)
ALTER TABLE movimientos DROP CONSTRAINT IF EXISTS movimientos_origen_check;
ALTER TABLE movimientos ADD CONSTRAINT movimientos_origen_check
    CHECK (origen IN ('manual', 'cuota', 'contramovimiento', 'saldo_a_favor', 'reclasificacion'));

INSERT INTO cuentas (nombre, tipo, clave) VALUES ('Pagos a cuenta', 'ingreso', 'pagos_a_cuenta')
ON CONFLICT DO NOTHING;

-- ─── Mensaje para avisar una deuda por WhatsApp ──────
-- Se edita en Cuotas → Configuración. Admite {responsable}, {socios} y {monto}.
ALTER TABLE configuracion ADD COLUMN IF NOT EXISTS mensaje_deuda TEXT NOT NULL
    DEFAULT 'Hola {responsable}, te escribimos del club. Les recordamos que la cuota de {socios} tiene un saldo de {monto}. Cualquier duda, nos avisan. ¡Gracias!';

-- ─── La historia no se modifica ──────────────────────
-- Un recibo no se borra y solo se le puede cambiar lo que hace a su anulación.
CREATE OR REPLACE FUNCTION recibos_inmutables() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Un recibo no se borra: se anula.';
    END IF;
    IF NEW.numero <> OLD.numero OR NEW.familia_id <> OLD.familia_id OR NEW.fecha <> OLD.fecha
       OR NEW.total <> OLD.total OR NEW.codigo <> OLD.codigo THEN
        RAISE EXCEPTION 'El número, la familia, la fecha y el total de un recibo no se modifican: se anula y se hace otro.';
    END IF;
    IF OLD.anulado AND NOT NEW.anulado THEN
        RAISE EXCEPTION 'Un recibo anulado no se vuelve a activar.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_recibos_inmutables ON recibos;
CREATE TRIGGER trg_recibos_inmutables
    BEFORE UPDATE OR DELETE ON recibos
    FOR EACH ROW EXECUTE FUNCTION recibos_inmutables();

CREATE OR REPLACE FUNCTION recibo_medios_inmutables() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'Los medios de pago de un recibo no se modifican ni se borran.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_recibo_medios_inmutables ON recibo_medios;
CREATE TRIGGER trg_recibo_medios_inmutables
    BEFORE UPDATE OR DELETE ON recibo_medios
    FOR EACH ROW EXECUTE FUNCTION recibo_medios_inmutables();

-- Un pago no se borra ni cambia de importe o de cuota: se anula.
CREATE OR REPLACE FUNCTION pagos_inmutables() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Un pago no se borra: se anula.';
    END IF;
    IF NEW.monto_abonado <> OLD.monto_abonado OR NEW.cuota_id <> OLD.cuota_id THEN
        RAISE EXCEPTION 'El importe y la cuota de un pago no se modifican: se anula y se carga otro.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pagos_inmutables ON pagos;
CREATE TRIGGER trg_pagos_inmutables
    BEFORE UPDATE OR DELETE ON pagos
    FOR EACH ROW EXECUTE FUNCTION pagos_inmutables();

-- Si la aplicación se conecta con un usuario que no es el dueño de las tablas:
-- GRANT SELECT, INSERT, UPDATE ON recibos, contadores TO tu_usuario;
-- GRANT SELECT, INSERT ON recibo_medios TO tu_usuario;
-- GRANT USAGE, SELECT ON SEQUENCE recibos_id_seq, recibo_medios_id_seq TO tu_usuario;

-- =====================================================
-- 19_compromisos.sql — Compromisos a pagar
-- =====================================================
-- Lo que el club sabe que tiene que pagar: el alquiler de la cancha, los profesores, la luz,
-- una compra en cuotas. Cada compromiso tiene un concepto, una cuenta de egreso, un monto y
-- un vencimiento, y puede ser puntual (se paga una vez) o mensual (se repite todos los meses).
--
--   · Se paga en dos pasos: «Pagar», elegir de qué caja sale, y queda cargado el egreso en
--     tesorería (movimientos.compromiso_id lo enlaza).
--   · Uno puntual queda «pagado». Uno mensual pasa solo al mes siguiente, el mismo día.
--   · Los compromisos alimentan la proyección: cuánta plata va a haber dentro de 30 días.
--   · No se borran: se dan de baja (activo = false), y lo ya pagado queda en tesorería.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 18_verificacion.sql: sin esta
--     tabla el backend no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez) y no modifica datos existentes.

SET search_path TO argentinos_del_sud;

CREATE TABLE IF NOT EXISTS compromisos (
    id              SERIAL PRIMARY KEY,
    concepto        VARCHAR(120) NOT NULL,
    proveedor       VARCHAR(120),
    cuenta_id       INTEGER NOT NULL REFERENCES cuentas (id),
    centro_id       INTEGER REFERENCES centros (id),
    monto           NUMERIC(12, 2) NOT NULL CHECK (monto > 0),
    -- El próximo vencimiento. En uno mensual avanza un mes cada vez que se paga.
    vencimiento     DATE NOT NULL,
    repeticion      VARCHAR(12) NOT NULL DEFAULT 'ninguna' CHECK (repeticion IN ('ninguna', 'mensual')),
    -- En uno mensual: el día del mes en que vence (si el mes es más corto, vence el último día)
    dia             INTEGER CHECK (dia BETWEEN 1 AND 31),
    -- 'pendiente' o 'pagado' (solo llega a pagado uno puntual)
    estado          VARCHAR(12) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'pagado')),
    observaciones   TEXT,
    activo          BOOLEAN NOT NULL DEFAULT TRUE,
    creado_por_id   INTEGER REFERENCES usuarios (id),
    creado_at       TIMESTAMP(6) NOT NULL DEFAULT NOW(),
    CHECK ((repeticion = 'mensual') = (dia IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_compromisos_vencimiento ON compromisos (vencimiento) WHERE activo AND estado = 'pendiente';

-- El egreso con el que se pagó un compromiso
ALTER TABLE movimientos ADD COLUMN IF NOT EXISTS compromiso_id INTEGER REFERENCES compromisos (id);
CREATE INDEX IF NOT EXISTS idx_movimientos_compromiso ON movimientos (compromiso_id) WHERE compromiso_id IS NOT NULL;

-- Si la aplicación se conecta con un usuario que no es el dueño de las tablas:
-- GRANT SELECT, INSERT, UPDATE ON compromisos TO tu_usuario;
-- GRANT USAGE, SELECT ON SEQUENCE compromisos_id_seq TO tu_usuario;

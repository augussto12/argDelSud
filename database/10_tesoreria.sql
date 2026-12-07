-- =====================================================
-- 10_tesoreria.sql — Tesorería: cuentas, cajas y movimientos
-- =====================================================
-- Registro de todo lo que entra y todo lo que sale, por cuenta y por caja.
-- No es contabilidad de partida doble: es el flujo de plata real del club.
--
--  - cuentas:      el plan de cuentas del club (de ingreso o de egreso, dos niveles)
--  - cajas:        dónde está la plata (Efectivo, Banco…), con su saldo inicial
--  - centros:      a qué actividad o área corresponde un movimiento (para ver rentabilidad)
--  - medios_pago:  a qué caja va cada medio de cobro de cuotas
--  - movimientos:  ingresos, egresos y transferencias entre cajas
--
-- Los movimientos NO se modifican ni se borran (lo impide un trigger): uno mal cargado
-- se anula con un contramovimiento, que es otra fila con el monto en negativo.
--
-- Los cobros de cuotas entran solos: cada pago genera su movimiento. Este script crea
-- además el movimiento de los pagos que ya existían.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo: sin estas tablas el backend no
--     arranca (lo avisa en el log y se detiene). Va después de 09_roles_permisos.sql.
--
-- Es idempotente (se puede correr más de una vez).

SET search_path TO argentinos_del_sud;

-- ─── Cajas ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cajas (
    id                  SERIAL PRIMARY KEY,
    nombre              VARCHAR(60) NOT NULL UNIQUE,
    tipo                VARCHAR(20) NOT NULL DEFAULT 'efectivo' CHECK (tipo IN ('efectivo', 'banco', 'billetera')),
    -- El saldo de una caja = saldo inicial + movimientos desde esta fecha
    saldo_inicial       NUMERIC(12, 2) NOT NULL DEFAULT 0,
    -- "Hoy" es el día de Argentina: el servidor corre en UTC y después de las 21 ya está en mañana
    fecha_saldo_inicial DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date,
    activo              BOOLEAN NOT NULL DEFAULT TRUE,
    creado_at           TIMESTAMP(6) NOT NULL DEFAULT NOW()
);

-- ─── Plan de cuentas ─────────────────────────────────
CREATE TABLE IF NOT EXISTS cuentas (
    id        SERIAL PRIMARY KEY,
    nombre    VARCHAR(80) NOT NULL,
    tipo      VARCHAR(10) NOT NULL CHECK (tipo IN ('ingreso', 'egreso')),
    padre_id  INT REFERENCES cuentas(id),
    -- Solo para las cuentas que usa el sistema por su cuenta (ej.: "cuotas")
    clave     VARCHAR(30) UNIQUE,
    activo    BOOLEAN NOT NULL DEFAULT TRUE,
    creado_at TIMESTAMP(6) NOT NULL DEFAULT NOW(),
    UNIQUE (tipo, nombre)
);

-- ─── Centros (actividad o área) ──────────────────────
CREATE TABLE IF NOT EXISTS centros (
    id        SERIAL PRIMARY KEY,
    nombre    VARCHAR(80) NOT NULL UNIQUE,
    activo    BOOLEAN NOT NULL DEFAULT TRUE,
    creado_at TIMESTAMP(6) NOT NULL DEFAULT NOW()
);

-- ─── A qué caja va cada medio de cobro ───────────────
CREATE TABLE IF NOT EXISTS medios_pago (
    clave   VARCHAR(30) PRIMARY KEY,
    nombre  VARCHAR(60) NOT NULL,
    caja_id INT NOT NULL REFERENCES cajas(id)
);

-- ─── Movimientos ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS movimientos (
    id                 SERIAL PRIMARY KEY,
    fecha              DATE NOT NULL,
    tipo               VARCHAR(15) NOT NULL CHECK (tipo IN ('ingreso', 'egreso', 'transferencia')),
    cuenta_id          INT REFERENCES cuentas(id),          -- vacío en las transferencias
    caja_id            INT NOT NULL REFERENCES cajas(id),   -- en una transferencia: la caja de la que sale
    caja_destino_id    INT REFERENCES cajas(id),            -- solo en las transferencias
    -- Positivo. Negativo únicamente en un contramovimiento.
    monto              NUMERIC(12, 2) NOT NULL CHECK (monto <> 0),
    descripcion        TEXT,
    centro_id          INT REFERENCES centros(id),
    comprobante_tipo   VARCHAR(20),
    comprobante_numero VARCHAR(40),
    -- manual: lo cargó una persona · cuota: lo generó el cobro de una cuota
    -- contramovimiento: anula a otro movimiento
    origen             VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (origen IN ('manual', 'cuota', 'contramovimiento')),
    pago_id            INT REFERENCES pagos(id),
    revierte_id        INT REFERENCES movimientos(id),
    motivo             TEXT,
    registrado_por_id  INT REFERENCES usuarios(id),
    creado_at          TIMESTAMP(6) NOT NULL DEFAULT NOW(),
    CHECK ((tipo = 'transferencia') = (caja_destino_id IS NOT NULL)),
    CHECK (tipo = 'transferencia' OR cuenta_id IS NOT NULL),
    CHECK (caja_destino_id IS NULL OR caja_destino_id <> caja_id),
    CHECK ((origen = 'contramovimiento') = (revierte_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_movimientos_fecha  ON movimientos (fecha);
CREATE INDEX IF NOT EXISTS idx_movimientos_caja   ON movimientos (caja_id);
CREATE INDEX IF NOT EXISTS idx_movimientos_cuenta ON movimientos (cuenta_id);
-- Un movimiento se anula una sola vez
CREATE UNIQUE INDEX IF NOT EXISTS movimientos_revierte_key ON movimientos (revierte_id) WHERE revierte_id IS NOT NULL;
-- Un cobro de cuota genera un solo movimiento
CREATE UNIQUE INDEX IF NOT EXISTS movimientos_pago_key ON movimientos (pago_id) WHERE origen = 'cuota';

-- Los movimientos no se modifican ni se borran: se anulan con un contramovimiento.
CREATE OR REPLACE FUNCTION movimientos_inmutables() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'Los movimientos de tesorería no se modifican ni se borran: se anulan con un contramovimiento.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_movimientos_inmutables ON movimientos;
CREATE TRIGGER trg_movimientos_inmutables
    BEFORE UPDATE OR DELETE ON movimientos
    FOR EACH ROW EXECUTE FUNCTION movimientos_inmutables();

-- Si la tabla ya existía con la fecha del servidor (UTC) como valor por defecto, se corrige
ALTER TABLE cajas ALTER COLUMN fecha_saldo_inicial SET DEFAULT (NOW() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;

-- ─── Datos iniciales (el club los cambia desde la pantalla) ──
INSERT INTO cajas (nombre, tipo) VALUES ('Efectivo', 'efectivo'), ('Banco', 'banco')
ON CONFLICT (nombre) DO NOTHING;

INSERT INTO medios_pago (clave, nombre, caja_id) VALUES
    ('efectivo',      'Efectivo',      (SELECT id FROM cajas WHERE nombre = 'Efectivo')),
    ('transferencia', 'Transferencia', (SELECT id FROM cajas WHERE nombre = 'Banco')),
    ('debito',        'Débito',        (SELECT id FROM cajas WHERE nombre = 'Banco'))
ON CONFLICT (clave) DO NOTHING;

INSERT INTO cuentas (nombre, tipo, clave) VALUES ('Cuotas', 'ingreso', 'cuotas')
ON CONFLICT (clave) DO NOTHING;

INSERT INTO cuentas (nombre, tipo) VALUES
    ('Sponsors', 'ingreso'), ('Alquileres', 'ingreso'), ('Indumentaria', 'ingreso'), ('Otros ingresos', 'ingreso'),
    ('Profesores', 'egreso'), ('Alquiler de canchas', 'egreso'), ('Combi', 'egreso'),
    ('Servicios', 'egreso'), ('Compras', 'egreso'), ('Otros egresos', 'egreso')
ON CONFLICT (tipo, nombre) DO NOTHING;

INSERT INTO centros (nombre) VALUES ('General') ON CONFLICT (nombre) DO NOTHING;

-- ─── Los pagos de cuotas que ya existían entran a tesorería ──
-- La fecha es el día del cobro en hora de Argentina. Los pagos anulados no entran.
INSERT INTO movimientos (fecha, tipo, cuenta_id, caja_id, monto, descripcion, origen, pago_id, registrado_por_id, creado_at)
SELECT (p.creado_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')::date,
       'ingreso',
       (SELECT id FROM cuentas WHERE clave = 'cuotas'),
       COALESCE((SELECT caja_id FROM medios_pago WHERE clave = p.metodo_pago), (SELECT MIN(id) FROM cajas)),
       p.monto_abonado,
       'Cuota ' || c.mes || '/' || c.anio || ' · ' || a.apellido || ', ' || a.nombre || ' · ' || t.nombre,
       'cuota', p.id, p.registrado_por_id, p.creado_at
  FROM pagos p
  JOIN cuotas c        ON c.id = p.cuota_id
  JOIN inscripciones i ON i.id = c.inscripcion_id
  JOIN alumnos a       ON a.id = i.alumno_id
  JOIN talleres t      ON t.id = i.taller_id
 WHERE p.anulado = FALSE
   AND p.monto_abonado > 0
   AND NOT EXISTS (SELECT 1 FROM movimientos m WHERE m.pago_id = p.id AND m.origen = 'cuota');

-- ─── Permisos de tesorería ───────────────────────────
-- Tesorería es un módulo nuevo: nadie lo tenía. Se crea un rol "Tesorería" listo para
-- asignar (el club lo puede cambiar, renombrar o dar de baja). Superadmin lo ve siempre.
INSERT INTO roles (nombre, descripcion, alcance, tipo)
VALUES ('Tesorería', 'Cobra cuotas, carga ingresos y egresos y ve el flujo de fondos.', 'todo', 'propio')
ON CONFLICT (nombre) DO NOTHING;

INSERT INTO rol_permisos (rol_id, permiso)
SELECT r.id, p
  FROM roles r, unnest(ARRAY[
        'socios.ver', 'actividades.ver',
        'cuotas.ver', 'cuotas.cobrar', 'cuotas.anular_cobro', 'cuotas.ajustar',
        'descuentos.ver', 'descuentos.asignar',
        'tesoreria.ver', 'tesoreria.cargar', 'tesoreria.anular', 'tesoreria.cuentas', 'tesoreria.exportar',
        'tablero.ver', 'metricas.ver'
       ]) AS p
 WHERE r.nombre = 'Tesorería'
   AND NOT EXISTS (SELECT 1 FROM rol_permisos x WHERE x.rol_id = r.id)
ON CONFLICT DO NOTHING;

-- Si la aplicación se conecta con un usuario que no es el dueño de las tablas:
-- GRANT SELECT, INSERT, UPDATE ON cajas, cuentas, centros, medios_pago TO tu_usuario;
-- GRANT SELECT, INSERT ON movimientos TO tu_usuario;
-- GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA argentinos_del_sud TO tu_usuario;

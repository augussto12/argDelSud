-- =====================================================
-- 14_descuentos.sql — Tipos de descuento, reglas y descuentos asignados
-- =====================================================
-- Hay dos clases de descuento: los que el sistema calcula solo por una regla, y los que
-- una persona asigna eligiendo de una lista. Al cobrar nadie escribe un porcentaje.
--
--   · tipos_descuento       → el catálogo, que el club puede ampliar. Cada tipo tiene una clase:
--        regla_hermano            automático: del segundo hermano en adelante
--        regla_segunda_actividad  automático: la segunda actividad del mismo socio
--        condicion                se asigna a una familia o a un socio (comisión directiva,
--                                 personal del club, un convenio). El porcentaje viene del tipo.
--        beca                     se asigna a un socio o a una inscripción, con porcentaje
--                                 libre o un monto fijo. Pisa a todo lo automático.
--   · descuento_escalas     → en las reglas, un valor distinto según la posición
--                             (tercer hermano en adelante, por ejemplo).
--   · descuentos_asignados  → las condiciones y becas vigentes, con motivo y fecha de fin.
--
-- Las becas que ya existían (tabla `becas`) se copian como descuentos asignados de tipo
-- Beca. La tabla `becas` queda como dato viejo: no se borra y deja de usarse.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 13_cuotas_conceptos.sql: sin
--     estas tablas el backend no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez).
-- Baja lógica: un tipo o un descuento asignado se desactivan, no se borran.

SET search_path TO argentinos_del_sud;

CREATE TABLE IF NOT EXISTS tipos_descuento (
    id             SERIAL       PRIMARY KEY,
    nombre         VARCHAR(80)  NOT NULL UNIQUE,
    clase          VARCHAR(30)  NOT NULL CHECK (clase IN ('regla_hermano', 'regla_segunda_actividad', 'condicion', 'beca')),
    -- En una regla: lo que se le descuenta al segundo. En una condición: su descuento.
    -- En una beca queda vacío: el porcentaje se escribe al otorgarla.
    porcentaje     NUMERIC(5,2) CHECK (porcentaje BETWEEN 0 AND 100),
    -- Si además de la cuota de actividad descuenta la cuota social
    alcanza_social BOOLEAN      NOT NULL DEFAULT FALSE,
    activo         BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_at      TIMESTAMP(6) NOT NULL DEFAULT NOW()
);

-- Hay una sola regla de hermanos y una sola de segunda actividad
CREATE UNIQUE INDEX IF NOT EXISTS tipos_descuento_regla_unica
    ON tipos_descuento (clase) WHERE clase IN ('regla_hermano', 'regla_segunda_actividad');

CREATE TABLE IF NOT EXISTS descuento_escalas (
    id                SERIAL       PRIMARY KEY,
    tipo_descuento_id INT          NOT NULL REFERENCES tipos_descuento(id),
    -- "Del tercero en adelante": posicion_desde = 3. El segundo usa el porcentaje del tipo.
    posicion_desde    INT          NOT NULL CHECK (posicion_desde >= 3),
    porcentaje        NUMERIC(5,2) NOT NULL CHECK (porcentaje BETWEEN 0 AND 100),
    activo            BOOLEAN      NOT NULL DEFAULT TRUE,
    UNIQUE (tipo_descuento_id, posicion_desde)
);

CREATE TABLE IF NOT EXISTS descuentos_asignados (
    id                SERIAL        PRIMARY KEY,
    tipo_descuento_id INT           NOT NULL REFERENCES tipos_descuento(id),
    -- Apunta a una sola cosa: una familia, un socio o una inscripción
    familia_id        INT           REFERENCES familias(id),
    alumno_id         INT           REFERENCES alumnos(id),
    inscripcion_id    INT           REFERENCES inscripciones(id),
    -- Beca: un porcentaje, o un monto fijo (lo que paga por esa actividad en lugar del precio).
    -- Condición: los dos vacíos, el porcentaje es el del tipo.
    porcentaje        NUMERIC(5,2)  CHECK (porcentaje BETWEEN 0 AND 100),
    monto_fijo        NUMERIC(10,2) CHECK (monto_fijo >= 0),
    motivo            TEXT,
    fecha_inicio      DATE          NOT NULL,
    -- Obligatoria: sin fecha de fin un descuento queda para siempre
    fecha_fin         DATE          NOT NULL,
    activo            BOOLEAN       NOT NULL DEFAULT TRUE,
    creado_por_id     INT           REFERENCES usuarios(id),
    creado_at         TIMESTAMP(6)  NOT NULL DEFAULT NOW(),
    -- De qué beca vieja viene (solo en las copiadas por este script)
    beca_id           INT           UNIQUE REFERENCES becas(id),
    CHECK (num_nonnulls(familia_id, alumno_id, inscripcion_id) = 1),
    CHECK (porcentaje IS NULL OR monto_fijo IS NULL),
    -- El monto fijo es el precio de una actividad puntual
    CHECK (monto_fijo IS NULL OR inscripcion_id IS NOT NULL),
    CHECK (fecha_fin >= fecha_inicio)
);

CREATE INDEX IF NOT EXISTS idx_descuentos_familia     ON descuentos_asignados(familia_id)     WHERE activo;
CREATE INDEX IF NOT EXISTS idx_descuentos_alumno      ON descuentos_asignados(alumno_id)      WHERE activo;
CREATE INDEX IF NOT EXISTS idx_descuentos_inscripcion ON descuentos_asignados(inscripcion_id) WHERE activo;
CREATE INDEX IF NOT EXISTS idx_descuentos_fin         ON descuentos_asignados(fecha_fin)      WHERE activo;

-- La cuota recuerda qué tipo de descuento se le aplicó
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cuotas_tipo_descuento_fkey') THEN
        ALTER TABLE cuotas ADD CONSTRAINT cuotas_tipo_descuento_fkey
            FOREIGN KEY (tipo_descuento_id) REFERENCES tipos_descuento(id);
    END IF;
END $$;

-- ─── Tipos iniciales (el club los cambia desde la pantalla) ──
-- Hermano 50 % y comisión directiva 100 % son los valores que el club dijo en la reunión.
-- El hermano paga la mitad de la actividad (la social, entera). Los hijos de comisión directiva
-- "no pagan cuota": el descuento también alcanza a la cuota social, así no les queda nada por pagar.
-- Segunda actividad y personal del club quedan en 0 % hasta que el club los defina.
INSERT INTO tipos_descuento (nombre, clase, porcentaje)
SELECT 'Hermano', 'regla_hermano', 50
 WHERE NOT EXISTS (SELECT 1 FROM tipos_descuento WHERE clase = 'regla_hermano');

INSERT INTO tipos_descuento (nombre, clase, porcentaje)
SELECT 'Segunda actividad', 'regla_segunda_actividad', 0
 WHERE NOT EXISTS (SELECT 1 FROM tipos_descuento WHERE clase = 'regla_segunda_actividad');

INSERT INTO tipos_descuento (nombre, clase, porcentaje, alcanza_social) VALUES
    ('Comisión directiva', 'condicion', 100,  TRUE),
    ('Personal del club',  'condicion', 0,    FALSE),
    ('Beca',               'beca',      NULL, FALSE)
ON CONFLICT (nombre) DO NOTHING;

-- ─── Las becas que ya existían pasan a ser descuentos asignados ──
INSERT INTO descuentos_asignados (tipo_descuento_id, inscripcion_id, porcentaje, motivo, fecha_inicio, fecha_fin, activo, creado_at, beca_id)
SELECT (SELECT id FROM tipos_descuento WHERE clase = 'beca' ORDER BY id LIMIT 1),
       b.inscripcion_id, b.porcentaje_descuento, b.motivo, b.fecha_inicio, b.fecha_fin, b.activa, b.creado_at, b.id
  FROM becas b
 WHERE NOT EXISTS (SELECT 1 FROM descuentos_asignados d WHERE d.beca_id = b.id);

-- Si la aplicación se conecta con un usuario que no es el dueño de las tablas:
-- GRANT SELECT, INSERT, UPDATE ON tipos_descuento, descuento_escalas, descuentos_asignados TO tu_usuario;
-- GRANT USAGE, SELECT ON SEQUENCE tipos_descuento_id_seq, descuento_escalas_id_seq, descuentos_asignados_id_seq TO tu_usuario;

-- =====================================================
-- 12_actividades.sql — Disciplinas, niveles, sedes y grupos
-- =====================================================
-- El orden es disciplina, nivel, categoría y grupo, pero lo único que se crea es el
-- grupo (la tabla `talleres` de siempre): disciplina, nivel y categoría son tres datos suyos.
--
--   · disciplinas  → el deporte o la actividad (Fútbol, Boxeo). Puede tener su cuenta de
--                    ingreso y su centro de tesorería: ahí entran sus cuotas.
--   · niveles      → el escalón dentro de la disciplina (Liga, Preliga, Academia). Opcional.
--   · sedes        → dónde se entrena.
--   · talleres     → suma disciplina, nivel, categoría (año de nacimiento desde/hasta),
--                    sufijo (A, B, turno), sede y "complementario" (arqueros, preparación
--                    física: no genera otra cuota). La fecha de fin pasa a ser opcional:
--                    un grupo como "Liga 2012" sigue año tras año.
--
-- Los grupos que ya existían quedan sin disciplina: siguen funcionando y cada uno se cobra
-- por separado, como hasta ahora. Se les asigna la disciplina desde la pantalla.
-- El campo de texto `talleres.categoria` queda como dato viejo: no se borra.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 11_familias.sql: sin estas
--     columnas el backend no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez) y no modifica datos existentes.
-- Baja lógica: una disciplina, un nivel o una sede se desactivan, no se borran.

SET search_path TO argentinos_del_sud;

CREATE TABLE IF NOT EXISTS disciplinas (
    id        SERIAL       PRIMARY KEY,
    nombre    VARCHAR(80)  NOT NULL UNIQUE,
    -- A qué cuenta de ingreso y a qué centro van sus cuotas. Vacío = cuenta general "Cuotas".
    cuenta_id INT          REFERENCES cuentas(id),
    centro_id INT          REFERENCES centros(id),
    activo    BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_at TIMESTAMP(6) NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS niveles (
    id            SERIAL       PRIMARY KEY,
    disciplina_id INT          NOT NULL REFERENCES disciplinas(id),
    nombre        VARCHAR(60)  NOT NULL,
    -- Para mostrarlos en el orden del club: Liga, Preliga, Academia
    orden         INT          NOT NULL DEFAULT 0,
    activo        BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_at     TIMESTAMP(6) NOT NULL DEFAULT NOW(),
    UNIQUE (disciplina_id, nombre)
);

CREATE INDEX IF NOT EXISTS idx_niveles_disciplina ON niveles(disciplina_id);

CREATE TABLE IF NOT EXISTS sedes (
    id        SERIAL       PRIMARY KEY,
    nombre    VARCHAR(80)  NOT NULL UNIQUE,
    direccion TEXT,
    activo    BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_at TIMESTAMP(6) NOT NULL DEFAULT NOW()
);

ALTER TABLE talleres ADD COLUMN IF NOT EXISTS disciplina_id  INT REFERENCES disciplinas(id);
ALTER TABLE talleres ADD COLUMN IF NOT EXISTS nivel_id       INT REFERENCES niveles(id);
-- Categoría: año de nacimiento, no edad. "2012" es desde = hasta = 2012; "2017 a 2018" son dos años.
ALTER TABLE talleres ADD COLUMN IF NOT EXISTS anio_desde     INT;
ALTER TABLE talleres ADD COLUMN IF NOT EXISTS anio_hasta     INT;
ALTER TABLE talleres ADD COLUMN IF NOT EXISTS sufijo         VARCHAR(30);
ALTER TABLE talleres ADD COLUMN IF NOT EXISTS sede_id        INT REFERENCES sedes(id);
-- Complementario: acompaña a otro grupo de la misma disciplina y no genera otra cuota
ALTER TABLE talleres ADD COLUMN IF NOT EXISTS complementario BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE talleres ALTER COLUMN fecha_fin DROP NOT NULL;
-- El precio deja de cargarse en el grupo: se lee de la tabla de precios (13_cuotas_conceptos.sql)
ALTER TABLE talleres ALTER COLUMN precio_mensual SET DEFAULT 0;
-- El texto "categoria" queda como dato viejo
ALTER TABLE talleres ALTER COLUMN categoria SET DEFAULT '';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'talleres_categoria_anios') THEN
        ALTER TABLE talleres ADD CONSTRAINT talleres_categoria_anios
            CHECK (anio_desde IS NULL OR anio_hasta IS NULL OR anio_hasta >= anio_desde);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_talleres_disciplina ON talleres(disciplina_id);
CREATE INDEX IF NOT EXISTS idx_talleres_nivel      ON talleres(nivel_id);
CREATE INDEX IF NOT EXISTS idx_talleres_sede       ON talleres(sede_id);

-- Si la aplicación se conecta con un usuario que no es el dueño de las tablas:
-- GRANT SELECT, INSERT, UPDATE ON disciplinas, niveles, sedes TO tu_usuario;
-- GRANT USAGE, SELECT ON SEQUENCE disciplinas_id_seq, niveles_id_seq, sedes_id_seq TO tu_usuario;

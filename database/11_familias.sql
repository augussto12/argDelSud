-- =====================================================
-- 11_familias.sql — Familias y responsables
-- =====================================================
-- La familia es el grupo de socios que el club cobra junto. Tiene responsables (los
-- adultos de contacto y de pago), socios y los accesos al portal.
--
--   · familias      → el grupo. El teléfono, el mail y el domicilio viven acá: se cargan
--                     una vez y valen para todos los hijos.
--   · responsables  → los adultos de la familia. Uno es el titular.
--   · alumnos.familia_id   → cada socio pertenece a una familia (un adulto solo es una
--                            familia de uno).
--   · usuarios.familia_id  → el acceso al portal es por familia: cuando se inscribe un
--                            hermano, aparece solo en el portal de los padres.
--
-- Este script crea la estructura. Los datos los completa el backend al arrancar: arma una
-- familia para cada socio que no tiene (junta a los que comparten apellido y teléfono del
-- tutor) y pasa los accesos del portal de "usuario con cada alumno" a "usuario con su familia".
-- Las columnas de tutor de `alumnos` y la tabla `usuario_alumnos` quedan como dato viejo:
-- no se borran y dejan de usarse.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 10_tesoreria.sql: sin estas
--     columnas el backend no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez) y no modifica datos existentes.
-- Baja lógica: una familia o un responsable se desactivan, no se borran.

SET search_path TO argentinos_del_sud;

CREATE TABLE IF NOT EXISTS familias (
    id        SERIAL       PRIMARY KEY,
    -- El apellido con el que el club la reconoce: en pantalla se ve "Familia Gómez"
    nombre    VARCHAR(120) NOT NULL,
    direccion TEXT,
    notas     TEXT,
    activo    BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_at TIMESTAMP(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_familias_nombre ON familias(nombre);
CREATE INDEX IF NOT EXISTS idx_familias_activo ON familias(activo);

CREATE TABLE IF NOT EXISTS responsables (
    id         SERIAL       PRIMARY KEY,
    familia_id INT          NOT NULL REFERENCES familias(id),
    nombre     VARCHAR(200) NOT NULL,
    dni        VARCHAR(20),
    -- Solo dígitos, para poder encontrar a la familia por teléfono
    telefono   VARCHAR(20),
    email      VARCHAR(100),
    -- Madre, padre, tutor, abuela… Es un texto libre y opcional
    parentesco VARCHAR(40),
    es_titular BOOLEAN      NOT NULL DEFAULT FALSE,
    activo     BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_at  TIMESTAMP(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_responsables_familia ON responsables(familia_id);
CREATE INDEX IF NOT EXISTS idx_responsables_dni ON responsables(dni);
CREATE INDEX IF NOT EXISTS idx_responsables_telefono ON responsables(telefono);

-- Un solo titular vigente por familia
CREATE UNIQUE INDEX IF NOT EXISTS responsables_un_titular
    ON responsables(familia_id) WHERE es_titular AND activo;

ALTER TABLE alumnos ADD COLUMN IF NOT EXISTS familia_id INT REFERENCES familias(id);
CREATE INDEX IF NOT EXISTS idx_alumnos_familia ON alumnos(familia_id);

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS familia_id INT REFERENCES familias(id);
CREATE INDEX IF NOT EXISTS idx_usuarios_familia ON usuarios(familia_id);

-- Si la aplicación se conecta con un usuario que no es el dueño de las tablas:
-- GRANT SELECT, INSERT, UPDATE ON familias, responsables TO tu_usuario;
-- GRANT USAGE, SELECT ON SEQUENCE familias_id_seq, responsables_id_seq TO tu_usuario;

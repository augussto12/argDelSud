-- =====================================================
-- 07_portal_socio.sql — Portal del socio (versión básica)
-- =====================================================
-- Agrega lo necesario para que las familias entren al portal:
--   · rol "socio"
--   · usuario_alumnos  → qué alumnos ve cada usuario del portal (grupo familiar mínimo)
--   · novedades        → comunicados del club que se muestran en el portal
--
-- Es idempotente (se puede correr más de una vez) y no modifica datos existentes.
-- Si no se corre, el resto del sistema funciona igual; solo el portal responde
-- "la base de datos no está actualizada".
--
-- Baja lógica: ninguna de estas tablas se borra desde la aplicación
-- (los vínculos y las novedades se desactivan con activo = false).

SET search_path TO argentinos_del_sud;

INSERT INTO roles (nombre) VALUES ('socio') ON CONFLICT (nombre) DO NOTHING;

CREATE TABLE IF NOT EXISTS usuario_alumnos (
    usuario_id INT       NOT NULL REFERENCES usuarios(id),
    alumno_id  INT       NOT NULL REFERENCES alumnos(id),
    activo     BOOLEAN   NOT NULL DEFAULT TRUE,
    creado_at  TIMESTAMP NOT NULL DEFAULT NOW(),

    PRIMARY KEY (usuario_id, alumno_id)
);

CREATE INDEX IF NOT EXISTS idx_usuario_alumnos_alumno ON usuario_alumnos(alumno_id);

CREATE TABLE IF NOT EXISTS novedades (
    id            SERIAL       PRIMARY KEY,
    titulo        VARCHAR(150) NOT NULL,
    contenido     TEXT         NOT NULL,
    activo        BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_por_id INT          REFERENCES usuarios(id),
    creado_at     TIMESTAMP    NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_novedades_activas ON novedades(activo, creado_at);

-- Si la aplicación se conecta con un usuario distinto al dueño de las tablas
-- (por ejemplo app_user), darle permisos sobre las tablas nuevas:
-- GRANT SELECT, INSERT, UPDATE ON usuario_alumnos, novedades TO app_user;
-- GRANT USAGE, SELECT ON SEQUENCE novedades_id_seq TO app_user;

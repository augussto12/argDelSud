-- =====================================================
-- 09_roles_permisos.sql — Roles configurables
-- =====================================================
-- Hasta acá los cuatro roles (superadmin, admin, profesor, socio) estaban escritos en el
-- código. Desde este script, cada rol tiene su lista de permisos en la base y el club
-- puede crear roles propios desde la pantalla "Roles y permisos".
--
-- Los PERMISOS no son una tabla: son una lista fija del código
-- (backend/src/shared/permisos/catalogo.ts). Acá se guarda qué permisos tiene cada rol.
--
-- Este script deja a los roles que ya existen con los mismos permisos que tenían:
-- nadie nota diferencia al actualizar.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo: sin estas columnas el backend no
--     arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez). Si el club ya modificó los permisos
-- de un rol, no se los pisa.

SET search_path TO argentinos_del_sud;

-- ─── Datos nuevos de cada rol ────────────────────────
ALTER TABLE roles ADD COLUMN IF NOT EXISTS descripcion TEXT;
-- "todo" = ve todo el club · "asignados" = ve solo sus talleres y sus alumnos
ALTER TABLE roles ADD COLUMN IF NOT EXISTS alcance VARCHAR(20) NOT NULL DEFAULT 'todo';
-- "sistema" = no se modifica (superadmin, socio)
-- "base"    = viene con el sistema: se le cambian los permisos, no el nombre
-- "propio"  = creado por el club
ALTER TABLE roles ADD COLUMN IF NOT EXISTS tipo VARCHAR(10) NOT NULL DEFAULT 'propio';
-- Baja lógica: un rol no se borra, se desactiva
ALTER TABLE roles ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS creado_at TIMESTAMP(6) NOT NULL DEFAULT NOW();

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'roles_alcance_check') THEN
        ALTER TABLE roles ADD CONSTRAINT roles_alcance_check CHECK (alcance IN ('todo', 'asignados'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'roles_tipo_check') THEN
        ALTER TABLE roles ADD CONSTRAINT roles_tipo_check CHECK (tipo IN ('sistema', 'base', 'propio'));
    END IF;
END $$;

-- ─── Permisos de cada rol ────────────────────────────
-- Baja lógica: quitarle un permiso a un rol lo desactiva (activo = false), no borra la fila.
CREATE TABLE IF NOT EXISTS rol_permisos (
    rol_id  INT         NOT NULL REFERENCES roles(id),
    permiso VARCHAR(60) NOT NULL,
    activo  BOOLEAN     NOT NULL DEFAULT TRUE,
    PRIMARY KEY (rol_id, permiso)
);

-- ─── Los cuatro roles que ya existen ─────────────────
UPDATE roles SET tipo = 'sistema', alcance = 'todo',
       descripcion = COALESCE(descripcion, 'Acceso total al sistema. Es el único que puede crear roles.')
 WHERE nombre = 'superadmin';

UPDATE roles SET tipo = 'sistema', alcance = 'todo',
       descripcion = COALESCE(descripcion, 'Familias: entran solo al Portal del Socio y ven únicamente a sus hijos.')
 WHERE nombre = 'socio';

UPDATE roles SET tipo = 'base',
       descripcion = COALESCE(descripcion, 'Administración del club: alumnos, talleres, cuotas y portal.')
 WHERE nombre = 'admin' AND tipo = 'propio';

UPDATE roles SET tipo = 'base', alcance = 'asignados',
       descripcion = COALESCE(descripcion, 'Profesor: toma asistencia y ve solo sus talleres y sus alumnos.')
 WHERE nombre = 'profesor' AND tipo = 'propio';

-- Permisos equivalentes a lo que cada rol podía hacer hasta hoy.
-- Solo se cargan si el rol todavía no tiene ninguno (no pisa cambios hechos desde el panel).
INSERT INTO rol_permisos (rol_id, permiso)
SELECT r.id, p
  FROM roles r, unnest(ARRAY[
        'socios.ver', 'socios.gestionar',
        'actividades.ver', 'actividades.gestionar', 'actividades.inscribir',
        'personal.ver', 'personal.gestionar',
        'asistencia.ver', 'asistencia.tomar',
        'cuotas.ver', 'cuotas.cobrar', 'cuotas.anular_cobro', 'cuotas.ajustar',
        'descuentos.ver', 'descuentos.asignar',
        'novedades.publicar', 'portal.accesos',
        'tablero.ver', 'metricas.ver'
       ]) AS p
 WHERE r.nombre = 'admin'
   AND NOT EXISTS (SELECT 1 FROM rol_permisos x WHERE x.rol_id = r.id)
ON CONFLICT DO NOTHING;

INSERT INTO rol_permisos (rol_id, permiso)
SELECT r.id, p
  FROM roles r, unnest(ARRAY[
        'socios.ver', 'actividades.ver', 'asistencia.ver', 'asistencia.tomar'
       ]) AS p
 WHERE r.nombre = 'profesor'
   AND NOT EXISTS (SELECT 1 FROM rol_permisos x WHERE x.rol_id = r.id)
ON CONFLICT DO NOTHING;

-- superadmin no necesita filas: tiene siempre todos los permisos del catálogo.
-- socio tampoco: solo usa el portal.

-- Si la aplicación se conecta con un usuario que no es el dueño de las tablas:
-- GRANT SELECT, INSERT, UPDATE ON rol_permisos TO tu_usuario;

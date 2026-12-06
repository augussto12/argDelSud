-- =====================================================
-- 16_seguridad_cuentas.sql — Contraseñas, bloqueo y verificación en dos pasos
-- =====================================================
-- Lo que hace falta para cuidar las cuentas de quienes entran al sistema:
--
--   · Contraseñas: mínimo de 10 caracteres. La que pone otra persona (al crear el usuario
--     o al blanquearla) es provisoria: el sistema obliga a cambiarla en el primer ingreso.
--     Lo mismo le pasa a quien todavía tiene una contraseña corta de antes.
--   · Bloqueo por cuenta: después de varios intentos fallidos seguidos la cuenta se bloquea
--     unos minutos, venga de la dirección que venga. Los intentos quedan en la auditoría.
--   · Verificación en dos pasos: además de la contraseña, un código de seis dígitos de una
--     app (Google Authenticator, Authy…). Cada rol dice si la exige; cualquiera la puede
--     activar por su cuenta. Vienen códigos de recuperación por si se pierde el teléfono.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 15_recibos.sql: sin estas
--     columnas el backend no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez) y no cambia ninguna contraseña.
-- Los dos pasos nacen obligatorios para los roles que manejan plata (los que cobran, anulan
-- cobros o cargan tesorería) y para la administración general. Nadie queda afuera: en su
-- próximo ingreso el sistema los lleva a activarlos, con el teléfono en la mano. El club lo
-- cambia después desde Roles, y volver a correr este script no pisa lo que haya decidido.

SET search_path TO argentinos_del_sud;

-- ─── Contraseña ──────────────────────────────────────
-- TRUE = tiene que elegir una contraseña nueva antes de seguir usando el sistema
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS debe_cambiar_password BOOLEAN NOT NULL DEFAULT FALSE;
-- Las sesiones abiertas antes de este momento dejan de valer
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS password_cambiada_at  TIMESTAMP(6);

-- ─── Bloqueo por intentos ────────────────────────────
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS intentos_fallidos INT NOT NULL DEFAULT 0;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS bloqueado_hasta   TIMESTAMP(6);
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS ultimo_ingreso_at TIMESTAMP(6);

-- ─── Verificación en dos pasos ───────────────────────
-- El secreto de la app de códigos, cifrado (AES-256-GCM): la base sola no alcanza para generar códigos
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_secreto     TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_activo      BOOLEAN NOT NULL DEFAULT FALSE;
-- El último código aceptado: el mismo código no sirve dos veces
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_ultimo_paso BIGINT;

-- Códigos de un solo uso para entrar si se pierde el teléfono. Se guarda su huella, no el código.
CREATE TABLE IF NOT EXISTS codigos_recuperacion (
    id         SERIAL       PRIMARY KEY,
    usuario_id INT          NOT NULL REFERENCES usuarios(id),
    huella     VARCHAR(64)  NOT NULL,
    usado_at   TIMESTAMP(6),
    -- Baja lógica: al generar códigos nuevos, los anteriores se desactivan
    activo     BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_at  TIMESTAMP(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_codigos_recuperacion_usuario ON codigos_recuperacion(usuario_id) WHERE activo;

-- Cada rol dice si quien lo tiene debe usar los dos pasos. Al crear la columna quedan obligados
-- los roles que manejan plata; un rol que el club arme después lo decide con su casilla.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'argentinos_del_sud' AND table_name = 'roles' AND column_name = 'exige_2fa') THEN
        ALTER TABLE roles ADD COLUMN exige_2fa BOOLEAN NOT NULL DEFAULT FALSE;

        UPDATE roles r SET exige_2fa = TRUE
         WHERE r.activo
           AND (r.nombre = 'superadmin'
                OR EXISTS (SELECT 1 FROM rol_permisos rp
                            WHERE rp.rol_id = r.id AND rp.activo
                              AND rp.permiso IN ('cuotas.cobrar', 'cuotas.anular_cobro', 'cuotas.ajustar',
                                                 'tesoreria.cargar', 'tesoreria.anular', 'tesoreria.cuentas')));
    END IF;
END $$;

-- Si la aplicación se conecta con un usuario que no es el dueño de las tablas:
-- GRANT SELECT, INSERT, UPDATE ON codigos_recuperacion TO tu_usuario;
-- GRANT USAGE, SELECT ON SEQUENCE codigos_recuperacion_id_seq TO tu_usuario;

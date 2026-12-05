-- =====================================================
-- 13_cuotas_conceptos.sql — Cuota social y de actividad, precios y configuración
-- =====================================================
-- Hasta acá una cuota era siempre "lo que se paga por un taller". Desde ahora:
--
--   · cuotas         → cuelga del SOCIO y tiene un concepto: social, actividad, combi u otro.
--                      La inscripción pasa a ser opcional (la cuota social no tiene una).
--                      Guarda el vencimiento y una frase que explica el descuento
--                      ("Hermano 50 %. Paga completo: Santino").
--   · precios        → historial de precios con fecha de vigencia. Un precio se define para
--                      una disciplina, un nivel o un grupo; el grupo hereda del nivel y el
--                      nivel de la disciplina. La fila sin destino es la cuota social.
--   · configuracion  → una sola fila con las opciones del club: día de vencimiento, cómo se
--                      combinan los descuentos, redondeo, quién paga completo entre hermanos…
--
-- De paso se corrigen las claves foráneas de 01_tables.sql que tenían borrado en cascada:
-- borrar a mano un alumno se llevaba puestas sus cuotas y sus pagos.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 12_actividades.sql: sin estas
--     columnas el backend no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez). No borra ni cambia importes:
-- a las cuotas que ya existían solo les completa el socio, el concepto y el vencimiento.

SET search_path TO argentinos_del_sud;

-- ─── Cuotas: socio, concepto, vencimiento y explicación ──────
ALTER TABLE cuotas ADD COLUMN IF NOT EXISTS alumno_id         INT REFERENCES alumnos(id);
ALTER TABLE cuotas ADD COLUMN IF NOT EXISTS concepto          VARCHAR(20) NOT NULL DEFAULT 'actividad';
ALTER TABLE cuotas ADD COLUMN IF NOT EXISTS descripcion       TEXT;
ALTER TABLE cuotas ADD COLUMN IF NOT EXISTS vencimiento       DATE;
-- La clave foránea a tipos_descuento se agrega en 14_descuentos.sql
ALTER TABLE cuotas ADD COLUMN IF NOT EXISTS tipo_descuento_id INT;
ALTER TABLE cuotas ADD COLUMN IF NOT EXISTS descuento_detalle TEXT;

-- Las cuotas que ya existían: el socio sale de su inscripción, la descripción es el nombre
-- del grupo y vencen el último día de su mes (así "al día" sigue significando lo mismo).
UPDATE cuotas c
   SET alumno_id = i.alumno_id
  FROM inscripciones i
 WHERE i.id = c.inscripcion_id AND c.alumno_id IS NULL;

UPDATE cuotas c
   SET descripcion = t.nombre
  FROM inscripciones i
  JOIN talleres t ON t.id = i.taller_id
 WHERE i.id = c.inscripcion_id AND c.descripcion IS NULL;

UPDATE cuotas
   SET vencimiento = (make_date(anio, mes, 1) + INTERVAL '1 month - 1 day')::date
 WHERE vencimiento IS NULL;

ALTER TABLE cuotas ALTER COLUMN alumno_id SET NOT NULL;
ALTER TABLE cuotas ALTER COLUMN vencimiento SET NOT NULL;
ALTER TABLE cuotas ALTER COLUMN inscripcion_id DROP NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cuotas_concepto_check') THEN
        ALTER TABLE cuotas ADD CONSTRAINT cuotas_concepto_check
            CHECK (concepto IN ('social', 'actividad', 'combi', 'otro'));
    END IF;
    -- La cuota de una actividad siempre sabe de qué inscripción es
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cuotas_actividad_con_inscripcion') THEN
        ALTER TABLE cuotas ADD CONSTRAINT cuotas_actividad_con_inscripcion
            CHECK (concepto <> 'actividad' OR inscripcion_id IS NOT NULL);
    END IF;
END $$;

-- Una cuota por concepto y mes. Actividad: única por inscripción, mes y año (ya existía).
-- Social y combi: una por socio, mes y año. "Otro" no tiene tope: son cargos sueltos.
CREATE UNIQUE INDEX IF NOT EXISTS cuotas_social_unica ON cuotas (alumno_id, mes, anio) WHERE concepto = 'social';
CREATE UNIQUE INDEX IF NOT EXISTS cuotas_combi_unica  ON cuotas (alumno_id, mes, anio) WHERE concepto = 'combi';

CREATE INDEX IF NOT EXISTS idx_cuotas_alumno      ON cuotas(alumno_id);
CREATE INDEX IF NOT EXISTS idx_cuotas_vencimiento ON cuotas(vencimiento) WHERE estado = 'pendiente';

-- ─── Claves foráneas sin borrado en cascada ──────────────────
-- 01_tables.sql las creó con ON DELETE CASCADE. En este sistema nada se borra, y un DELETE
-- hecho a mano sobre un alumno o un taller no puede arrastrar cuotas, pagos ni asistencias.
-- (taller_dias queda como está: sus filas no tienen sentido sin el taller.)
DO $$
DECLARE
    fk RECORD;
BEGIN
    FOR fk IN
        SELECT c.conname, c.conrelid::regclass AS tabla, pg_get_constraintdef(c.oid) AS definicion
          FROM pg_constraint c
          JOIN pg_namespace n ON n.oid = c.connamespace
          JOIN pg_class t ON t.oid = c.conrelid
         WHERE n.nspname = 'argentinos_del_sud'
           AND c.contype = 'f'
           AND c.confdeltype = 'c'
           AND t.relname IN ('inscripciones', 'becas', 'cuotas', 'pagos', 'asistencias')
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.tabla, fk.conname);
        EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', fk.tabla, fk.conname,
                       replace(fk.definicion, 'ON DELETE CASCADE', 'ON DELETE RESTRICT'));
    END LOOP;
END $$;

-- ─── Precios con vigencia ────────────────────────────────────
CREATE TABLE IF NOT EXISTS precios (
    id            SERIAL        PRIMARY KEY,
    concepto      VARCHAR(20)   NOT NULL CHECK (concepto IN ('social', 'actividad')),
    -- Uno solo de los tres en un precio de actividad; ninguno en la cuota social
    disciplina_id INT           REFERENCES disciplinas(id),
    nivel_id      INT           REFERENCES niveles(id),
    taller_id     INT           REFERENCES talleres(id),
    monto         NUMERIC(10,2) NOT NULL CHECK (monto >= 0),
    -- Rige para las cuotas de ese mes en adelante (siempre es un día 1)
    vigente_desde DATE          NOT NULL,
    -- Baja lógica: un precio mal cargado se anula, no se borra
    activo        BOOLEAN       NOT NULL DEFAULT TRUE,
    creado_por_id INT           REFERENCES usuarios(id),
    creado_at     TIMESTAMP(6)  NOT NULL DEFAULT NOW(),
    CHECK (
        (concepto = 'social'    AND num_nonnulls(disciplina_id, nivel_id, taller_id) = 0) OR
        (concepto = 'actividad' AND num_nonnulls(disciplina_id, nivel_id, taller_id) = 1)
    )
);

CREATE INDEX IF NOT EXISTS idx_precios_disciplina ON precios(disciplina_id) WHERE activo;
CREATE INDEX IF NOT EXISTS idx_precios_nivel      ON precios(nivel_id)      WHERE activo;
CREATE INDEX IF NOT EXISTS idx_precios_taller     ON precios(taller_id)     WHERE activo;

-- Cada grupo que ya existía conserva su precio: pasa a ser su precio propio
INSERT INTO precios (concepto, taller_id, monto, vigente_desde)
SELECT 'actividad', t.id, t.precio_mensual, DATE '2000-01-01'
  FROM talleres t
 WHERE t.precio_mensual > 0
   AND NOT EXISTS (SELECT 1 FROM precios p WHERE p.taller_id = t.id);

-- ─── Configuración del club ──────────────────────────────────
CREATE TABLE IF NOT EXISTS configuracion (
    -- Una sola fila
    id                        INT          PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    -- Día del mes en que vence la cuota
    dia_vencimiento           INT          NOT NULL DEFAULT 10 CHECK (dia_vencimiento BETWEEN 1 AND 28),
    -- Cuando a una cuota le tocan varios descuentos: gana el mayor, se encadenan o se suman
    combinacion               VARCHAR(12)  NOT NULL DEFAULT 'mayor' CHECK (combinacion IN ('mayor', 'encadenar', 'sumar')),
    -- A cuánto se redondea una cuota con descuento (1 = al peso)
    redondeo                  INT          NOT NULL DEFAULT 1 CHECK (redondeo IN (1, 10, 50, 100, 500, 1000)),
    -- Entre hermanos, quién paga completo
    hermano_paga_completo     VARCHAR(15)  NOT NULL DEFAULT 'mayor_cuota' CHECK (hermano_paga_completo IN ('mayor_cuota', 'mas_antiguo', 'mayor_edad')),
    -- La cuota social se cobra una por socio o una por familia
    social_por                VARCHAR(10)  NOT NULL DEFAULT 'socio' CHECK (social_por IN ('socio', 'familia')),
    -- Si las familias ven la cuota social separada en el portal y en el recibo
    mostrar_social_familias   BOOLEAN      NOT NULL DEFAULT FALSE,
    -- Quien se inscribe después de este día paga ese mes solo este porcentaje (vacío = paga el mes entero)
    alta_dia_corte            INT          CHECK (alta_dia_corte BETWEEN 1 AND 31),
    alta_porcentaje           NUMERIC(5,2) NOT NULL DEFAULT 100 CHECK (alta_porcentaje BETWEEN 0 AND 100),
    -- Si las cuotas del mes se generan solas (todos los días y al inscribir a alguien)
    generacion_automatica     BOOLEAN      NOT NULL DEFAULT TRUE,
    ultima_generacion         TIMESTAMP(6),
    ultima_generacion_resumen JSONB,
    actualizado_at            TIMESTAMP(6) NOT NULL DEFAULT NOW(),
    actualizado_por_id        INT          REFERENCES usuarios(id)
);

INSERT INTO configuracion (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ─── Tesorería: la cuota social tiene su propia cuenta de ingreso ──
INSERT INTO cuentas (nombre, tipo, clave) VALUES ('Cuotas sociales', 'ingreso', 'cuota_social')
ON CONFLICT DO NOTHING;

-- ─── Permiso nuevo: precios y reglas ─────────────────────────
-- Lo reciben los roles que ya podían generar y anular cuotas. Si después el club se lo
-- quita a un rol, volver a correr este script no se lo devuelve.
INSERT INTO rol_permisos (rol_id, permiso)
SELECT rp.rol_id, 'cuotas.configurar'
  FROM rol_permisos rp
 WHERE rp.permiso = 'cuotas.ajustar' AND rp.activo
ON CONFLICT DO NOTHING;

-- Si la aplicación se conecta con un usuario que no es el dueño de las tablas:
-- GRANT SELECT, INSERT, UPDATE ON precios, configuracion TO tu_usuario;
-- GRANT USAGE, SELECT ON SEQUENCE precios_id_seq TO tu_usuario;

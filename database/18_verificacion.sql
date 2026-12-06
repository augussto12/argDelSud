-- =====================================================
-- 18_verificacion.sql — Transferencias a verificar
-- =====================================================
-- Un cobro por transferencia se anota cuando la familia muestra el comprobante, pero la plata
-- todavía no se vio en el banco. Desde ahora ese cobro queda «a verificar» hasta que tesorería
-- lo tilda contra el banco:
--
--   · medios_pago.requiere_verificacion → qué medios de cobro pasan por la verificación.
--     Arranca en «sí» para la transferencia; el club lo cambia desde Cuentas y cajas.
--   · recibo_medios.estado → 'acreditado' o 'a_verificar', con quién lo verificó y cuándo.
--
-- El recibo se emite igual y la cuota queda pagada: lo que cambia es que tesorería tiene la
-- lista de lo que falta confirmar. Si la transferencia no llegó, se anula el recibo (como
-- cualquier cobro mal cargado) y las cuotas vuelven a quedar pendientes.
--
-- Regla que cuida la base: de un medio de pago de un recibo lo único que se puede cambiar
-- es pasarlo de «a verificar» a «acreditado». El importe, el medio y la caja no se tocan.
--
-- ⚠️  Correr ANTES de deployar el backend nuevo y DESPUÉS de 17_cierres.sql: sin estas
--     columnas el backend no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez) y no modifica datos existentes: los cobros
-- anteriores quedan como acreditados.

SET search_path TO argentinos_del_sud;

-- ─── Qué medios se verifican ─────────────────────────────────
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'argentinos_del_sud' AND table_name = 'medios_pago' AND column_name = 'requiere_verificacion'
    ) THEN
        ALTER TABLE medios_pago ADD COLUMN requiere_verificacion BOOLEAN NOT NULL DEFAULT FALSE;
        -- Solo la primera vez: si después el club lo cambia, volver a correr el script no lo pisa
        UPDATE medios_pago SET requiere_verificacion = TRUE WHERE clave = 'transferencia';
    END IF;
END $$;

-- ─── Estado de cada medio de un recibo ───────────────────────
ALTER TABLE recibo_medios
    ADD COLUMN IF NOT EXISTS estado           VARCHAR(15) NOT NULL DEFAULT 'acreditado',
    ADD COLUMN IF NOT EXISTS verificado_por_id INTEGER REFERENCES usuarios (id),
    ADD COLUMN IF NOT EXISTS verificado_at    TIMESTAMP(6);

ALTER TABLE recibo_medios DROP CONSTRAINT IF EXISTS recibo_medios_estado_check;
ALTER TABLE recibo_medios ADD CONSTRAINT recibo_medios_estado_check
    CHECK (estado IN ('acreditado', 'a_verificar'));

-- La lista de pendientes es chica: un índice solo sobre lo que falta verificar
CREATE INDEX IF NOT EXISTS idx_recibo_medios_a_verificar ON recibo_medios (recibo_id) WHERE estado = 'a_verificar';
-- Para avisar cuando se repite un número de operación
CREATE INDEX IF NOT EXISTS idx_recibo_medios_operacion ON recibo_medios (LOWER(numero_operacion)) WHERE numero_operacion IS NOT NULL;

-- Un medio de pago de un recibo no se modifica ni se borra. La única excepción es la
-- verificación: pasar de «a verificar» a «acreditado», anotando quién y cuándo.
CREATE OR REPLACE FUNCTION recibo_medios_inmutables() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'UPDATE'
       AND OLD.estado = 'a_verificar' AND NEW.estado = 'acreditado'
       AND NEW.id = OLD.id AND NEW.recibo_id = OLD.recibo_id AND NEW.medio = OLD.medio
       AND NEW.monto = OLD.monto AND NEW.caja_id = OLD.caja_id
       AND NEW.numero_operacion IS NOT DISTINCT FROM OLD.numero_operacion THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Los medios de pago de un recibo no se modifican ni se borran: solo se puede acreditar uno que estaba a verificar.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_recibo_medios_inmutables ON recibo_medios;
CREATE TRIGGER trg_recibo_medios_inmutables
    BEFORE UPDATE OR DELETE ON recibo_medios
    FOR EACH ROW EXECUTE FUNCTION recibo_medios_inmutables();

-- ─── Permiso nuevo: verificar transferencias ─────────────────
-- Lo reciben los roles que ya podían anular movimientos de tesorería. Si después el club se
-- lo quita a un rol, volver a correr este script no se lo devuelve.
INSERT INTO rol_permisos (rol_id, permiso)
SELECT rp.rol_id, 'tesoreria.verificar'
  FROM rol_permisos rp
 WHERE rp.permiso = 'tesoreria.anular' AND rp.activo
ON CONFLICT DO NOTHING;

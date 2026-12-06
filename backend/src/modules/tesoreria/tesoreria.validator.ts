import { z } from "zod";
import { fechaISO, textoOpcional, textoRequerido } from "../../shared/utils/zodHelpers";

const id = z.number().int().positive();
const monto = z.number({ message: "El monto es requerido" }).positive("El monto tiene que ser mayor a cero").max(999_999_999, "Monto demasiado grande");

export const COMPROBANTES = ["factura", "ticket", "recibo", "sin_comprobante"] as const;

export const crearMovimientoSchema = z
    .object({
        tipo: z.enum(["ingreso", "egreso", "transferencia"], { message: "Tipo de movimiento inválido" }),
        fecha: fechaISO().optional(),
        monto,
        cuenta_id: id.nullable().optional(),
        caja_id: id,
        caja_destino_id: id.nullable().optional(),
        centro_id: id.nullable().optional(),
        descripcion: textoOpcional(300),
        comprobante_tipo: z.enum(COMPROBANTES, { message: "Comprobante inválido" }).nullable().optional(),
        comprobante_numero: textoOpcional(40),
    })
    .superRefine((m, ctx) => {
        if (m.tipo === "transferencia") {
            if (!m.caja_destino_id) ctx.addIssue({ code: "custom", path: ["caja_destino_id"], message: "Elegí a qué caja va la plata" });
            else if (m.caja_destino_id === m.caja_id) ctx.addIssue({ code: "custom", path: ["caja_destino_id"], message: "La caja de destino tiene que ser otra" });
        } else if (!m.cuenta_id) {
            ctx.addIssue({ code: "custom", path: ["cuenta_id"], message: "Elegí la cuenta" });
        }
    });

export const anularMovimientoSchema = z.object({
    motivo: textoRequerido(3, 300, "Contá por qué se anula"),
});

// ─── Compromisos a pagar ─────────────────────────────
const repeticion = z.enum(["ninguna", "mensual"], { message: "Repetición inválida" });

export const crearCompromisoSchema = z.object({
    concepto: textoRequerido(2, 120, "Contá qué hay que pagar"),
    proveedor: textoOpcional(120),
    cuenta_id: id,
    centro_id: id.nullable().optional(),
    monto,
    vencimiento: fechaISO("Indicá cuándo vence"),
    repeticion: repeticion.optional(),
    observaciones: textoOpcional(300),
});

export const editarCompromisoSchema = z.object({
    concepto: textoRequerido(2, 120, "Contá qué hay que pagar").optional(),
    proveedor: textoOpcional(120),
    cuenta_id: id.optional(),
    centro_id: id.nullable().optional(),
    monto: monto.optional(),
    vencimiento: fechaISO("Indicá cuándo vence").optional(),
    repeticion: repeticion.optional(),
    observaciones: textoOpcional(300),
    activo: z.boolean().optional(),
});

export const pagarCompromisoSchema = z.object({
    caja_id: id,
    // Sin indicar: el monto del compromiso. Sirve para cuando la factura vino por otro importe.
    monto: monto.optional(),
    fecha: fechaISO().optional(),
});

// ─── Cierres ─────────────────────────────────────────
export const cerrarMesSchema = z.object({
    anio: z.number().int().min(2020, "Año inválido").max(2100, "Año inválido"),
    mes: z.number().int().min(1, "Mes inválido").max(12, "Mes inválido"),
    observaciones: textoOpcional(500),
});

export const reabrirMesSchema = z.object({
    motivo: textoRequerido(5, 300, "Contá por qué se reabre el mes"),
});

export const arqueoSchema = z.object({
    caja_id: id,
    // Lo que se contó. En una cuenta bancaria puede ser negativo (descubierto); en efectivo, no.
    saldo_contado: z.number({ message: "Ingresá cuánto hay" }).min(-999_999_999, "Monto inválido").max(999_999_999, "Monto demasiado grande"),
    // Si hay diferencia: registrarla como sobrante o faltante (el saldo queda igual a lo contado)
    registrar_diferencia: z.boolean().optional(),
    observaciones: textoOpcional(300),
});

export const anularArqueoSchema = z.object({
    motivo: textoRequerido(3, 300, "Contá por qué se anula"),
});

export const crearCuentaSchema = z.object({
    nombre: textoRequerido(2, 80, "El nombre es requerido"),
    tipo: z.enum(["ingreso", "egreso"], { message: "Tipo de cuenta inválido" }),
    padre_id: id.nullable().optional(),
});

export const editarCuentaSchema = z.object({
    nombre: textoRequerido(2, 80, "El nombre es requerido").optional(),
    padre_id: id.nullable().optional(),
    activo: z.boolean().optional(),
});

const tipoCaja = z.enum(["efectivo", "banco", "billetera"], { message: "Tipo de caja inválido" });
const saldoInicial = z.number().min(-999_999_999).max(999_999_999);

export const crearCajaSchema = z.object({
    nombre: textoRequerido(2, 60, "El nombre es requerido"),
    tipo: tipoCaja,
    saldo_inicial: saldoInicial.optional(),
    fecha_saldo_inicial: fechaISO().optional(),
});

export const editarCajaSchema = z.object({
    nombre: textoRequerido(2, 60, "El nombre es requerido").optional(),
    tipo: tipoCaja.optional(),
    saldo_inicial: saldoInicial.optional(),
    fecha_saldo_inicial: fechaISO().optional(),
    activo: z.boolean().optional(),
});

export const crearCentroSchema = z.object({ nombre: textoRequerido(2, 80, "El nombre es requerido") });

export const editarCentroSchema = z.object({
    nombre: textoRequerido(2, 80, "El nombre es requerido").optional(),
    activo: z.boolean().optional(),
});

export const editarMedioSchema = z
    .object({
        caja_id: id.optional(),
        // Los cobros con este medio quedan «a verificar» hasta que tesorería los confirma contra el banco
        requiere_verificacion: z.boolean().optional(),
    })
    .refine((m) => m.caja_id !== undefined || m.requiere_verificacion !== undefined, { message: "No hay nada para cambiar" });

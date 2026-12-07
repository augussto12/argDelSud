import prisma from "../../prismaClient";
import { fechaAISO, fechaISOEnArgentina } from "../../shared/utils/fechas";
import { descripcionDeGrupo } from "../cuotas/generacion.service";

/**
 * Todos los datos del club, en hojas listas para una planilla.
 *
 * Los datos son del club y los puede descargar cuando quiera: socios, familias, actividades,
 * cuotas, recibos, tesorería y asistencia, también lo dado de baja y lo anulado. No salen
 * contraseñas ni nada que sirva para entrar al sistema.
 */

export type Celda = string | number | null;

export interface Hoja {
    nombre: string;
    columnas: string[];
    filas: Celda[][];
}

const siNo = (valor: boolean): string => (valor ? "Sí" : "No");
const fecha = (valor: Date | null | undefined): string | null => (valor ? fechaAISO(valor) : null);
const dia = (valor: Date | null | undefined): string | null => (valor ? fechaISOEnArgentina(valor) : null);
const plata = (valor: { toString(): string } | null | undefined): number | null => (valor === null || valor === undefined ? null : Number(valor.toString()));
const hora = (valor: Date): string => valor.toISOString().substring(11, 16);

const DIAS = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

export async function exportarTodo(): Promise<{ generado: string; hojas: Hoja[] }> {
    const [
        familias, responsables, alumnos, profesores, talleres, inscripciones, cuotas, recibos, pagos,
        movimientos, cuentas, cajas, centros, descuentos, precios, compromisos, asistencias, usuarios, dias,
    ] = await Promise.all([
        prisma.familia.findMany({ orderBy: { id: "asc" } }),
        prisma.responsable.findMany({ orderBy: [{ familia_id: "asc" }, { id: "asc" }] }),
        prisma.alumno.findMany({ orderBy: [{ apellido: "asc" }, { nombre: "asc" }, { id: "asc" }] }),
        prisma.profesor.findMany({ orderBy: [{ apellido: "asc" }, { nombre: "asc" }] }),
        prisma.taller.findMany({
            orderBy: { id: "asc" },
            include: {
                disciplina: { select: { nombre: true } }, nivel: { select: { nombre: true } },
                profesor: { select: { nombre: true, apellido: true } },
                tallerDias: { where: { activo: true }, orderBy: { dia_id: "asc" } },
            },
        }),
        prisma.inscripcion.findMany({ orderBy: { id: "asc" } }),
        prisma.cuota.findMany({ orderBy: [{ anio: "asc" }, { mes: "asc" }, { id: "asc" }] }),
        prisma.recibo.findMany({
            orderBy: { numero: "asc" },
            include: {
                medios: { orderBy: { id: "asc" }, select: { medio: true, monto: true, numero_operacion: true, estado: true } },
                registrado_por: { select: { nombre: true } }, anulado_por: { select: { nombre: true } },
            },
        }),
        prisma.pago.findMany({ orderBy: { id: "asc" }, include: { recibo: { select: { numero: true } } } }),
        prisma.movimiento.findMany({
            orderBy: [{ fecha: "asc" }, { id: "asc" }],
            include: { registrado_por: { select: { nombre: true } }, recibo: { select: { numero: true } } },
        }),
        prisma.cuenta.findMany({ orderBy: { id: "asc" } }),
        prisma.caja.findMany({ orderBy: { id: "asc" } }),
        prisma.centro.findMany({ orderBy: { id: "asc" } }),
        prisma.descuentoAsignado.findMany({ orderBy: { id: "asc" }, include: { tipo: { select: { nombre: true, porcentaje: true, clase: true } } } }),
        prisma.precio.findMany({
            orderBy: [{ vigente_desde: "asc" }, { id: "asc" }],
            include: { disciplina: { select: { nombre: true } }, nivel: { select: { nombre: true } } },
        }),
        prisma.compromiso.findMany({ orderBy: { vencimiento: "asc" } }),
        prisma.asistencia.findMany({ orderBy: [{ fecha: "asc" }, { taller_id: "asc" }, { id: "asc" }] }),
        prisma.usuario.findMany({
            orderBy: { id: "asc" },
            // Nada que sirva para entrar: ni la contraseña ni los datos de los dos pasos
            select: { nombre: true, email: true, activo: true, creado_at: true, ultimo_ingreso_at: true, totp_activo: true, rol: { select: { nombre: true } } },
        }),
        prisma.dia.findMany(),
    ]);

    const familiaDe = new Map(familias.map((f) => [f.id, f.nombre]));
    const socioDe = new Map(alumnos.map((a) => [a.id, `${a.apellido}, ${a.nombre}`]));
    const familiaDelSocio = new Map(alumnos.map((a) => [a.id, a.familia_id ? familiaDe.get(a.familia_id) ?? null : null]));
    const grupoDe = new Map(talleres.map((t) => [t.id, descripcionDeGrupo(t)]));
    const cuentaDe = new Map(cuentas.map((c) => [c.id, c.nombre]));
    const cajaDe = new Map(cajas.map((c) => [c.id, c.nombre]));
    const centroDe = new Map(centros.map((c) => [c.id, c.nombre]));
    const inscripcionDe = new Map(inscripciones.map((i) => [i.id, i]));
    const cuotaDe = new Map(cuotas.map((c) => [c.id, c]));
    const nombreDelDia = new Map(dias.map((d) => [d.id, d.nombre ?? DIAS[d.id] ?? String(d.id)]));

    const de = <T>(mapa: Map<number, T>, id: number | null | undefined): T | null => (id === null || id === undefined ? null : mapa.get(id) ?? null);

    const hojas: Hoja[] = [
        {
            nombre: "Socios",
            columnas: ["N.º", "Apellido", "Nombre", "Documento", "Nacimiento", "Familia", "Teléfono", "Dirección", "Notas", "Activo", "Alta"],
            filas: alumnos.map((a) => [a.id, a.apellido, a.nombre, a.dni, fecha(a.fecha_nacimiento), de(familiaDe, a.familia_id), a.telefono, a.direccion, a.notas, siNo(a.activo), dia(a.creado_at)]),
        },
        {
            nombre: "Familias",
            columnas: ["N.º", "Familia", "Dirección", "Notas", "Activa", "Alta"],
            filas: familias.map((f) => [f.id, f.nombre, f.direccion, f.notas, siNo(f.activo), dia(f.creado_at)]),
        },
        {
            nombre: "Responsables",
            columnas: ["Familia", "Nombre", "Documento", "Teléfono", "Mail", "Parentesco", "Titular", "Activo"],
            filas: responsables.map((r) => [de(familiaDe, r.familia_id), r.nombre, r.dni, r.telefono, r.email, r.parentesco, siNo(r.es_titular), siNo(r.activo)]),
        },
        {
            nombre: "Actividades",
            columnas: ["N.º", "Actividad", "Disciplina", "Nivel", "Profesor", "Días y horarios", "Cupo", "Complementaria", "Desde", "Hasta", "Activa"],
            filas: talleres.map((t) => [
                t.id, descripcionDeGrupo(t), t.disciplina?.nombre ?? null, t.nivel?.nombre ?? null, `${t.profesor.apellido}, ${t.profesor.nombre}`,
                t.tallerDias.map((d) => `${nombreDelDia.get(d.dia_id)} ${hora(d.hora_inicio)} a ${hora(d.hora_fin)}`).join(" · "),
                t.cupo_maximo, siNo(t.complementario), fecha(t.fecha_inicio), fecha(t.fecha_fin), siNo(t.activo),
            ]),
        },
        {
            nombre: "Inscripciones",
            columnas: ["Socio", "Actividad", "Desde", "Activa"],
            filas: inscripciones.map((i) => [de(socioDe, i.alumno_id), de(grupoDe, i.taller_id), fecha(i.fecha_inscripcion), siNo(i.activa)]),
        },
        {
            nombre: "Cuotas",
            columnas: ["N.º", "Socio", "Familia", "Concepto", "Descripción", "Mes", "Año", "Vencimiento", "Importe", "Descuento", "A pagar", "Por qué el descuento", "Estado"],
            filas: cuotas.map((c) => [
                c.id, de(socioDe, c.alumno_id), de(familiaDelSocio, c.alumno_id), c.concepto,
                c.descripcion ?? de(grupoDe, de(inscripcionDe, c.inscripcion_id)?.taller_id), c.mes, c.anio, fecha(c.vencimiento),
                plata(c.monto_original), plata(c.descuento_aplicado), plata(c.monto_final), c.descuento_detalle, c.estado,
            ]),
        },
        {
            nombre: "Recibos",
            columnas: ["Número", "Fecha", "Familia", "Total", "Cómo pagó", "Lo cobró", "Observaciones", "Anulado", "Motivo de la anulación", "Lo anuló"],
            filas: recibos.map((r) => [
                r.numero, fecha(r.fecha), de(familiaDe, r.familia_id), plata(r.total),
                r.medios.map((m) => `${m.medio} ${plata(m.monto)}${m.numero_operacion ? ` (operación ${m.numero_operacion})` : ""}${m.estado === "a_verificar" ? " a verificar" : ""}`).join(" + "),
                r.registrado_por?.nombre ?? null, r.observaciones, siNo(r.anulado), r.motivo_anulacion, r.anulado_por?.nombre ?? null,
            ]),
        },
        {
            nombre: "Pagos",
            columnas: ["Recibo", "Cuota N.º", "Socio", "Mes", "Año", "Importe", "Medio", "Fecha", "Anulado"],
            filas: pagos.map((p) => {
                const cuota = cuotaDe.get(p.cuota_id);
                return [p.recibo?.numero ?? null, p.cuota_id, de(socioDe, cuota?.alumno_id), cuota?.mes ?? null, cuota?.anio ?? null, plata(p.monto_abonado), p.metodo_pago, dia(p.creado_at), siNo(p.anulado)];
            }),
        },
        {
            nombre: "Movimientos",
            columnas: ["N.º", "Fecha", "Tipo", "Cuenta", "Caja", "Caja de destino", "Centro", "Importe", "Descripción", "Origen", "Comprobante", "Recibo", "Anula al N.º", "Motivo", "Lo cargó"],
            filas: movimientos.map((m) => [
                m.id, fecha(m.fecha), m.tipo, de(cuentaDe, m.cuenta_id), de(cajaDe, m.caja_id), de(cajaDe, m.caja_destino_id), de(centroDe, m.centro_id), plata(m.monto),
                m.descripcion, m.origen, [m.comprobante_tipo, m.comprobante_numero].filter(Boolean).join(" ") || null, m.recibo?.numero ?? null, m.revierte_id, m.motivo,
                m.registrado_por?.nombre ?? null,
            ]),
        },
        {
            nombre: "Cuentas y cajas",
            columnas: ["Qué es", "Nombre", "Tipo", "Saldo inicial", "Desde", "Activa"],
            filas: [
                ...cuentas.map((c): Celda[] => ["Cuenta", c.nombre, c.tipo, null, null, siNo(c.activo)]),
                ...cajas.map((c): Celda[] => ["Caja", c.nombre, c.tipo, plata(c.saldo_inicial), fecha(c.fecha_saldo_inicial), siNo(c.activo)]),
                ...centros.map((c): Celda[] => ["Centro", c.nombre, null, null, null, siNo(c.activo)]),
            ],
        },
        {
            nombre: "A pagar",
            columnas: ["Concepto", "Proveedor", "Cuenta", "Centro", "Importe", "Vencimiento", "Se repite", "Estado", "Observaciones", "Activo"],
            filas: compromisos.map((c) => [c.concepto, c.proveedor, de(cuentaDe, c.cuenta_id), de(centroDe, c.centro_id), plata(c.monto), fecha(c.vencimiento), c.repeticion, c.estado, c.observaciones, siNo(c.activo)]),
        },
        {
            nombre: "Descuentos y becas",
            columnas: ["Tipo", "Familia", "Socio", "Actividad", "Porcentaje", "Monto fijo", "Desde", "Hasta", "Motivo", "Activo"],
            filas: descuentos.map((d) => {
                const inscripcion = de(inscripcionDe, d.inscripcion_id);
                return [
                    d.tipo.nombre, de(familiaDe, d.familia_id), de(socioDe, d.alumno_id ?? inscripcion?.alumno_id), de(grupoDe, inscripcion?.taller_id),
                    plata(d.tipo.clase === "beca" ? d.porcentaje : d.tipo.porcentaje), plata(d.monto_fijo), fecha(d.fecha_inicio), fecha(d.fecha_fin), d.motivo, siNo(d.activo),
                ];
            }),
        },
        {
            nombre: "Precios",
            columnas: ["Concepto", "Disciplina", "Nivel", "Actividad", "Importe", "Vigente desde", "Activo"],
            filas: precios.map((p) => [p.concepto, p.disciplina?.nombre ?? null, p.nivel?.nombre ?? null, de(grupoDe, p.taller_id), plata(p.monto), fecha(p.vigente_desde), siNo(p.activo)]),
        },
        {
            nombre: "Profesores",
            columnas: ["Apellido", "Nombre", "Documento", "Teléfono", "Mail", "Especialidad", "Activo"],
            filas: profesores.map((p) => [p.apellido, p.nombre, p.dni, p.telefono, p.email, p.especialidad, siNo(p.activo)]),
        },
        {
            nombre: "Asistencia",
            columnas: ["Fecha", "Actividad", "Socio", "Presente"],
            filas: asistencias.map((a) => [fecha(a.fecha), de(grupoDe, a.taller_id), de(socioDe, a.alumno_id), siNo(a.presente)]),
        },
        {
            nombre: "Usuarios",
            columnas: ["Nombre", "Mail", "Rol", "Dos pasos", "Activo", "Alta", "Último ingreso"],
            filas: usuarios.map((u) => [u.nombre, u.email, u.rol.nombre, siNo(u.totp_activo), siNo(u.activo), dia(u.creado_at), dia(u.ultimo_ingreso_at)]),
        },
    ];

    return { generado: new Date().toISOString(), hojas };
}

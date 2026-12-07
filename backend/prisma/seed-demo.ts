/**
 * Datos de DEMO realistas: profesores, disciplinas con sus niveles, grupos, 60 alumnos en sus
 * familias, inscripciones, precios (con un aumento a mitad de temporada), descuentos y becas,
 * 9 meses de cuotas con sus pagos y 5 semanas de asistencia. Todo relativo a la fecha de hoy,
 * así el Dashboard y las Métricas se ven "vivos" el día de la presentación.
 *
 * Las cuotas se generan con la misma función que usa el sistema: los hermanos tienen su
 * descuento, cada cuota guarda la frase que lo explica y la cuota social va separada.
 *
 * Uso (desde backend/):
 *   npm run seed:demo                            → solo carga si la base no tiene alumnos
 *   npm run seed:demo -- --archivar=<nombre_db>  → da de BAJA LÓGICA lo que haya (no borra nada) y carga la demo al lado
 *   npm run seed:demo -- --reset=<nombre_db>     → BORRA alumnos, talleres, cuotas, pagos, etc. y recarga
 *                                                  (solo para bases locales o de prueba)
 *   ... --portal-password=<clave>                → además crea un acceso de demo al Portal del Socio
 *                                                  (familia.demo@argdelsud.com) vinculado a dos hermanos
 *   ... --profesor-password=<clave>              → además crea el usuario de un profesor de la demo
 *                                                  (carlos.gomez@argdelsud.com, que dicta dos cursos)
 *   npm run seed:demo -- --solo-accesos --profesor-password=<clave> [--portal-password=<clave>]
 *                                                → NO carga ni toca datos: solo crea (o les renueva la clave a)
 *                                                  esos accesos de demo sobre lo que ya está cargado
 *
 * Nunca toca usuarios, roles ni días. --archivar y --reset exigen escribir el nombre de la base
 * (el que figura en DATABASE_URL) para que no se puedan correr por accidente.
 *
 * --archivar respeta la regla del sistema (nada se borra): desactiva alumnos, familias, profesores, talleres,
 * inscripciones, descuentos, accesos del portal y novedades, y anula las cuotas pendientes sin pagos.
 * Los pagos, las cuotas cobradas, las asistencias y la auditoría quedan como están.
 */
import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";
import { completarFamilias } from "../src/modules/familias/familias.service";
import { cargarContexto, generarCuotasDeFamilia } from "../src/modules/cuotas/generacion.service";
import { guardarPrecio, type DestinoPrecio } from "../src/modules/cuotas/precios.service";

const prisma = new PrismaClient();

// ─── Utilidades ──────────────────────────────────────────────

// Generador pseudoaleatorio con semilla fija: la demo sale igual cada vez que se carga
let semilla = 20260324;
const rand = () => {
    semilla = (semilla * 1664525 + 1013904223) % 4294967296;
    return semilla / 4294967296;
};
const elegir = <T>(lista: T[]): T => lista[Math.floor(rand() * lista.length)];
const entre = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;

const hoyAR = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
const [ANIO, MES, DIA] = hoyAR.split("-").map(Number);
const HOY = new Date(Date.UTC(ANIO, MES - 1, DIA));

const fechaUTC = (anio: number, mes: number, dia: number) => new Date(Date.UTC(anio, mes - 1, dia));
const horaUTC = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00.000Z`);
/** Período (mes/año) de hace `atras` meses. */
const periodo = (atras: number) => {
    const f = new Date(Date.UTC(ANIO, MES - 1 - atras, 1));
    return { mes: f.getUTCMonth() + 1, anio: f.getUTCFullYear() };
};
const diasDelMes = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

/** Hace cuántos meses arrancó la temporada (y desde cuándo hay cuotas). */
const MESES_TEMPORADA = 8;
/** Las becas de la demo rigen desde hace 5 meses. */
const MESES_BECA = 5;
/** Hace cuántos meses fue el aumento de precios. */
const MESES_AUMENTO = 3;
/** Día del mes en que vencen las cuotas de la demo. */
const DIA_VENCIMIENTO = 10;

// ─── Datos base ──────────────────────────────────────────────

const PROFESORES = [
    { nombre: "Carlos", apellido: "Gómez", dni: "30111222", especialidad: "Fútbol", telefono: "1155551111", email: "carlos.gomez@argdelsud.com" },
    { nombre: "María", apellido: "López", dni: "28333444", especialidad: "Vóley", telefono: "1155552222", email: "maria.lopez@argdelsud.com" },
    { nombre: "Roberto", apellido: "Fernández", dni: "32555666", especialidad: "Fútbol", telefono: "1155553333", email: "roberto.fernandez@argdelsud.com" },
    { nombre: "Luciana", apellido: "Martínez", dni: "31777888", especialidad: "Hockey", telefono: "1155554444", email: "luciana.martinez@argdelsud.com" },
    { nombre: "Pablo", apellido: "Díaz", dni: "29999000", especialidad: "Patín artístico", telefono: "1155555555", email: "pablo.diaz@argdelsud.com" },
    { nombre: "Soledad", apellido: "Ruiz", dni: "33444555", especialidad: "Boxeo", telefono: "1155556666", email: "soledad.ruiz@argdelsud.com" },
    { nombre: "Hernán", apellido: "Acosta", dni: "27888999", especialidad: "Fútbol", telefono: "1155557777", email: "hernan.acosta@argdelsud.com" },
];

const SEDES = [
    { nombre: "Sede Central", direccion: "Av. San Martín 1450" },
    { nombre: "Predio Las Lomas", direccion: "Camino de las Lomas km 3" },
];

/**
 * Disciplinas con su precio de actividad: [al arrancar la temporada, después del aumento].
 * Fútbol lo define por nivel; las demás tienen un precio único.
 */
const DISCIPLINAS: { nombre: string; precio?: [number, number]; niveles?: { nombre: string; precio: [number, number] }[]; cuentaPropia?: boolean }[] = [
    {
        nombre: "Fútbol", cuentaPropia: true,
        niveles: [
            { nombre: "Liga", precio: [31000, 35000] },
            { nombre: "Preliga", precio: [28000, 32000] },
            { nombre: "Academia", precio: [25000, 28000] },
        ],
    },
    { nombre: "Hockey", precio: [22000, 25000] },
    { nombre: "Vóley", precio: [21000, 24000] },
    { nombre: "Patín", precio: [21000, 24000] },
    { nombre: "Boxeo", precio: [20000, 23000] },
];
/** Cuota social: [al arrancar la temporada, después del aumento]. */
const CUOTA_SOCIAL: [number, number] = [9000, 10000];

type Horario = [string, string, string];
interface GrupoDemo {
    nombre: string;
    disciplina: string;
    nivel?: string;
    /** Categoría: año de nacimiento desde/hasta */
    anios?: [number, number];
    complementario?: boolean;
    sede: string;
    cupo: number;
    profe: string;
    dias: Horario[];
    /** Cuántos inscriptos se intenta cargar */
    objetivo: number;
}

// Las categorías de fútbol son por año de nacimiento y se calculan desde hoy
const GRUPOS: GrupoDemo[] = [
    { nombre: `Liga ${ANIO - 14}`, disciplina: "Fútbol", nivel: "Liga", anios: [ANIO - 14, ANIO - 14], sede: "Predio Las Lomas", cupo: 22, profe: "30111222", dias: [["Martes", "18:30", "20:00"], ["Jueves", "18:30", "20:00"]], objetivo: 11 },
    { nombre: `Liga ${ANIO - 12}`, disciplina: "Fútbol", nivel: "Liga", anios: [ANIO - 12, ANIO - 12], sede: "Predio Las Lomas", cupo: 22, profe: "30111222", dias: [["Lunes", "17:00", "18:30"], ["Miércoles", "17:00", "18:30"]], objetivo: 11 },
    { nombre: `Preliga ${ANIO - 13}`, disciplina: "Fútbol", nivel: "Preliga", anios: [ANIO - 13, ANIO - 13], sede: "Predio Las Lomas", cupo: 24, profe: "32555666", dias: [["Lunes", "18:30", "20:00"], ["Jueves", "17:00", "18:30"]], objetivo: 9 },
    { nombre: `Preliga ${ANIO - 10}`, disciplina: "Fútbol", nivel: "Preliga", anios: [ANIO - 10, ANIO - 10], sede: "Sede Central", cupo: 24, profe: "32555666", dias: [["Martes", "17:00", "18:30"], ["Viernes", "17:00", "18:30"]], objetivo: 9 },
    { nombre: `Academia ${ANIO - 8} y ${ANIO - 7}`, disciplina: "Fútbol", nivel: "Academia", anios: [ANIO - 8, ANIO - 7], sede: "Sede Central", cupo: 20, profe: "27888999", dias: [["Miércoles", "18:30", "19:30"], ["Sábado", "10:00", "11:30"]], objetivo: 9 },
    { nombre: "Arqueros", disciplina: "Fútbol", complementario: true, sede: "Predio Las Lomas", cupo: 12, profe: "27888999", dias: [["Viernes", "18:30", "19:30"]], objetivo: 5 },
    { nombre: "Hockey Femenino", disciplina: "Hockey", sede: "Predio Las Lomas", cupo: 22, profe: "31777888", dias: [["Miércoles", "18:30", "20:00"], ["Viernes", "18:30", "20:00"]], objetivo: 13 },
    { nombre: "Vóley Mixto", disciplina: "Vóley", sede: "Sede Central", cupo: 24, profe: "28333444", dias: [["Martes", "17:00", "18:30"], ["Viernes", "17:00", "18:30"]], objetivo: 12 },
    { nombre: "Patín Artístico", disciplina: "Patín", sede: "Sede Central", cupo: 18, profe: "29999000", dias: [["Martes", "16:00", "17:00"], ["Sábado", "10:00", "11:30"]], objetivo: 9 },
    { nombre: "Boxeo Recreativo", disciplina: "Boxeo", sede: "Sede Central", cupo: 16, profe: "33444555", dias: [["Lunes", "19:00", "20:30"], ["Jueves", "19:00", "20:30"]], objetivo: 8 },
];

const NOMBRES_M = ["Mateo", "Bautista", "Tomás", "Joaquín", "Felipe", "Benjamín", "Santino", "Lautaro", "Thiago", "Valentín", "Franco", "Ignacio", "Agustín", "Lucas", "Nicolás", "Juan Cruz", "Simón", "Facundo", "Bruno", "Dante", "Ramiro", "Máximo", "Gael", "Emiliano"];
const NOMBRES_F = ["Valentina", "Catalina", "Sofía", "Martina", "Delfina", "Emma", "Isabella", "Olivia", "Mía", "Julieta", "Camila", "Renata", "Lola", "Abril", "Pilar", "Josefina", "Malena", "Guadalupe", "Zoe", "Morena", "Alma", "Victoria", "Jazmín", "Ámbar"];
const APELLIDOS = ["Rodríguez", "Pérez", "García", "Sánchez", "González", "Ramírez", "Torres", "Álvarez", "Herrera", "Castro", "Romero", "Suárez", "Molina", "Ortiz", "Silva", "Rojas", "Medina", "Aguirre", "Benítez", "Cabrera", "Vega", "Ríos", "Núñez", "Peralta", "Domínguez", "Giménez", "Sosa", "Ledesma", "Figueroa", "Ponce"];
const NOMBRES_TUTOR = ["Laura", "Marcos", "Silvia", "Diego", "Paula", "Andrés", "Cecilia", "Ricardo", "Marcela", "Gustavo", "Verónica", "Sergio", "Natalia", "Fernando", "Gabriela", "Javier"];
const CALLES = ["Av. San Martín", "Belgrano", "Rivadavia", "Mitre", "Sarmiento", "Castelli", "Moreno", "Las Heras", "Italia", "Alte. Brown", "Av. Colón", "Güemes", "Alsina", "Lavalle"];
const METODOS = ["efectivo", "efectivo", "efectivo", "transferencia", "transferencia", "debito"];

// ─── Accesos de demo ─────────────────────────────────────────

const argumento = (nombre: string) => process.argv.find((a) => a.startsWith(`--${nombre}=`))?.split("=")[1];

/** Acceso de una familia al Portal del Socio. El acceso es por familia: ve a todos sus socios. */
async function crearAccesoPortal(clave: string): Promise<string> {
    const rolSocio = await prisma.rol.findUnique({ where: { nombre: "socio" } });
    if (clave.length < 10) return "⚠️  Acceso al portal NO creado: la clave de --portal-password debe tener al menos 10 caracteres.";
    if (!rolSocio) return "⚠️  Acceso al portal NO creado: falta el rol \"socio\" (corré database/07_portal_socio.sql).";

    // Todos los socios con familia (los que carga este script nacen sin una)
    await completarFamilias();

    const SOCIOS = { where: { activo: true }, orderBy: { id: "asc" }, select: { nombre: true, apellido: true } } as const;
    const email = "familia.demo@argdelsud.com";
    const existente = await prisma.usuario.findUnique({
        where: { email },
        select: { familia: { select: { id: true, alumnos: SOCIOS } } },
    });
    // Si el acceso ya existe y su familia tiene socios activos, se conserva: solo se renueva la clave
    let familia = existente?.familia && existente.familia.alumnos.length > 0 ? existente.familia : null;
    if (!familia) {
        // Una familia con dos hermanos o más; si no hay ninguna, la primera con socios
        const candidatas = await prisma.familia.findMany({
            where: { activo: true, alumnos: { some: { activo: true } } },
            orderBy: { id: "asc" },
            select: { id: true, alumnos: SOCIOS },
        });
        familia = candidatas.find((f) => f.alumnos.length >= 2) ?? candidatas[0] ?? null;
    }
    if (!familia) return "⚠️  Acceso al portal NO creado: no hay alumnos cargados.";

    const password = await bcrypt.hash(clave, 12);
    const nombre = `Familia ${familia.alumnos[0].apellido}`;
    await prisma.usuario.upsert({
        where: { email },
        update: { password, activo: true, rol_id: rolSocio.id, nombre, familia_id: familia.id },
        create: { email, password, rol_id: rolSocio.id, nombre, familia_id: familia.id },
    });
    return `Portal del Socio: ${email} (clave: la que pasaste) → ${familia.alumnos.map((h) => `${h.nombre} ${h.apellido}`).join(" y ")}`;
}

/**
 * Usuario de un profesor de la demo. Un usuario con rol profesor ES el profesor:
 * queda con su ficha y ve solo sus cursos. Se usa el primero de la lista (dicta dos grupos).
 */
async function crearAccesoProfesor(clave: string): Promise<string> {
    const demo = PROFESORES[0];
    const rol = await prisma.rol.findUnique({ where: { nombre: "profesor" } });
    if (clave.length < 10) return "⚠️  Usuario del profesor NO creado: la clave de --profesor-password debe tener al menos 10 caracteres.";
    if (!rol) return "⚠️  Usuario del profesor NO creado: falta el rol \"profesor\" (corré `npm run seed`).";

    const ficha = await prisma.profesor.findUnique({
        where: { dni: demo.dni },
        include: { talleres: { where: { activo: true }, select: { nombre: true }, orderBy: { nombre: "asc" } } },
    });
    if (!ficha) return `⚠️  Usuario del profesor NO creado: ${demo.nombre} ${demo.apellido} no está cargado (primero hay que cargar la demo).`;

    const ocupada = await prisma.usuario.findFirst({ where: { profesor_id: ficha.id, email: { not: demo.email } }, select: { email: true } });
    if (ocupada) return `⚠️  Usuario del profesor NO creado: ${demo.nombre} ${demo.apellido} ya entra con otro usuario (${ocupada.email}).`;

    const password = await bcrypt.hash(clave, 12);
    const nombre = `${demo.nombre} ${demo.apellido}`;
    await prisma.usuario.upsert({
        where: { email: demo.email },
        update: { password, activo: true, rol_id: rol.id, nombre, profesor_id: ficha.id },
        create: { email: demo.email, password, rol_id: rol.id, nombre, profesor_id: ficha.id },
    });
    return `Profesor: ${demo.email} (clave: la que pasaste) → ${ficha.talleres.map((t) => t.nombre).join(" y ") || "sin cursos"}`;
}

async function main() {
    const url = new URL(process.env.DATABASE_URL ?? "");
    const nombreDb = url.pathname.replace("/", "");
    console.log(`\nBase de datos: ${nombreDb} en ${url.hostname}:${url.port || 5432}`);

    const resetArg = process.argv.find((a) => a.startsWith("--reset"));
    const archivarArg = process.argv.find((a) => a.startsWith("--archivar"));
    const clavePortal = argumento("portal-password");
    const claveProfesor = argumento("profesor-password");

    // Solo accesos: no carga ni toca datos, crea los usuarios de demo sobre lo que ya hay
    if (process.argv.includes("--solo-accesos")) {
        if (resetArg || archivarArg) {
            console.error("\n✖ --solo-accesos no se combina con --reset ni --archivar.\n");
            process.exit(1);
        }
        if (clavePortal === undefined && claveProfesor === undefined) {
            console.error("\n✖ Indicá qué acceso crear: --profesor-password=<clave> y/o --portal-password=<clave>\n");
            process.exit(1);
        }
        const lineas: string[] = [];
        if (claveProfesor !== undefined) lineas.push(await crearAccesoProfesor(claveProfesor));
        if (clavePortal !== undefined) {
            lineas.push(await crearAccesoPortal(clavePortal));
        }
        console.log(`\n✅ Accesos de demo (no se tocó ningún otro dato):\n   ${lineas.join("\n   ")}\n`);
        return;
    }

    const existentes = await prisma.alumno.count();

    if (resetArg && archivarArg) {
        console.error("\n✖ Elegí una sola opción: --archivar (no borra nada) o --reset (borra).\n");
        process.exit(1);
    }

    if (archivarArg) {
        if (archivarArg !== `--archivar=${nombreDb}`) {
            console.error(`\n✖ Para dar de baja lo actual y cargar la demo tenés que confirmar el nombre de la base:\n    npm run seed:demo -- --archivar=${nombreDb}\n`);
            process.exit(1);
        }
        console.log("Dando de baja (lógica) los datos actuales. No se borra nada...");
        const [accesos, novedades, descuentos, cuotas, inscripciones, talleres, profesores, alumnos] = await prisma.$transaction([
            prisma.usuarioAlumno.updateMany({ where: { activo: true }, data: { activo: false } }),
            prisma.novedad.updateMany({ where: { activo: true }, data: { activo: false } }),
            prisma.descuentoAsignado.updateMany({ where: { activo: true }, data: { activo: false } }),
            // Las cuotas con pagos vigentes no se tocan: son deuda o cobros reales
            prisma.cuota.updateMany({ where: { estado: "pendiente", pagos: { none: { anulado: false } } }, data: { estado: "anulada" } }),
            prisma.inscripcion.updateMany({ where: { activa: true }, data: { activa: false } }),
            prisma.taller.updateMany({ where: { activo: true }, data: { activo: false } }),
            prisma.profesor.updateMany({ where: { activo: true }, data: { activo: false } }),
            prisma.alumno.updateMany({ where: { activo: true }, data: { activo: false } }),
            prisma.familia.updateMany({ where: { activo: true }, data: { activo: false } }),
        ]);
        console.log(`   ${alumnos.count} alumnos, ${profesores.count} profesores y ${talleres.count} grupos desactivados · ${inscripciones.count} inscripciones y ${descuentos.count} descuentos dados de baja`);
        console.log(`   ${cuotas.count} cuotas pendientes anuladas · ${accesos.count} accesos del portal y ${novedades.count} novedades desactivados`);
    } else if (resetArg) {
        if (resetArg !== `--reset=${nombreDb}`) {
            console.error(`\n✖ Para borrar y recargar tenés que confirmar el nombre de la base:\n    npm run seed:demo -- --reset=${nombreDb}\n`);
            process.exit(1);
        }
        console.log("Borrando datos operativos (alumnos, grupos, cuotas, pagos, asistencias, descuentos, precios, auditoría)...");
        // Los movimientos de tesorería no se pueden borrar (lo impide un trigger). En una base
        // local, donde el usuario es dueño de las tablas, se lo apaga un momento para limpiar
        // los que vienen de cobros de cuotas. En producción esto falla, y está bien que falle.
        // Lo mismo con los pagos y los recibos: la base no deja borrarlos.
        const INMUTABLES: [string, string][] = [
            ["movimientos", "trg_movimientos_inmutables"], ["pagos", "trg_pagos_inmutables"],
            ["recibos", "trg_recibos_inmutables"], ["recibo_medios", "trg_recibo_medios_inmutables"],
            ["audit_logs", "trg_audit_logs_inmutables"],
        ];
        const candados = (accion: "DISABLE" | "ENABLE") =>
            INMUTABLES.map(([tabla, trigger]) => prisma.$executeRawUnsafe(`ALTER TABLE argentinos_del_sud.${tabla} ${accion} TRIGGER ${trigger}`));
        try {
            await prisma.$transaction([
                ...candados("DISABLE"),
                prisma.$executeRawUnsafe("DELETE FROM argentinos_del_sud.movimientos WHERE revierte_id IS NOT NULL AND (pago_id IS NOT NULL OR recibo_id IS NOT NULL)"),
                prisma.$executeRawUnsafe("DELETE FROM argentinos_del_sud.movimientos WHERE pago_id IS NOT NULL OR recibo_id IS NOT NULL"),
                prisma.pago.deleteMany(),
                prisma.reciboMedio.deleteMany(),
                prisma.recibo.deleteMany(),
                prisma.contador.updateMany({ where: { clave: "recibo" }, data: { valor: 0 } }),
                ...candados("ENABLE"),
            ]);
        } catch {
            console.error("\n✖ No se pudieron limpiar los cobros y sus movimientos de tesorería (hace falta ser dueño de las tablas).\n  --reset es solo para bases locales o de prueba. Usá --archivar, que no borra nada.\n");
            process.exit(1);
        }
        await prisma.$transaction([
            prisma.usuarioAlumno.deleteMany(),
            prisma.novedad.deleteMany(),
            prisma.asistencia.deleteMany(),
            prisma.cuota.deleteMany(),
            prisma.descuentoAsignado.deleteMany(),
            prisma.beca.deleteMany(),
            prisma.inscripcion.deleteMany(),
            prisma.tallerDia.deleteMany(),
            prisma.precio.deleteMany(),
            prisma.taller.deleteMany(),
            prisma.nivel.deleteMany(),
            prisma.disciplina.deleteMany(),
            prisma.sede.deleteMany(),
            // Los usuarios no se borran: se les suelta la ficha para poder borrar los profesores
            prisma.usuario.updateMany({ where: { profesor_id: { not: null } }, data: { profesor_id: null } }),
            prisma.profesor.deleteMany(),
            prisma.alumno.deleteMany(),
            // Los accesos del portal no se borran: se les suelta la familia para poder borrarlas
            prisma.usuario.updateMany({ where: { familia_id: { not: null } }, data: { familia_id: null } }),
            prisma.responsable.deleteMany(),
            prisma.familia.deleteMany(),
            prisma.auditLog.deleteMany(),
        ]);
    } else if (existentes > 0) {
        console.error(`\n✖ La base ya tiene ${existentes} alumnos. No se cargó nada.\n  Para darlos de baja (sin borrar nada) y cargar la demo al lado:\n    npm run seed:demo -- --archivar=${nombreDb}\n`);
        process.exit(1);
    }

    const admin = await prisma.usuario.findFirst({ where: { activo: true, rol: { nombre: "superadmin" } }, orderBy: { id: "asc" } });
    if (!admin) throw new Error("No hay ningún superadmin. Corré primero `npm run seed`.");

    const dias = await prisma.dia.findMany();
    const diaId = new Map(dias.map((d) => [d.nombre, d.id]));
    if (diaId.size < 7) throw new Error("Falta el catálogo de días. Corré primero `npm run seed`.");

    const tipos = await prisma.tipoDescuento.findMany({ where: { activo: true } });
    const tipoBeca = tipos.find((t) => t.clase === "beca");
    const tipoComision = tipos.find((t) => t.nombre === "Comisión directiva");
    if (!tipoBeca) throw new Error("Faltan los tipos de descuento. Corré primero database/14_descuentos.sql.");

    // De acá en adelante se trabaja solo con las filas que carga este script: si la base
    // ya tenía datos (modo --archivar), los anteriores no se mezclan con la demo.

    // ─── Profesores ───
    // El DNI es único: si el profesor ya existía se lo reactiva en vez de duplicarlo
    for (const p of PROFESORES) {
        await prisma.profesor.upsert({ where: { dni: p.dni }, update: { ...p, activo: true }, create: p });
    }
    const profes = new Map(
        (await prisma.profesor.findMany({ where: { dni: { in: PROFESORES.map((p) => p.dni) } } })).map((p) => [p.dni, p.id]),
    );

    // ─── Sedes, disciplinas y niveles ───
    // El nombre es único: si ya existían se reactivan
    const sedeId = new Map<string, number>();
    for (const s of SEDES) {
        const sede = await prisma.sede.upsert({ where: { nombre: s.nombre }, update: { activo: true }, create: s });
        sedeId.set(s.nombre, sede.id);
    }

    const disciplinaId = new Map<string, number>();
    const nivelId = new Map<string, number>();
    for (const d of DISCIPLINAS) {
        // Fútbol lleva su propia cuenta de ingreso y su centro: así tesorería ve cuánto deja
        let cuenta_id: number | null = null;
        let centro_id: number | null = null;
        if (d.cuentaPropia) {
            const cuenta = await prisma.cuenta.upsert({
                where: { tipo_nombre: { tipo: "ingreso", nombre: d.nombre } },
                update: { activo: true },
                create: { nombre: d.nombre, tipo: "ingreso" },
            });
            const centro = await prisma.centro.upsert({ where: { nombre: d.nombre }, update: { activo: true }, create: { nombre: d.nombre } });
            cuenta_id = cuenta.id;
            centro_id = centro.id;
        }
        const disciplina = await prisma.disciplina.upsert({
            where: { nombre: d.nombre },
            update: { activo: true, cuenta_id, centro_id },
            create: { nombre: d.nombre, cuenta_id, centro_id },
        });
        disciplinaId.set(d.nombre, disciplina.id);
        for (const [i, n] of (d.niveles ?? []).entries()) {
            const nivel = await prisma.nivel.upsert({
                where: { disciplina_id_nombre: { disciplina_id: disciplina.id, nombre: n.nombre } },
                update: { activo: true, orden: i + 1 },
                create: { disciplina_id: disciplina.id, nombre: n.nombre, orden: i + 1 },
            });
            nivelId.set(`${d.nombre}/${n.nombre}`, nivel.id);
        }
    }

    // ─── Precios: los del arranque de la temporada y un aumento hace 3 meses ───
    const inicio = periodo(MESES_TEMPORADA);
    const aumento = periodo(MESES_AUMENTO);
    const fechaInicio = fechaUTC(inicio.anio, inicio.mes, 1);
    const fechaAumento = fechaUTC(aumento.anio, aumento.mes, 1);
    const cargarPrecio = async (destino: DestinoPrecio, [antes, despues]: [number, number]) => {
        await guardarPrecio(prisma, destino, antes, fechaInicio, admin.id);
        await guardarPrecio(prisma, destino, despues, fechaAumento, admin.id);
    };
    await cargarPrecio({ concepto: "social" }, CUOTA_SOCIAL);
    for (const d of DISCIPLINAS) {
        if (d.precio) await cargarPrecio({ concepto: "actividad", disciplina_id: disciplinaId.get(d.nombre)! }, d.precio);
        for (const n of d.niveles ?? []) {
            await cargarPrecio({ concepto: "actividad", nivel_id: nivelId.get(`${d.nombre}/${n.nombre}`)! }, n.precio);
        }
    }

    // ─── Grupos ───
    const idsTalleres: number[] = [];
    for (const g of GRUPOS) {
        const creado = await prisma.taller.create({
            data: {
                nombre: g.nombre, cupo_maximo: g.cupo,
                profesor_id: profes.get(g.profe)!, fecha_inicio: fechaInicio,
                disciplina_id: disciplinaId.get(g.disciplina)!,
                nivel_id: g.nivel ? nivelId.get(`${g.disciplina}/${g.nivel}`)! : null,
                anio_desde: g.anios?.[0] ?? null, anio_hasta: g.anios?.[1] ?? null,
                sede_id: sedeId.get(g.sede)!,
                complementario: g.complementario ?? false,
                tallerDias: { create: g.dias.map(([dia, hi, hf]) => ({ dia_id: diaId.get(dia)!, hora_inicio: horaUTC(hi), hora_fin: horaUTC(hf) })) },
            },
            select: { id: true },
        });
        idsTalleres.push(creado.id);
    }
    const talleres = await prisma.taller.findMany({
        where: { id: { in: idsTalleres } },
        orderBy: { id: "asc" },
        include: { tallerDias: { include: { dia: true } } },
    });
    const tallerPorNombre = new Map(talleres.map((t) => [t.nombre, t]));

    // ─── Alumnos ───
    const usados = new Set<string>();
    const alumnosData = Array.from({ length: 60 }, (_, i) => {
        const mujer = i % 2 === 1;
        let nombre: string, apellido: string;
        do {
            nombre = elegir(mujer ? NOMBRES_F : NOMBRES_M);
            apellido = elegir(APELLIDOS);
        } while (usados.has(`${nombre} ${apellido}`));
        usados.add(`${nombre} ${apellido}`);

        const anioNac = entre(ANIO - 17, ANIO - 7);
        const menor = ANIO - anioNac < 16;
        return {
            nombre, apellido,
            dni: String(48_000_000 + (ANIO - anioNac) * -430_000 + 7_500_000 + i * 3_917 + entre(0, 900)),
            fecha_nacimiento: fechaUTC(anioNac, entre(1, 12), entre(1, 28)),
            telefono: menor ? null : `11${entre(30000000, 69999999)}`,
            telefono_tutor: `11${entre(30000000, 69999999)}`,
            nombre_tutor: `${elegir(NOMBRES_TUTOR)} ${apellido}`,
            direccion: `${elegir(CALLES)} ${entre(100, 2900)}`,
            mujer,
        };
    });
    // Hermanos: en la mitad de los apellidos que se repiten, los dos primeros comparten tutor,
    // teléfono y domicilio. Con eso el sistema los junta en una misma familia.
    const porApellido = new Map<string, typeof alumnosData>();
    for (const a of alumnosData) porApellido.set(a.apellido, [...(porApellido.get(a.apellido) ?? []), a]);
    [...porApellido.values()].filter((g) => g.length >= 2).forEach(([mayor, menor], i) => {
        if (i % 2 === 1) return;
        menor.telefono_tutor = mayor.telefono_tutor;
        menor.nombre_tutor = mayor.nombre_tutor;
        menor.direccion = mayor.direccion;
    });
    // El DNI es único: si alguno ya está en uso (datos anteriores), se corre al siguiente libre
    const dnisEnUso = new Set((await prisma.alumno.findMany({ select: { dni: true } })).map((a) => a.dni));
    for (const a of alumnosData) {
        while (dnisEnUso.has(a.dni)) a.dni = String(Number(a.dni) + 1);
        dnisEnUso.add(a.dni);
    }
    await prisma.alumno.createMany({ data: alumnosData.map(({ mujer: _m, ...a }) => a) });
    const alumnos = await prisma.alumno.findMany({ where: { dni: { in: alumnosData.map((a) => a.dni) } }, orderBy: { id: "asc" } });
    const mujerPorDni = new Map(alumnosData.map((a) => [a.dni, a.mujer]));
    const esMujer = new Map(alumnos.map((a) => [a.id, mujerPorDni.get(a.dni)!]));

    // Cada socio queda en su familia (los hermanos, juntos)
    await completarFamilias();
    const familiaDe = new Map(
        (await prisma.alumno.findMany({ where: { id: { in: alumnos.map((a) => a.id) } }, select: { id: true, familia_id: true } }))
            .map((a) => [a.id, a.familia_id!]),
    );
    const idsFamilias = [...new Set(familiaDe.values())].sort((a, b) => a - b);

    // ─── Inscripciones ───
    // La mayoría se inscribió al arrancar la temporada; algunos se sumaron después.
    // En fútbol cada chico va al grupo de su año de nacimiento (o al del año de al lado).
    const inscripcionesData: { alumno_id: number; taller_id: number; fecha_inscripcion: Date }[] = [];
    const yaInscripto = new Set<string>();
    const enFutbol = new Set<number>();
    const inscriptosEn = new Map<string, number>();
    const idArqueros = tallerPorNombre.get("Arqueros")?.id;
    const inscribir = (alumnoId: number, g: GrupoDemo) => {
        const taller = tallerPorNombre.get(g.nombre)!;
        yaInscripto.add(`${alumnoId}-${taller.id}`);
        inscriptosEn.set(g.nombre, (inscriptosEn.get(g.nombre) ?? 0) + 1);
        if (g.disciplina === "Fútbol") enFutbol.add(alumnoId);
        const mesesAtras = rand() < 0.75 ? MESES_TEMPORADA : entre(0, 5);
        const p = periodo(mesesAtras);
        inscripcionesData.push({ alumno_id: alumnoId, taller_id: taller.id, fecha_inscripcion: fechaUTC(p.anio, p.mes, mesesAtras === 0 ? Math.min(DIA, entre(1, 10)) : entre(1, 20)) });
    };

    // Fútbol: cada chico va a uno solo de los grupos de su edad, repartidos parejo
    const categorias = GRUPOS.filter((g) => g.anios);
    for (const a of alumnos) {
        if (esMujer.get(a.id) && rand() > 0.35) continue;
        const nacio = a.fecha_nacimiento.getUTCFullYear();
        const posibles = categorias
            .filter((g) => nacio >= g.anios![0] - 1 && nacio <= g.anios![1] + 1 && (inscriptosEn.get(g.nombre) ?? 0) < g.objetivo)
            .sort((x, y) => (inscriptosEn.get(x.nombre) ?? 0) - (inscriptosEn.get(y.nombre) ?? 0));
        if (posibles.length > 0) inscribir(a.id, posibles[0]);
    }

    // El resto: al azar, hasta dos actividades por chico (arqueros no cuenta: acompaña al fútbol)
    for (const g of GRUPOS.filter((x) => !x.anios)) {
        const taller = tallerPorNombre.get(g.nombre)!;
        const candidatos = alumnos.filter((a) => {
            if (g.complementario) return enFutbol.has(a.id);
            if (g.nombre === "Hockey Femenino") return esMujer.get(a.id);
            return true;
        });
        let intentos = 0;
        while (candidatos.length > 0 && (inscriptosEn.get(g.nombre) ?? 0) < g.objetivo && intentos < 500) {
            intentos++;
            const a = elegir(candidatos);
            const cantidad = inscripcionesData.filter((i) => i.alumno_id === a.id && i.taller_id !== idArqueros).length;
            if (yaInscripto.has(`${a.id}-${taller.id}`) || (!g.complementario && cantidad >= 2)) continue;
            inscribir(a.id, g);
        }
    }
    await prisma.inscripcion.createMany({ data: inscripcionesData });
    const inscripciones = await prisma.inscripcion.findMany({
        where: { taller_id: { in: idsTalleres } },
        orderBy: { id: "asc" },
        include: { taller: true },
    });

    // ─── Descuentos: becas sobre una actividad y una familia de comisión directiva ───
    const inicioBeca = periodo(MESES_BECA);
    const finBeca = periodo(-3);
    const desdeBeca = fechaUTC(inicioBeca.anio, inicioBeca.mes, 1);
    const hastaBeca = fechaUTC(finBeca.anio, finBeca.mes, diasDelMes(finBeca.anio, finBeca.mes));
    // La última vence en dos semanas: aparece en "vencen pronto"
    const prontoAVencer = new Date(HOY.getTime() + 14 * 86_400_000);

    const BECAS: { porcentaje?: number; monto_fijo?: number; motivo: string; hasta?: Date }[] = [
        { porcentaje: 50, motivo: "Situación económica familiar" },
        { porcentaje: 30, motivo: "Mérito deportivo" },
        { porcentaje: 100, motivo: "Beca completa — convenio municipal" },
        { monto_fijo: 15000, motivo: "Acuerdo con la familia: paga un monto fijo" },
        { porcentaje: 50, motivo: "Situación económica familiar", hasta: prontoAVencer },
    ];
    const becadas = inscripciones.filter((insc, i) => i % 13 === 3 && !insc.taller.complementario).slice(0, BECAS.length);
    await prisma.descuentoAsignado.createMany({
        data: becadas.map((insc, i) => ({
            tipo_descuento_id: tipoBeca.id,
            inscripcion_id: insc.id,
            porcentaje: BECAS[i].porcentaje ?? null,
            monto_fijo: BECAS[i].monto_fijo ?? null,
            motivo: BECAS[i].motivo,
            fecha_inicio: desdeBeca,
            fecha_fin: BECAS[i].hasta ?? hastaBeca,
            creado_por_id: admin.id,
        })),
    });

    // Una familia con un integrante en la comisión directiva: sus hijos no pagan la actividad
    let familiaComision: number | null = null;
    if (tipoComision) {
        const becados = new Set(becadas.map((b) => b.alumno_id));
        const conActividad = new Set(inscripciones.map((i) => i.alumno_id));
        const candidato = alumnos.find((a, i) => i % 9 === 4 && conActividad.has(a.id) && !becados.has(a.id));
        if (candidato) {
            familiaComision = familiaDe.get(candidato.id)!;
            await prisma.descuentoAsignado.create({
                data: {
                    tipo_descuento_id: tipoComision.id, familia_id: familiaComision,
                    motivo: "Integra la comisión directiva",
                    fecha_inicio: desdeBeca, fecha_fin: fechaUTC(ANIO + 1, 12, 31), creado_por_id: admin.id,
                },
            });
        }
    }

    // ─── Cuotas y pagos: toda la temporada ───
    // Las cuotas se generan con la función del sistema, mes por mes: cada una nace con el
    // precio de ese mes, los descuentos que regían y la frase que la explica.
    // Una familia paga todo lo suyo junto. Meses viejos pagos casi por completo; el anterior
    // con algo de mora; el actual a medio cobrar.
    const tasaDePago = (atras: number) => [0.52, 0.86, 0.94, 0.97][atras] ?? 0.985;
    // Unas pocas familias morosas crónicas: dejaron de pagar hace 2-3 meses
    const morosas = new Set(idsFamilias.filter((_, i) => i % 11 === 5));
    let totalCuotas = 0, totalPagos = 0, totalRecibos = 0;

    // Cada cobro a una familia sale con su recibo, numerado. A qué caja va cada medio de cobro:
    const cajaDeMedio = new Map((await prisma.medioPago.findMany()).map((m) => [m.clave, m.caja_id]));
    const cajaPorDefecto = (await prisma.caja.findFirst({ where: { activo: true }, orderBy: { id: "asc" } }))?.id;
    if (!cajaPorDefecto) throw new Error("No hay cajas cargadas. Corré primero database/10_tesoreria.sql.");
    let numeroDeRecibo = (await prisma.contador.findUnique({ where: { clave: "recibo" } }))?.valor ?? 0;
    const codigoAlAzar = () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");

    for (let atras = MESES_TEMPORADA; atras >= 0; atras--) {
        const p = periodo(atras);
        const ctx = await cargarContexto(p.mes, p.anio);
        for (const familiaId of idsFamilias) await generarCuotasDeFamilia(familiaId, ctx);

        // Se generaron hoy, pero son de ese mes: fecha de alta y vencimiento como si hubieran nacido entonces
        await prisma.cuota.updateMany({
            where: { mes: p.mes, anio: p.anio, alumno_id: { in: alumnos.map((a) => a.id) } },
            data: { vencimiento: fechaUTC(p.anio, p.mes, DIA_VENCIMIENTO), creado_at: new Date(Date.UTC(p.anio, p.mes - 1, 1, 12, 0)) },
        });

        const cuotas = await prisma.cuota.findMany({
            where: { mes: p.mes, anio: p.anio, alumno_id: { in: alumnos.map((a) => a.id) }, estado: "pendiente" },
            orderBy: [{ alumno_id: "asc" }, { concepto: "desc" }, { id: "asc" }],
            select: { id: true, alumno_id: true, monto_final: true },
        });
        totalCuotas += await prisma.cuota.count({ where: { mes: p.mes, anio: p.anio, alumno_id: { in: alumnos.map((a) => a.id) } } });

        const tope = atras === 0 ? DIA : diasDelMes(p.anio, p.mes);
        const pagos: { cuota_id: number; monto_abonado: number; metodo_pago: string; observaciones: string | null; registrado_por_id: number; creado_at: Date; recibo_id: number }[] = [];
        const pagadas: number[] = [];
        const cobros: { familiaId: number; paga: boolean; metodo: string; dia: number; cuando: Date; aCobrar: { id: number; monto: number }[] }[] = [];

        for (const familiaId of idsFamilias) {
            const suyas = cuotas.filter((c) => familiaDe.get(c.alumno_id) === familiaId);
            if (suyas.length === 0) continue;

            const esMorosa = morosas.has(familiaId) && atras <= 2;
            const paga = !esMorosa && rand() < tasaDePago(atras);
            const parcial = !paga && !esMorosa && rand() < 0.25;
            if (!paga && !parcial) continue;

            const metodo = elegir(METODOS);
            const dia = Math.max(1, Math.min(tope, entre(1, 18)));
            const cuando = new Date(Date.UTC(p.anio, p.mes - 1, dia, entre(13, 23), entre(0, 59)));
            // Entrega a cuenta: la mitad de la primera cuota, en números redondos
            const aCobrar = (paga ? suyas : suyas.slice(0, 1)).map((c) => {
                const total = Number(c.monto_final);
                return { id: c.id, monto: paga ? total : Math.max(1000, Math.round(total / 2000) * 1000) };
            });

            cobros.push({ familiaId, paga, metodo, dia, cuando, aCobrar });
        }

        // Un recibo por cobro: junta todo lo que la familia pagó esa vez. Se numeran en el orden
        // en que se cobraron, así el número de recibo crece con la fecha.
        cobros.sort((a, b) => a.cuando.getTime() - b.cuando.getTime());
        for (const cobro of cobros) {
            const total = cobro.aCobrar.reduce((s, c) => s + c.monto, 0);
            const recibo = await prisma.recibo.create({
                data: {
                    numero: ++numeroDeRecibo,
                    familia_id: cobro.familiaId,
                    fecha: fechaUTC(p.anio, p.mes, cobro.dia),
                    total,
                    codigo: codigoAlAzar(),
                    observaciones: cobro.paga ? null : "Entrega a cuenta, completa la semana que viene",
                    registrado_por_id: admin.id,
                    creado_at: cobro.cuando,
                    medios: { create: [{ medio: cobro.metodo, monto: total, caja_id: cajaDeMedio.get(cobro.metodo) ?? cajaPorDefecto }] },
                },
                select: { id: true },
            });
            totalRecibos++;

            for (const c of cobro.aCobrar) {
                pagos.push({
                    cuota_id: c.id,
                    monto_abonado: c.monto,
                    metodo_pago: cobro.metodo,
                    observaciones: null,
                    registrado_por_id: admin.id,
                    creado_at: cobro.cuando,
                    recibo_id: recibo.id,
                });
                if (cobro.paga) pagadas.push(c.id);
            }
        }

        await prisma.pago.createMany({ data: pagos });
        await prisma.cuota.updateMany({ where: { id: { in: pagadas } }, data: { estado: "pagada" } });
        totalPagos += pagos.length;
    }

    // El próximo recibo sigue la numeración
    await prisma.contador.updateMany({ where: { clave: "recibo" }, data: { valor: numeroDeRecibo } });

    // Cada cobro entra a tesorería: la cuota social a su cuenta, cada actividad a la de su
    // disciplina (o a la cuenta general de cuotas). Es lo mismo que hace el sistema al cobrar.
    const movimientos = await prisma.$executeRaw`
        INSERT INTO argentinos_del_sud.movimientos (fecha, tipo, cuenta_id, caja_id, monto, descripcion, centro_id, origen, pago_id, registrado_por_id, creado_at)
        SELECT (p.creado_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')::date,
               'ingreso',
               COALESCE(CASE WHEN c.concepto = 'social' THEN (SELECT id FROM argentinos_del_sud.cuentas WHERE clave = 'cuota_social') ELSE d.cuenta_id END,
                        (SELECT id FROM argentinos_del_sud.cuentas WHERE clave = 'cuotas')),
               COALESCE((SELECT caja_id FROM argentinos_del_sud.medios_pago WHERE clave = p.metodo_pago), (SELECT MIN(id) FROM argentinos_del_sud.cajas)),
               p.monto_abonado,
               'Cuota ' || c.mes || '/' || c.anio || ' · ' || a.apellido || ', ' || a.nombre || ' · ' || COALESCE(c.descripcion, 'Cuota'),
               d.centro_id,
               'cuota', p.id, p.registrado_por_id, p.creado_at
          FROM argentinos_del_sud.pagos p
          JOIN argentinos_del_sud.cuotas c ON c.id = p.cuota_id
          JOIN argentinos_del_sud.alumnos a ON a.id = c.alumno_id
          LEFT JOIN argentinos_del_sud.inscripciones i ON i.id = c.inscripcion_id
          LEFT JOIN argentinos_del_sud.talleres t ON t.id = i.taller_id
          LEFT JOIN argentinos_del_sud.disciplinas d ON d.id = t.disciplina_id
         WHERE p.anulado = FALSE
           AND p.monto_abonado > 0
           AND NOT EXISTS (SELECT 1 FROM argentinos_del_sud.movimientos m WHERE m.pago_id = p.id AND m.origen = 'cuota')`;

    // ─── Asistencias: últimas 5 semanas ───
    const NOMBRE_DIA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
    const asistencias: { alumno_id: number; taller_id: number; fecha: Date; presente: boolean; marcada_por_id: number }[] = [];
    // Cada alumno tiene su propia constancia (algunos faltan seguido)
    const constancia = new Map(alumnos.map((a) => [a.id, 0.72 + rand() * 0.26]));

    for (let d = 35; d >= 1; d--) {
        const fecha = new Date(HOY.getTime() - d * 86_400_000);
        const nombreDia = NOMBRE_DIA[fecha.getUTCDay()];
        for (const taller of talleres) {
            if (!taller.tallerDias.some((td) => td.dia.nombre === nombreDia)) continue;
            for (const insc of inscripciones) {
                if (insc.taller_id !== taller.id || insc.fecha_inscripcion > fecha) continue;
                asistencias.push({
                    alumno_id: insc.alumno_id, taller_id: taller.id, fecha,
                    presente: rand() < constancia.get(insc.alumno_id)!,
                    marcada_por_id: admin.id,
                });
            }
        }
    }
    await prisma.asistencia.createMany({ data: asistencias });

    // ─── Portal del socio: novedades y, si se pide, un acceso de demo ───
    const haceDiasTs = (d: number) => new Date(Date.now() - d * 86_400_000);
    await prisma.novedad.createMany({
        data: [
            { titulo: "Cierre de temporada: sábado 12 de diciembre", contenido: "Los esperamos a todos en el club desde las 18 hs.\nHabrá muestra de cada actividad, entrega de diplomas y buffet a beneficio de las divisiones inferiores.", creado_por_id: admin.id, creado_at: haceDiasTs(1) },
            { titulo: "Nuevos horarios de secretaría", contenido: "Desde diciembre la secretaría atiende de lunes a viernes de 16 a 20 hs y los sábados de 9 a 13 hs.", creado_por_id: admin.id, creado_at: haceDiasTs(6) },
            { titulo: "Apto médico: recordatorio", contenido: "Para la temporada próxima todos los socios tienen que presentar el apto médico actualizado antes del primer día de clase.", creado_por_id: admin.id, creado_at: haceDiasTs(13) },
        ],
    });

    const familias = await prisma.familia.count({ where: { activo: true } });
    const conDescuento = await prisma.cuota.count({ where: { alumno_id: { in: alumnos.map((a) => a.id) }, descuento_aplicado: { gt: 0 } } });

    let accesoDemo = "";
    if (clavePortal !== undefined) accesoDemo += `\n   ${await crearAccesoPortal(clavePortal)}`;
    if (claveProfesor !== undefined) accesoDemo += `\n   ${await crearAccesoProfesor(claveProfesor)}`;

    console.log(`
✅ Demo cargada:
   ${PROFESORES.length} profesores · ${DISCIPLINAS.length} disciplinas · ${GRUPOS.length} grupos · ${alumnos.length} alumnos en ${familias} familias · ${inscripciones.length} inscripciones
   ${becadas.length} becas${familiaComision ? " y 1 familia de comisión directiva" : ""} · ${totalCuotas} cuotas (${MESES_TEMPORADA + 1} meses, ${conDescuento} con descuento) · ${totalRecibos} recibos con ${totalPagos} pagos (${movimientos} movimientos de tesorería)
   ${asistencias.length} asistencias (5 semanas) · 3 novedades publicadas${accesoDemo}
`);
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });

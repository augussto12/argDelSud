/**
 * Datos de DEMO realistas: profesores, talleres, 60 alumnos, inscripciones, becas,
 * 9 meses de cuotas con sus pagos y 5 semanas de asistencia. Todo relativo a la fecha
 * de hoy, así el Dashboard y las Métricas se ven "vivos" el día de la presentación.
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
 * inscripciones, becas, accesos del portal y novedades, y anula las cuotas pendientes sin pagos.
 * Los pagos, las cuotas cobradas, las asistencias y la auditoría quedan como están.
 */
import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";
import { completarFamilias } from "../src/modules/familias/familias.service";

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

// ─── Datos base ──────────────────────────────────────────────

const PROFESORES = [
    { nombre: "Carlos", apellido: "Gómez", dni: "30111222", especialidad: "Fútbol", telefono: "1155551111", email: "carlos.gomez@argdelsud.com" },
    { nombre: "María", apellido: "López", dni: "28333444", especialidad: "Vóley", telefono: "1155552222", email: "maria.lopez@argdelsud.com" },
    { nombre: "Roberto", apellido: "Fernández", dni: "32555666", especialidad: "Básquet", telefono: "1155553333", email: "roberto.fernandez@argdelsud.com" },
    { nombre: "Luciana", apellido: "Martínez", dni: "31777888", especialidad: "Hockey", telefono: "1155554444", email: "luciana.martinez@argdelsud.com" },
    { nombre: "Pablo", apellido: "Díaz", dni: "29999000", especialidad: "Patín artístico", telefono: "1155555555", email: "pablo.diaz@argdelsud.com" },
    { nombre: "Soledad", apellido: "Ruiz", dni: "33444555", especialidad: "Danzas folklóricas", telefono: "1155556666", email: "soledad.ruiz@argdelsud.com" },
    { nombre: "Hernán", apellido: "Acosta", dni: "27888999", especialidad: "Guitarra", telefono: "1155557777", email: "hernan.acosta@argdelsud.com" },
];

// dias: 1=Lunes ... 7=Domingo (según el orden del catálogo)
const TALLERES = [
    { nombre: "Fútbol Infantil", categoria: "Deportes", precio: 18000, cupo: 25, profe: "30111222", dias: [["Lunes", "17:00", "18:30"], ["Miércoles", "17:00", "18:30"]], objetivo: 19 },
    { nombre: "Fútbol Juvenil", categoria: "Deportes", precio: 20000, cupo: 22, profe: "30111222", dias: [["Martes", "18:30", "20:00"], ["Jueves", "18:30", "20:00"]], objetivo: 14 },
    { nombre: "Vóley Mixto", categoria: "Deportes", precio: 16000, cupo: 24, profe: "28333444", dias: [["Martes", "17:00", "18:30"], ["Viernes", "17:00", "18:30"]], objetivo: 15 },
    { nombre: "Básquet Sub-16", categoria: "Deportes", precio: 18000, cupo: 16, profe: "32555666", dias: [["Lunes", "18:30", "20:00"], ["Jueves", "17:00", "18:30"]], objetivo: 15 },
    { nombre: "Hockey Femenino", categoria: "Deportes", precio: 19000, cupo: 22, profe: "31777888", dias: [["Miércoles", "18:30", "20:00"], ["Viernes", "18:30", "20:00"]], objetivo: 13 },
    { nombre: "Patín Artístico", categoria: "Deportes", precio: 17000, cupo: 18, profe: "29999000", dias: [["Martes", "16:00", "17:00"], ["Sábado", "10:00", "11:30"]], objetivo: 11 },
    { nombre: "Danzas Folklóricas", categoria: "Arte", precio: 12000, cupo: 20, profe: "33444555", dias: [["Sábado", "11:30", "13:00"]], objetivo: 9 },
    { nombre: "Guitarra Inicial", categoria: "Música", precio: 15000, cupo: 10, profe: "27888999", dias: [["Jueves", "16:00", "17:00"]], objetivo: 7 },
] as const;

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
    if (clave.length < 6) return "⚠️  Acceso al portal NO creado: la clave de --portal-password debe tener al menos 6 caracteres.";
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
 * queda con su ficha y ve solo sus cursos. Se usa el primero de la lista (dicta dos talleres).
 */
async function crearAccesoProfesor(clave: string): Promise<string> {
    const demo = PROFESORES[0];
    const rol = await prisma.rol.findUnique({ where: { nombre: "profesor" } });
    if (clave.length < 6) return "⚠️  Usuario del profesor NO creado: la clave de --profesor-password debe tener al menos 6 caracteres.";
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
        const [accesos, novedades, becas, cuotas, inscripciones, talleres, profesores, alumnos] = await prisma.$transaction([
            prisma.usuarioAlumno.updateMany({ where: { activo: true }, data: { activo: false } }),
            prisma.novedad.updateMany({ where: { activo: true }, data: { activo: false } }),
            prisma.beca.updateMany({ where: { activa: true }, data: { activa: false } }),
            // Las cuotas con pagos vigentes no se tocan: son deuda o cobros reales
            prisma.cuota.updateMany({ where: { estado: "pendiente", pagos: { none: { anulado: false } } }, data: { estado: "anulada" } }),
            prisma.inscripcion.updateMany({ where: { activa: true }, data: { activa: false } }),
            prisma.taller.updateMany({ where: { activo: true }, data: { activo: false } }),
            prisma.profesor.updateMany({ where: { activo: true }, data: { activo: false } }),
            prisma.alumno.updateMany({ where: { activo: true }, data: { activo: false } }),
            prisma.familia.updateMany({ where: { activo: true }, data: { activo: false } }),
        ]);
        console.log(`   ${alumnos.count} alumnos, ${profesores.count} profesores y ${talleres.count} talleres desactivados · ${inscripciones.count} inscripciones y ${becas.count} becas dadas de baja`);
        console.log(`   ${cuotas.count} cuotas pendientes anuladas · ${accesos.count} accesos del portal y ${novedades.count} novedades desactivados`);
    } else if (resetArg) {
        if (resetArg !== `--reset=${nombreDb}`) {
            console.error(`\n✖ Para borrar y recargar tenés que confirmar el nombre de la base:\n    npm run seed:demo -- --reset=${nombreDb}\n`);
            process.exit(1);
        }
        console.log("Borrando datos operativos (alumnos, talleres, cuotas, pagos, asistencias, becas, auditoría)...");
        await prisma.$transaction([
            prisma.usuarioAlumno.deleteMany(),
            prisma.novedad.deleteMany(),
            prisma.asistencia.deleteMany(),
            prisma.pago.deleteMany(),
            prisma.cuota.deleteMany(),
            prisma.beca.deleteMany(),
            prisma.inscripcion.deleteMany(),
            prisma.tallerDia.deleteMany(),
            prisma.taller.deleteMany(),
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

    // De acá en adelante se trabaja solo con las filas que carga este script: si la base
    // ya tenía datos (modo --archivar), los anteriores no se mezclan con la demo.

    // ─── Profesores y talleres ───
    // El DNI es único: si el profesor ya existía se lo reactiva en vez de duplicarlo
    for (const p of PROFESORES) {
        await prisma.profesor.upsert({ where: { dni: p.dni }, update: { ...p, activo: true }, create: p });
    }
    const profes = new Map(
        (await prisma.profesor.findMany({ where: { dni: { in: PROFESORES.map((p) => p.dni) } } })).map((p) => [p.dni, p.id]),
    );

    // Vigentes alrededor de hoy: la temporada empezó hace 8 meses y termina dentro de 4
    const inicio = periodo(MESES_TEMPORADA);
    const fin = periodo(-4);
    const fechaInicio = fechaUTC(inicio.anio, inicio.mes, 1);
    const fechaFin = fechaUTC(fin.anio, fin.mes, diasDelMes(fin.anio, fin.mes));

    const idsTalleres: number[] = [];
    for (const t of TALLERES) {
        const creado = await prisma.taller.create({
            data: {
                nombre: t.nombre, categoria: t.categoria, precio_mensual: t.precio, cupo_maximo: t.cupo,
                profesor_id: profes.get(t.profe)!, fecha_inicio: fechaInicio, fecha_fin: fechaFin,
                tallerDias: { create: t.dias.map(([dia, hi, hf]) => ({ dia_id: diaId.get(dia)!, hora_inicio: horaUTC(hi), hora_fin: horaUTC(hf) })) },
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

    // ─── Inscripciones ───
    // La mayoría se inscribió al arrancar la temporada; algunos se sumaron después
    const inscripcionesData: { alumno_id: number; taller_id: number; fecha_inscripcion: Date }[] = [];
    const yaInscripto = new Set<string>();
    for (const t of TALLERES) {
        const taller = tallerPorNombre.get(t.nombre)!;
        const candidatos = alumnos.filter((a) => {
            if (t.nombre === "Hockey Femenino") return esMujer.get(a.id);
            if (t.nombre.startsWith("Fútbol")) return !esMujer.get(a.id) || rand() < 0.15;
            return true;
        });
        let cargados = 0;
        let intentos = 0;
        while (cargados < t.objetivo && intentos < 500) {
            intentos++;
            const a = elegir(candidatos);
            const clave = `${a.id}-${taller.id}`;
            const cantidad = inscripcionesData.filter((i) => i.alumno_id === a.id).length;
            if (yaInscripto.has(clave) || cantidad >= 2) continue;
            yaInscripto.add(clave);
            const mesesAtras = rand() < 0.75 ? MESES_TEMPORADA : entre(0, 5);
            const p = periodo(mesesAtras);
            inscripcionesData.push({ alumno_id: a.id, taller_id: taller.id, fecha_inscripcion: fechaUTC(p.anio, p.mes, mesesAtras === 0 ? Math.min(DIA, entre(1, 10)) : entre(1, 20)) });
            cargados++;
        }
    }
    await prisma.inscripcion.createMany({ data: inscripcionesData });
    const inscripciones = await prisma.inscripcion.findMany({
        where: { taller_id: { in: idsTalleres } },
        orderBy: { id: "asc" },
        include: { taller: true },
    });

    // ─── Becas ───
    const MOTIVOS: [number, string][] = [[50, "Situación económica familiar"], [25, "Hermanos en el club"], [30, "Mérito deportivo"], [50, "Hijo/a de personal del club"], [100, "Beca completa — convenio municipal"], [25, "Hermanos en el club"]];
    const becadas = inscripciones.filter((_, i) => i % 17 === 3).slice(0, MOTIVOS.length);
    const inicioBeca = periodo(MESES_BECA);
    const finBeca = periodo(-3);
    await prisma.beca.createMany({
        data: becadas.map((insc, i) => ({
            inscripcion_id: insc.id,
            porcentaje_descuento: MOTIVOS[i][0],
            motivo: MOTIVOS[i][1],
            fecha_inicio: fechaUTC(inicioBeca.anio, inicioBeca.mes, 1),
            fecha_fin: fechaUTC(finBeca.anio, finBeca.mes, diasDelMes(finBeca.anio, finBeca.mes)),
        })),
    });
    const descuento = new Map(becadas.map((insc, i) => [insc.id, MOTIVOS[i][0]]));

    // ─── Cuotas y pagos: toda la temporada ───
    // Meses viejos pagos casi por completo; el anterior con algo de mora; el actual a medio cobrar.
    const tasaDePago = (atras: number) => [0.52, 0.86, 0.94, 0.97][atras] ?? 0.985;
    // Unos pocos morosos crónicos: dejaron de pagar hace 2-3 meses
    const morosos = new Set(inscripciones.filter((_, i) => i % 13 === 5).map((i) => i.id));
    let totalCuotas = 0, totalPagos = 0;

    for (let atras = MESES_TEMPORADA; atras >= 0; atras--) {
        const p = periodo(atras);
        const ultimoDia = fechaUTC(p.anio, p.mes, diasDelMes(p.anio, p.mes));
        const tope = atras === 0 ? DIA : diasDelMes(p.anio, p.mes);

        const plan = inscripciones
            .filter((insc) => insc.fecha_inscripcion <= ultimoDia)
            .map((insc) => {
                const original = Number(insc.taller.precio_mensual);
                const pct = atras <= MESES_BECA ? (descuento.get(insc.id) ?? 0) : 0;
                const desc = Math.round(original * pct) / 100;
                const final = original - desc;

                const esMoroso = morosos.has(insc.id) && atras <= 2;
                const paga = final === 0 || (!esMoroso && rand() < tasaDePago(atras));
                const parcial = !paga && !esMoroso && final > 0 && rand() < 0.25;
                return { insc, original, desc, final, paga, parcial };
            });

        const cuotas = await prisma.cuota.createManyAndReturn({
            data: plan.map((c) => ({
                inscripcion_id: c.insc.id, mes: p.mes, anio: p.anio,
                monto_original: c.original, descuento_aplicado: c.desc, monto_final: c.final,
                estado: c.paga ? "pagada" : "pendiente",
                creado_at: new Date(Date.UTC(p.anio, p.mes - 1, 1, 12, 0)),
            })),
            select: { id: true, inscripcion_id: true },
        });
        const cuotaId = new Map(cuotas.map((c) => [c.inscripcion_id, c.id]));
        totalCuotas += cuotas.length;

        const pagos = plan
            .filter((c) => c.final > 0 && (c.paga || c.parcial))
            .map((c) => ({
                cuota_id: cuotaId.get(c.insc.id)!,
                monto_abonado: c.paga ? c.final : Math.round(c.final / 2000) * 1000,
                metodo_pago: elegir(METODOS),
                observaciones: c.parcial ? "Entrega a cuenta, completa la semana que viene" : null,
                registrado_por_id: admin.id,
                creado_at: new Date(Date.UTC(p.anio, p.mes - 1, Math.max(1, Math.min(tope, entre(1, 18))), entre(13, 23), entre(0, 59))),
            }));
        await prisma.pago.createMany({ data: pagos });
        totalPagos += pagos.length;
    }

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

    // Cada socio queda en su familia (los hermanos, juntos)
    await completarFamilias();
    const familias = await prisma.familia.count({ where: { activo: true } });

    let accesoDemo = "";
    if (clavePortal !== undefined) accesoDemo += `\n   ${await crearAccesoPortal(clavePortal)}`;
    if (claveProfesor !== undefined) accesoDemo += `\n   ${await crearAccesoProfesor(claveProfesor)}`;

    console.log(`
✅ Demo cargada:
   ${PROFESORES.length} profesores · ${TALLERES.length} talleres · ${alumnos.length} alumnos en ${familias} familias · ${inscripciones.length} inscripciones
   ${becadas.length} becas · ${totalCuotas} cuotas (${MESES_TEMPORADA + 1} meses) · ${totalPagos} pagos · ${asistencias.length} asistencias (5 semanas)
   3 novedades publicadas${accesoDemo}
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

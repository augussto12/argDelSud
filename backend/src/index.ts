import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

// Validar env vars ANTES de importar módulos que las usen
import "./shared/config/env";
import { config } from "./shared/config/app.config";
import { configureSecurity } from "./shared/config/security";
import { globalErrorHandler, notFoundHandler } from "./shared/middlewares/errorHandler";
import logger from "./shared/utils/logger";

// Imports de rutas por módulo
import authRoutes from "./modules/auth/auth.routes";
import alumnoRoutes from "./modules/alumnos/alumnos.routes";
import profesorRoutes from "./modules/profesores/profesores.routes";
import tallerRoutes from "./modules/talleres/talleres.routes";
import asistenciaRoutes from "./modules/asistencia/asistencia.routes";
import cuotaRoutes from "./modules/cuotas/cuotas.routes";
import descuentoRoutes from "./modules/descuentos/descuentos.routes";
import precioRoutes from "./modules/precios/precios.routes";
import actividadRoutes from "./modules/actividades/actividades.routes";
import cobroRoutes from "./modules/cobros/cobros.routes";
import { completarRecibos } from "./modules/cobros/cobros.service";
import dashboardRoutes from "./modules/dashboard/dashboard.routes";
import usuarioRoutes from "./modules/usuarios/usuarios.routes";
import auditoriaRoutes from "./modules/auditoria/auditoria.routes";
import metricasRoutes from "./modules/metricas/metricas.routes";
import portalRoutes from "./modules/portal/portal.routes";
import portalAdminRoutes from "./modules/portal/portalAdmin.routes";
import misCursosRoutes from "./modules/misCursos/misCursos.routes";
import rolRoutes from "./modules/roles/roles.routes";
import tesoreriaRoutes from "./modules/tesoreria/tesoreria.routes";
import importacionRoutes from "./modules/importacion/importacion.routes";
import datosRoutes from "./modules/datos/datos.routes";
import familiaRoutes from "./modules/familias/familias.routes";
import { completarFamilias } from "./modules/familias/familias.service";
import { iniciarGeneracionAutomatica } from "./modules/cuotas/generacion.service";
import { completarPerfilesDeProfesores } from "./modules/usuarios/perfilProfesor";

const app = express();

// 1. Trust proxy
// Se confía en los proxies de redes privadas (nginx del frontend, Nginx Proxy Manager,
// redes de Docker). Así req.ip es la IP real del cliente tanto si se entra por dominio
// (2 saltos) como por puerto directo (1 salto). Con un número fijo de saltos, todos los
// usuarios compartían la IP del proxy y el rate limit los bloqueaba a todos juntos.
app.set("trust proxy", ["loopback", "linklocal", "uniquelocal"]);

// 2. CORS
app.use(cors({
    origin: config.cors.origins,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
}));

// 3. Seguridad
configureSecurity(app);

// 4. Body parser (con límite para prevenir DoS)
app.use(express.json({ limit: config.bodyParser.limit }));

// 5. Health Check
app.get("/api/health", async (_req, res) => {
    try {
        const prisma = (await import("./prismaClient")).default;
        await prisma.$queryRaw`SELECT 1`;
        res.json({ ok: true, status: "healthy", timestamp: new Date().toISOString() });
    } catch {
        res.status(503).json({ ok: false, status: "unhealthy", timestamp: new Date().toISOString() });
    }
});

// 6. Rutas
app.use("/api/auth", authRoutes);
app.use("/api/alumnos", alumnoRoutes);
app.use("/api/profesores", profesorRoutes);
app.use("/api/talleres", tallerRoutes);
app.use("/api/asistencias", asistenciaRoutes);
app.use("/api/cuotas", cuotaRoutes);
app.use("/api/descuentos", descuentoRoutes);       // tipos, reglas y descuentos asignados (antes "becas")
app.use("/api/precios", precioRoutes);             // precios con vigencia
app.use("/api/actividades", actividadRoutes);      // disciplinas, niveles y sedes
app.use("/api/cobros", cobroRoutes);               // cobrar a una familia, recibos y deudores
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/usuarios", usuarioRoutes);
app.use("/api/auditoria", auditoriaRoutes);
app.use("/api/metricas", metricasRoutes);
app.use("/api/portal", portalRoutes);            // lo que ve el socio
app.use("/api/portal-admin", portalAdminRoutes); // accesos y novedades (administración)
app.use("/api/mis-cursos", misCursosRoutes);       // lo que ve un profesor
app.use("/api/roles", rolRoutes);                  // roles y permisos configurables
app.use("/api/importacion", importacionRoutes);    // carga de socios desde la planilla del club
app.use("/api/datos", datosRoutes);                // descarga de todos los datos del club
app.use("/api/tesoreria", tesoreriaRoutes);        // cuentas, cajas, movimientos y flujo
app.use("/api/familias", familiaRoutes);           // familias y responsables

// 7. Rutas inexistentes y manejo global de errores
app.use("/api", notFoundHandler);
app.use(globalErrorHandler);

// 8. Graceful shutdown
process.on("SIGTERM", async () => {
    logger.info("SIGTERM recibido. Cerrando servidor...");
    const prisma = (await import("./prismaClient")).default;
    await prisma.$disconnect();
    process.exit(0);
});

process.on("SIGINT", async () => {
    logger.info("SIGINT recibido. Cerrando servidor...");
    const prisma = (await import("./prismaClient")).default;
    await prisma.$disconnect();
    process.exit(0);
});

// 9. Servidor listo (previa verificación del esquema)
/**
 * El backend necesita las columnas de baja lógica (database/06_baja_logica.sql), la
 * ficha de profesor de los usuarios (database/08_profesor_usuario.sql), los roles con
 * permisos (database/09_roles_permisos.sql), las tablas de tesorería (database/10_tesoreria.sql),
 * las familias (database/11_familias.sql), las disciplinas (database/12_actividades.sql), las
 * cuotas con concepto y los precios (database/13_cuotas_conceptos.sql), los descuentos
 * (database/14_descuentos.sql), los recibos (database/15_recibos.sql), la seguridad de las
 * cuentas (database/16_seguridad_cuentas.sql) los cierres de tesorería (database/17_cierres.sql) la verificación de transferencias (database/18_verificacion.sql) y los compromisos a pagar (database/19_compromisos.sql).
 * Si faltan, es preferible no arrancar y decirlo claro en el log, antes que levantar
 * y que todo falle con un error genérico (sin usuarios.profesor_id no anda ni el login).
 */
async function verificarEsquema(): Promise<void> {
    const prisma = (await import("./prismaClient")).default;
    let presentes: { table_name: string; column_name: string }[];
    try {
        presentes = await prisma.$queryRaw`
            SELECT table_name, column_name
            FROM information_schema.columns
            WHERE table_schema = 'argentinos_del_sud'
              AND ((table_name = 'pagos' AND column_name = 'anulado')
                OR (table_name = 'taller_dias' AND column_name = 'activo')
                OR (table_name = 'usuarios' AND column_name = 'profesor_id')
                OR (table_name = 'roles' AND column_name = 'alcance')
                OR (table_name = 'rol_permisos' AND column_name = 'permiso')
                OR (table_name = 'movimientos' AND column_name = 'revierte_id')
                OR (table_name = 'alumnos' AND column_name = 'familia_id')
                OR (table_name = 'responsables' AND column_name = 'es_titular')
                OR (table_name = 'talleres' AND column_name = 'disciplina_id')
                OR (table_name = 'cuotas' AND column_name = 'alumno_id')
                OR (table_name = 'precios' AND column_name = 'vigente_desde')
                OR (table_name = 'configuracion' AND column_name = 'dia_vencimiento')
                OR (table_name = 'descuentos_asignados' AND column_name = 'tipo_descuento_id')
                OR (table_name = 'recibos' AND column_name = 'codigo')
                OR (table_name = 'codigos_recuperacion' AND column_name = 'huella')
                OR (table_name = 'cierres_mes' AND column_name = 'saldos')
                OR (table_name = 'recibo_medios' AND column_name = 'estado')
                OR (table_name = 'compromisos' AND column_name = 'vencimiento')
                OR (table_name = 'usuarios' AND column_name = 'sesiones_desde'))`;
    } catch (err) {
        // Base caída o sin permisos de lectura del catálogo: no se bloquea el arranque por esto
        logger.warn({ err }, "No se pudo verificar el esquema de la base");
        return;
    }

    const hay = (tabla: string) => presentes.some((c) => c.table_name === tabla);
    const faltan = [
        ...(hay("pagos") && hay("taller_dias") ? [] : ["database/06_baja_logica.sql"]),
        ...(presentes.some((c) => c.table_name === "usuarios" && c.column_name === "profesor_id") ? [] : ["database/08_profesor_usuario.sql"]),
        ...(hay("roles") && hay("rol_permisos") ? [] : ["database/09_roles_permisos.sql"]),
        ...(hay("movimientos") ? [] : ["database/10_tesoreria.sql"]),
        ...(hay("alumnos") && hay("responsables") ? [] : ["database/11_familias.sql"]),
        ...(hay("talleres") ? [] : ["database/12_actividades.sql"]),
        ...(hay("cuotas") && hay("precios") && hay("configuracion") ? [] : ["database/13_cuotas_conceptos.sql"]),
        ...(hay("descuentos_asignados") ? [] : ["database/14_descuentos.sql"]),
        ...(hay("recibos") ? [] : ["database/15_recibos.sql"]),
        ...(hay("codigos_recuperacion") ? [] : ["database/16_seguridad_cuentas.sql"]),
        ...(hay("cierres_mes") ? [] : ["database/17_cierres.sql"]),
        ...(hay("recibo_medios") ? [] : ["database/18_verificacion.sql"]),
        ...(hay("compromisos") ? [] : ["database/19_compromisos.sql"]),
        ...(presentes.some((c) => c.table_name === "usuarios" && c.column_name === "sesiones_desde") ? [] : ["database/21_resguardos.sql"]),
    ];

    if (faltan.length > 0) {
        const mensaje = `Falta actualizar la base de datos: ejecutá, en este orden, ${faltan.join(", ")} y volvé a iniciar el backend.`;
        logger.fatal(mensaje);
        console.error(`\n❌ ${mensaje}\n`);
        process.exit(1);
    }
}

/**
 * Datos que se completan solos al arrancar:
 *  · usuarios con rol profesor creados antes de que tuvieran ficha propia;
 *  · socios sin familia y accesos del portal que todavía apuntan a alumnos sueltos;
 *  · pagos anteriores a los recibos, que reciben el suyo (después de las familias: un recibo es de una familia).
 */
async function completarDatos(): Promise<void> {
    try {
        await completarPerfilesDeProfesores();
    } catch (err) {
        logger.warn({ err }, "No se pudieron completar las fichas de los usuarios con rol profesor");
    }
    try {
        await completarFamilias();
    } catch (err) {
        logger.warn({ err }, "No se pudieron completar las familias de los socios");
    }
    try {
        await completarRecibos();
    } catch (err) {
        logger.warn({ err }, "No se pudieron completar los recibos de los pagos anteriores");
    }
}

verificarEsquema().then(completarDatos).then(() => {
    app.listen(config.port, "0.0.0.0", () => {
        logger.info({ port: config.port, env: config.nodeEnv }, "🚀 argDelSud API lista");
    });
    // Las cuotas del mes se generan solas: una vez por día y al inscribir a alguien
    iniciarGeneracionAutomatica();
});


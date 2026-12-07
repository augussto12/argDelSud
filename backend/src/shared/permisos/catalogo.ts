/**
 * Catálogo de permisos del sistema.
 *
 * Los permisos son fijos y viven acá, en el código: un permiso solo sirve si hay una ruta
 * que lo verifica. Los ROLES, en cambio, son datos: el club arma cada rol tildando permisos
 * de este catálogo (tablas `roles` y `rol_permisos`, pantalla "Roles y permisos").
 *
 * Al agregar un módulo nuevo se agregan sus permisos acá y se usan en sus rutas con
 * `requierePermiso("modulo.accion")`. La clave está tipada: una mal escrita no compila.
 *
 * Niveles:
 *  - "ver":       consultar.
 *  - "gestionar": crear, editar y dar de baja (incluye ver).
 *  - "especial":  una acción delicada que se otorga aparte (también exige el ver del módulo).
 *
 * `requiere` lista permisos de OTROS módulos sin los que la pantalla no funciona: para cobrar
 * hay que poder buscar al alumno, para inscribir hay que poder verlo. Se agregan solos al
 * guardar un rol, así el club no puede armar un rol que abra una pantalla rota.
 */

export type Nivel = "ver" | "gestionar" | "especial";

interface DefPermiso {
    clave: string;
    nivel: Nivel;
    nombre: string;
    descripcion: string;
    /** Toca plata, datos de menores o la seguridad: el panel lo marca. */
    sensible?: boolean;
    /** Permisos de otros módulos que este necesita para funcionar. */
    requiere?: readonly string[];
}

interface DefModulo {
    clave: string;
    nombre: string;
    permisos: readonly DefPermiso[];
}

export const MODULOS = [
    {
        clave: "socios",
        nombre: "Alumnos",
        permisos: [
            { clave: "socios.ver", nivel: "ver", nombre: "Ver", descripcion: "Ver el listado y la ficha de los alumnos." },
            { clave: "socios.gestionar", nivel: "gestionar", nombre: "Gestionar", descripcion: "Crear, editar y dar de baja alumnos." },
            { clave: "socios.importar", nivel: "especial", nombre: "Importar desde Excel", descripcion: "Cargar socios, familias, inscripciones y deuda anterior desde una planilla.", sensible: true, requiere: ["socios.gestionar"] },
        ],
    },
    {
        clave: "actividades",
        nombre: "Talleres",
        permisos: [
            { clave: "actividades.ver", nivel: "ver", nombre: "Ver", descripcion: "Ver los talleres, sus días, horarios e inscriptos." },
            { clave: "actividades.gestionar", nivel: "gestionar", nombre: "Gestionar", descripcion: "Crear, editar y dar de baja talleres.", requiere: ["personal.ver"] },
            { clave: "actividades.inscribir", nivel: "especial", nombre: "Inscribir alumnos", descripcion: "Inscribir y dar de baja alumnos de un taller.", requiere: ["socios.ver"] },
        ],
    },
    {
        clave: "personal",
        nombre: "Profesores",
        permisos: [
            { clave: "personal.ver", nivel: "ver", nombre: "Ver", descripcion: "Ver el listado y la ficha de los profesores." },
            { clave: "personal.gestionar", nivel: "gestionar", nombre: "Gestionar", descripcion: "Crear, editar y dar de baja profesores." },
        ],
    },
    {
        clave: "asistencia",
        nombre: "Asistencia",
        permisos: [
            { clave: "asistencia.ver", nivel: "ver", nombre: "Ver", descripcion: "Consultar la asistencia de un taller o de un alumno.", requiere: ["actividades.ver", "socios.ver"] },
            { clave: "asistencia.tomar", nivel: "gestionar", nombre: "Tomar lista", descripcion: "Cargar y corregir la asistencia." },
        ],
    },
    {
        clave: "cuotas",
        nombre: "Cuotas y cobro",
        permisos: [
            { clave: "cuotas.ver", nivel: "ver", nombre: "Ver", descripcion: "Ver cuotas, pagos, deudores y la cuenta de cada alumno.", sensible: true, requiere: ["socios.ver", "actividades.ver"] },
            { clave: "cuotas.cobrar", nivel: "gestionar", nombre: "Cobrar", descripcion: "Registrar pagos de cuotas.", sensible: true },
            { clave: "cuotas.anular_cobro", nivel: "especial", nombre: "Anular un cobro", descripcion: "Anular un pago ya registrado.", sensible: true },
            { clave: "cuotas.ajustar", nivel: "especial", nombre: "Generar y anular cuotas", descripcion: "Actualizar las cuotas del mes, recalcular las de una familia y anular una cuota.", sensible: true },
            { clave: "cuotas.configurar", nivel: "especial", nombre: "Precios y reglas", descripcion: "Cambiar los precios, el vencimiento y los tipos de descuento con sus porcentajes.", sensible: true },
        ],
    },
    {
        clave: "descuentos",
        nombre: "Becas y descuentos",
        permisos: [
            { clave: "descuentos.ver", nivel: "ver", nombre: "Ver", descripcion: "Ver las becas y descuentos asignados.", sensible: true },
            { clave: "descuentos.asignar", nivel: "gestionar", nombre: "Asignar", descripcion: "Otorgar, modificar y dar de baja becas y descuentos.", sensible: true },
        ],
    },
    {
        clave: "tesoreria",
        nombre: "Tesorería",
        permisos: [
            { clave: "tesoreria.ver", nivel: "ver", nombre: "Ver", descripcion: "Ver saldos, movimientos, flujo de fondos y reportes.", sensible: true },
            { clave: "tesoreria.cargar", nivel: "gestionar", nombre: "Cargar movimientos", descripcion: "Registrar ingresos, egresos y transferencias entre cajas.", sensible: true },
            { clave: "tesoreria.anular", nivel: "especial", nombre: "Anular un movimiento", descripcion: "Anular un ingreso o un egreso ya registrado.", sensible: true },
            { clave: "tesoreria.cuentas", nivel: "especial", nombre: "Cuentas y cajas", descripcion: "Definir el plan de cuentas, las cajas y los centros.", sensible: true },
            { clave: "tesoreria.exportar", nivel: "especial", nombre: "Descargar", descripcion: "Descargar los movimientos para Excel.", sensible: true },
            { clave: "tesoreria.verificar", nivel: "especial", nombre: "Verificar transferencias", descripcion: "Confirmar contra el banco que llegó la plata de un cobro por transferencia.", sensible: true },
            { clave: "tesoreria.cierres", nivel: "especial", nombre: "Cerrar el mes", descripcion: "Cerrar un mes (después no admite cambios), reabrir el último y anular un arqueo de caja.", sensible: true },
        ],
    },
    {
        clave: "portal",
        nombre: "Portal del socio",
        permisos: [
            { clave: "novedades.publicar", nivel: "gestionar", nombre: "Publicar novedades", descripcion: "Crear, editar y despublicar las novedades que ven las familias." },
            { clave: "portal.accesos", nivel: "especial", nombre: "Accesos de familias", descripcion: "Crear y desactivar los usuarios de las familias.", sensible: true, requiere: ["socios.ver"] },
        ],
    },
    {
        clave: "tablero",
        nombre: "Tablero",
        permisos: [
            { clave: "tablero.ver", nivel: "ver", nombre: "Ver", descripcion: "Ver el tablero de control con los números del club.", sensible: true },
        ],
    },
    {
        clave: "metricas",
        nombre: "Métricas",
        permisos: [
            { clave: "metricas.ver", nivel: "ver", nombre: "Ver", descripcion: "Ver las métricas de recaudación, asistencia e inscripciones.", sensible: true },
        ],
    },
    {
        clave: "usuarios",
        nombre: "Usuarios y roles",
        permisos: [
            { clave: "usuarios.ver", nivel: "ver", nombre: "Ver", descripcion: "Ver los usuarios del sistema y sus roles." },
            { clave: "usuarios.gestionar", nivel: "gestionar", nombre: "Gestionar", descripcion: "Crear, editar y desactivar usuarios.", sensible: true },
            { clave: "roles.gestionar", nivel: "especial", nombre: "Roles y permisos", descripcion: "Crear roles y decidir qué puede hacer cada uno.", sensible: true },
        ],
    },
    {
        clave: "datos",
        nombre: "Datos del club",
        permisos: [
            { clave: "datos.exportar", nivel: "especial", nombre: "Descargar todos los datos", descripcion: "Bajar en una planilla todo lo cargado: socios, familias, cuotas, recibos, tesorería y asistencia.", sensible: true },
        ],
    },
    {
        clave: "auditoria",
        nombre: "Auditoría",
        permisos: [
            { clave: "auditoria.ver", nivel: "ver", nombre: "Ver", descripcion: "Ver el registro de quién hizo cada cosa y cuándo.", sensible: true },
        ],
    },
] as const satisfies readonly DefModulo[];

export type Permiso = (typeof MODULOS)[number]["permisos"][number]["clave"];

export const TODOS_LOS_PERMISOS: readonly Permiso[] = MODULOS.flatMap((m) => m.permisos.map((p) => p.clave as Permiso));

const CONJUNTO = new Set<string>(TODOS_LOS_PERMISOS);

export const esPermiso = (valor: string): valor is Permiso => CONJUNTO.has(valor);

/** El permiso "ver" del módulo al que pertenece una clave, si ese módulo tiene uno. */
export function verDelModulo(clave: Permiso): Permiso | null {
    const modulo = MODULOS.find((m) => m.permisos.some((p) => p.clave === clave));
    const ver = modulo?.permisos.find((p) => p.nivel === "ver");
    return ver ? (ver.clave as Permiso) : null;
}

/**
 * Deja una lista de permisos lista para guardar: descarta claves que no existen, quita
 * repetidos y agrega el "ver" que cada permiso implica (gestionar o cobrar sin poder ver no
 * tiene sentido). Devuelve los permisos en el orden del catálogo.
 */
export function normalizarPermisos(lista: readonly string[]): Permiso[] {
    const elegidos = new Set<Permiso>();
    const agregar = (clave: string): void => {
        if (!esPermiso(clave) || elegidos.has(clave)) return;
        elegidos.add(clave);
        const ver = verDelModulo(clave);
        if (ver) agregar(ver);
        for (const otro of requeridosPor(clave)) agregar(otro);
    };
    for (const clave of lista) agregar(clave);
    return TODOS_LOS_PERMISOS.filter((p) => elegidos.has(p));
}

/** Permisos de otros módulos que una clave necesita para que su pantalla funcione. */
export function requeridosPor(clave: Permiso): readonly string[] {
    for (const modulo of MODULOS) {
        for (const p of modulo.permisos) {
            if (p.clave === clave) return "requiere" in p ? p.requiere : [];
        }
    }
    return [];
}

/** Catálogo tal como lo consume el panel de roles. */
export const catalogoParaPanel = () =>
    MODULOS.map((m) => ({
        clave: m.clave,
        nombre: m.nombre,
        permisos: m.permisos.map((p) => ({
            clave: p.clave,
            nivel: p.nivel,
            nombre: p.nombre,
            descripcion: p.descripcion,
            sensible: "sensible" in p ? Boolean(p.sensible) : false,
            requiere: "requiere" in p ? [...p.requiere] : [],
        })),
    }));

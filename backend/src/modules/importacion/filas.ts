/**
 * Lectura de las filas de la planilla de socios, sin base de datos (se prueba en filas.test.ts).
 *
 * La planilla la arma una persona en Excel: vienen documentos con puntos, fechas escritas de
 * varias maneras, montos con separador de miles y celdas vacías. Acá se limpia cada fila y
 * se dice qué está mal (errores: la fila no se importa) y qué conviene saber (avisos: se
 * importa igual).
 */

/** Una fila tal como llega de la planilla: cada celda puede ser texto, número o estar vacía. */
export interface FilaCruda {
    apellido?: unknown;
    nombre?: unknown;
    documento?: unknown;
    nacimiento?: unknown;
    actividad?: unknown;
    responsable?: unknown;
    documento_responsable?: unknown;
    telefono_responsable?: unknown;
    mail_responsable?: unknown;
    domicilio?: unknown;
    saldo_anterior?: unknown;
}

export interface FilaLeida {
    /** El número de fila en la planilla (la 2 es la primera con datos: la 1 son los títulos) */
    fila: number;
    apellido: string;
    nombre: string;
    dni: string | null;
    /** AAAA-MM-DD */
    nacimiento: string | null;
    /** Los nombres de actividad tal como vienen (una celda puede traer varias separadas por ";") */
    actividades: string[];
    responsable: string | null;
    dniResponsable: string | null;
    telefonoResponsable: string | null;
    mailResponsable: string | null;
    domicilio: string | null;
    /** Lo que debía al arrancar (0 = nada) */
    saldo: number;
    errores: string[];
    avisos: string[];
}

const texto = (valor: unknown): string => {
    if (valor === null || valor === undefined) return "";
    // Excel guarda los documentos y teléfonos como números
    if (typeof valor === "number") return Number.isFinite(valor) ? String(valor) : "";
    return String(valor).replace(/\s+/g, " ").trim();
};

const soloDigitos = (valor: string): string => valor.replace(/\D/g, "");

/** Minúsculas y sin acentos, para comparar nombres. */
export const normalizar = (valor: string): string =>
    valor.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Un DNI: de 7 a 9 números, con o sin puntos. Devuelve null si no lo es. */
export function leerDni(valor: unknown): string | null {
    const digitos = soloDigitos(texto(valor));
    return digitos.length >= 7 && digitos.length <= 9 ? digitos : null;
}

function fechaValida(anio: number, mes: number, dia: number): string | null {
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null;
    return fecha.toISOString().substring(0, 10);
}

/**
 * Una fecha escrita como 15/03/2014, 15-3-14, 2014-03-15 o lo que manda Excel para una celda
 * de fecha (AAAA-MM-DD con hora). Devuelve AAAA-MM-DD, o null si no es una fecha real.
 * Un año de dos cifras se toma de este siglo si no queda en el futuro (14 → 2014, 85 → 1985).
 */
export function leerFecha(valor: unknown, hoyISO: string): string | null {
    const t = texto(valor);
    if (!t) return null;
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
    if (iso) return fechaValida(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    const dma = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
    if (!dma) return null;
    let anio = Number(dma[3]);
    if (dma[3].length === 2) {
        const siglo = Math.floor(Number(hoyISO.substring(0, 4)) / 100) * 100;
        anio = siglo + anio > Number(hoyISO.substring(0, 4)) ? siglo - 100 + anio : siglo + anio;
    }
    return fechaValida(anio, Number(dma[2]), Number(dma[1]));
}

/**
 * Un monto escrito como 12500, 12.500, 12.500,50, $ 12.500 o 12500.5. Devuelve null si no
 * es un número. Un punto seguido de tres cifras es separador de miles, no de decimales.
 */
export function leerMonto(valor: unknown): number | null {
    if (typeof valor === "number") return Number.isFinite(valor) ? Math.round(valor * 100) / 100 : null;
    let t = texto(valor).replace(/[$\s]/g, "");
    if (!t) return null;
    if (!/^-?[\d.,]+$/.test(t)) return null;
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    const n = Number(t);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** ¿La fila está vacía? (Excel suele mandar filas en blanco al final) */
export function estaVacia(cruda: FilaCruda): boolean {
    return Object.values(cruda).every((v) => texto(v) === "");
}

/** Limpia una fila y anota lo que está mal. `fila` es su número en la planilla. */
export function leerFila(cruda: FilaCruda, fila: number, hoyISO: string): FilaLeida {
    const errores: string[] = [];
    const avisos: string[] = [];

    const apellido = texto(cruda.apellido);
    const nombre = texto(cruda.nombre);
    if (apellido.length < 2) errores.push("Falta el apellido.");
    if (nombre.length < 2) errores.push("Falta el nombre.");
    if (apellido.length > 100 || nombre.length > 100) errores.push("El nombre o el apellido son demasiado largos.");

    const documento = texto(cruda.documento);
    const dni = leerDni(cruda.documento);
    if (documento && !dni) errores.push(`El documento «${documento}» no parece un DNI (van de 7 a 9 números).`);
    if (!documento) avisos.push("Falta el documento: se carga igual y queda marcado para completarlo.");

    const nacimientoTexto = texto(cruda.nacimiento);
    const nacimiento = leerFecha(cruda.nacimiento, hoyISO);
    if (!nacimientoTexto) errores.push("Falta la fecha de nacimiento.");
    else if (!nacimiento) errores.push(`La fecha de nacimiento «${nacimientoTexto}» no se entiende. Escribila como 15/03/2014.`);
    else if (nacimiento > hoyISO) errores.push("La fecha de nacimiento está en el futuro.");
    else if (nacimiento < "1920-01-01") errores.push("La fecha de nacimiento es anterior a 1920.");

    const actividades = texto(cruda.actividad).split(";").map((a) => a.trim()).filter(Boolean);

    const responsable = texto(cruda.responsable) || null;
    const documentoResponsable = texto(cruda.documento_responsable);
    const dniResponsable = leerDni(cruda.documento_responsable);
    if (documentoResponsable && !dniResponsable) avisos.push(`El documento del responsable «${documentoResponsable}» no parece un DNI: no se guarda.`);

    const telefonoTexto = texto(cruda.telefono_responsable);
    const telefono = soloDigitos(telefonoTexto);
    const telefonoResponsable = telefono.length >= 6 && telefono.length <= 20 ? telefono : null;
    if (telefonoTexto && !telefonoResponsable) avisos.push(`El teléfono «${telefonoTexto}» no parece un teléfono: no se guarda.`);

    const mail = texto(cruda.mail_responsable).toLowerCase();
    const mailResponsable = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) && mail.length <= 100 ? mail : null;
    if (mail && !mailResponsable) avisos.push(`El mail «${mail}» no parece un mail: no se guarda.`);

    const saldoTexto = texto(cruda.saldo_anterior);
    const monto = leerMonto(cruda.saldo_anterior);
    let saldo = 0;
    if (saldoTexto && monto === null) errores.push(`El saldo anterior «${saldoTexto}» no es un número.`);
    else if (monto !== null && monto < 0) errores.push("El saldo anterior no puede ser negativo.");
    else if (monto !== null) saldo = monto;

    return {
        fila, apellido, nombre, dni, nacimiento,
        actividades, responsable, dniResponsable, telefonoResponsable, mailResponsable,
        domicilio: texto(cruda.domicilio) || null, saldo, errores, avisos,
    };
}

/** Marca como error las filas que repiten un documento, o una misma persona sin documento. */
export function marcarRepetidas(filas: FilaLeida[]): void {
    const vistas = new Map<string, number>();
    for (const f of filas) {
        if (f.errores.length > 0) continue;
        const clave = f.dni ? `d:${f.dni}` : `n:${normalizar(f.apellido)}|${normalizar(f.nombre)}|${f.nacimiento}`;
        const anterior = vistas.get(clave);
        if (anterior !== undefined) {
            f.errores.push(f.dni
                ? `El documento ${f.dni} ya está en la fila ${anterior}.`
                : `Esta persona ya está en la fila ${anterior} (mismo nombre y fecha de nacimiento).`);
        } else {
            vistas.set(clave, f.fila);
        }
    }
}

/** Los últimos 7 dígitos de un teléfono: así coinciden 2236001234 y 5492236001234. */
export const claveTelefono = (telefono: string | null): string => (telefono && telefono.length >= 6 ? telefono.slice(-7) : "");

/**
 * Con qué otras filas forma familia una fila: mismo documento del responsable; si no hay,
 * mismo teléfono y mismo apellido. Sin ninguno de los dos datos, cada socio va a su propia familia.
 */
export function claveDeFamilia(f: FilaLeida): string {
    if (f.dniResponsable) return `d:${f.dniResponsable}`;
    const telefono = claveTelefono(f.telefonoResponsable);
    if (telefono) return `t:${telefono}|${normalizar(f.apellido)}`;
    return `s:${f.fila}`;
}

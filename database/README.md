# 📂 database/

Archivos SQL organizados para el esquema `argentinos_del_sud` del Club Argentinos del Sud.

## Estructura

```
database/
├── README.md           ← Este archivo
├── 00_schema.sql       ← Crea el esquema y extensiones
├── 01_tables.sql       ← Todas las tablas en orden de dependencias
├── 02_indexes.sql      ← Índices de performance
├── 03_seed.sql         ← Datos iniciales (días, roles, admin)
├── 04_seed_demo.sql    ← Datos de prueba mínimos (10 alumnos, 1 mes de cuotas). Va al final, con la base completa
├── 05_audit_logs.sql   ← Tabla de auditoría (obligatoria: el backend la usa)
├── 06_baja_logica.sql  ← Columnas de baja lógica en pagos y horarios (para bases ya creadas)
├── 07_portal_socio.sql ← Portal del socio: rol "socio", accesos de familias y novedades
├── 08_profesor_usuario.sql ← Vincula cada usuario profesor con su ficha (ve solo sus cursos)
├── 09_roles_permisos.sql ← Roles configurables: permisos de cada rol (pantalla "Roles y permisos")
├── 10_tesoreria.sql    ← Tesorería: cuentas, cajas, centros y movimientos
├── 11_familias.sql     ← Familias y responsables: cada socio pertenece a una familia
├── 12_actividades.sql  ← Disciplinas, niveles y sedes; los grupos suman categoría por año de nacimiento
├── 13_cuotas_conceptos.sql ← Cuota social y de actividad, precios con vigencia y configuración del club
├── 14_descuentos.sql   ← Tipos de descuento, reglas (hermano, segunda actividad) y descuentos asignados
├── 15_recibos.sql      ← Recibos numerados por familia, medios de pago y saldo a favor
├── 16_seguridad_cuentas.sql ← Cambio de contraseña obligatorio, bloqueo por intentos y verificación en dos pasos
├── 17_cierres.sql      ← Cierre de mes y arqueo de caja en tesorería
├── 18_verificacion.sql ← Transferencias «a verificar» hasta que tesorería las confirma contra el banco
├── 19_compromisos.sql  ← Compromisos a pagar (puntuales o mensuales), que alimentan la proyección a 30 días
├── 20_importacion.sql  ← Socios sin documento cargado (para importar las planillas del club)
├── 21_resguardos.sql   ← Cerrar sesión de verdad, auditoría que no se toca y pagos anulados que no se reactivan
└── 99_drop_all.sql     ← ⚠️ Elimina todo (solo en dev)
```

## Uso

### Primera vez (crear todo + datos iniciales)
```bash
psql -U user -d mydb -f database/00_schema.sql
psql -U user -d mydb -f database/01_tables.sql
psql -U user -d mydb -f database/02_indexes.sql
psql -U user -d mydb -f database/05_audit_logs.sql
psql -U user -d mydb -f database/07_portal_socio.sql
psql -U user -d mydb -f database/08_profesor_usuario.sql
psql -U user -d mydb -f database/03_seed.sql
psql -U user -d mydb -f database/09_roles_permisos.sql
psql -U user -d mydb -f database/10_tesoreria.sql
psql -U user -d mydb -f database/11_familias.sql
psql -U user -d mydb -f database/12_actividades.sql
psql -U user -d mydb -f database/13_cuotas_conceptos.sql
psql -U user -d mydb -f database/14_descuentos.sql
psql -U user -d mydb -f database/15_recibos.sql
psql -U user -d mydb -f database/16_seguridad_cuentas.sql
psql -U user -d mydb -f database/17_cierres.sql
psql -U user -d mydb -f database/18_verificacion.sql
psql -U user -d mydb -f database/19_compromisos.sql
psql -U user -d mydb -f database/20_importacion.sql
psql -U user -d mydb -f database/21_resguardos.sql
```

El **09** va después del seed: les carga los permisos a los roles que el seed crea. Del **10** al **20** van en ese orden, cada uno después del anterior.

### Actualizar una base que ya existe

Si la base se creó antes de la baja lógica de pagos y horarios, hay que correr esto **antes** de deployar el backend
(si falta, el backend no arranca y lo avisa en el log). No modifica datos y se puede repetir sin problema.

```bash
psql -U user -d mydb -f database/06_baja_logica.sql
psql -U user -d mydb -f database/07_portal_socio.sql
psql -U user -d mydb -f database/08_profesor_usuario.sql
psql -U user -d mydb -f database/09_roles_permisos.sql
psql -U user -d mydb -f database/10_tesoreria.sql
psql -U user -d mydb -f database/11_familias.sql
psql -U user -d mydb -f database/12_actividades.sql
psql -U user -d mydb -f database/13_cuotas_conceptos.sql
psql -U user -d mydb -f database/14_descuentos.sql
psql -U user -d mydb -f database/15_recibos.sql
psql -U user -d mydb -f database/16_seguridad_cuentas.sql
psql -U user -d mydb -f database/17_cierres.sql
psql -U user -d mydb -f database/18_verificacion.sql
psql -U user -d mydb -f database/19_compromisos.sql
psql -U user -d mydb -f database/20_importacion.sql
psql -U user -d mydb -f database/21_resguardos.sql
```

Todos se pueden correr más de una vez y ninguno borra nada. Se corren con el usuario dueño de las tablas (`postgres`),
en este orden, **antes** de subir el backend nuevo.

- **06**, **08**, **09**, del **10** al **19** y el **21** son obligatorios: sin ellos el backend no arranca (y dice cuál falta).
- **21** suma tres resguardos que salieron de la revisión de seguridad. Cada usuario guarda desde cuándo valen sus
  sesiones: «Cerrar sesión» corta el acceso en el servidor (no solo en ese navegador), y lo mismo pasa cuando un
  administrador le reinicia los dos pasos a alguien. La base rechaza modificar o borrar un registro de auditoría, y
  rechaza volver a activar un pago anulado.
- **El usuario con el que entra el sistema** no tiene que ser `postgres` ni el dueño de las tablas. Se crea con
  `infra/usuario_de_la_aplicacion.sql`: puede leer, cargar y modificar, pero no borrar ni cambiar la estructura, y en
  la auditoría solo agrega. Toda la batería de pruebas pasa conectada con ese usuario. Los scripts de esta carpeta se
  siguen corriendo como `postgres`.
- **20** permite que un socio exista sin documento. Lo necesita la pantalla **Importar**, que carga socios, familias,
  inscripciones y deuda anterior desde una planilla de Excel: muestra primero qué va a pasar, importa las filas sin
  errores y se puede repetir sin duplicar a nadie (reconoce a cada socio por su documento, o por nombre y fecha de
  nacimiento si no lo tiene). Sin este script la importación falla en las filas sin documento; el resto del sistema
  anda igual. El permiso «Importar desde Excel» lo tiene de entrada solo el superadmin: se da desde Roles y permisos.
- **19** crea los compromisos a pagar: lo que el club sabe que tiene que pagar, puntual o todos los meses (Tesorería →
  A pagar). Pagar uno carga el egreso; uno mensual pasa solo al mes siguiente, el mismo día. Con eso el inicio de
  tesorería muestra la proyección a 30 días: la plata que va a haber si cobran todos y al ritmo de los últimos meses.
  No requiere un permiso nuevo: los carga y los paga quien puede cargar movimientos.
- **18** hace que los cobros por transferencia queden «a verificar»: el recibo se emite y la cuota queda paga, pero
  tesorería tiene la lista de lo que falta confirmar contra el banco (Tesorería → Controles). Si la transferencia no
  llegó, se anula el recibo. Al cobrar, el sistema avisa si el número de operación ya figura en otro recibo. Qué
  medios se verifican se elige en Cuentas y cajas (arranca solo la transferencia). Los cobros anteriores quedan como
  acreditados. El permiso nuevo «Verificar transferencias» lo reciben los roles que ya podían anular movimientos.
- **17** agrega dos controles de tesorería. El **cierre de mes** deja fijo ese mes y los anteriores: la base rechaza
  cualquier movimiento con fecha de un mes cerrado, y lo que haya que corregir se carga con fecha de hoy. Los meses se
  cierran en orden (la primera vez se puede empezar por cualquier mes terminado) y solo se reabre el último, con motivo.
  El **arqueo de caja** guarda lo que decía el sistema, lo que se contó y la diferencia; si se registra, entra a las
  cuentas «Sobrantes de caja» o «Faltantes de caja». El permiso nuevo «Cerrar el mes» lo reciben los roles que ya
  definían cuentas y cajas. El script no cierra ningún mes.
- **16** agrega la seguridad de las cuentas. Las contraseñas nuevas tienen al menos 10 caracteres; la que carga un
  administrador es provisoria y la persona elige la suya en el primer ingreso. Quien hoy tiene una contraseña más corta
  entra igual, pero el sistema le pide cambiarla en ese momento (también al `admin` inicial). Cinco intentos fallidos
  seguidos bloquean la cuenta 15 minutos; un administrador la puede desbloquear desde Usuarios. La verificación en dos
  pasos (código en el teléfono) la activa cada uno desde «Mi cuenta» y se puede exigir por rol desde Roles y permisos.
  El script no cambia ninguna contraseña. Los dos pasos nacen **obligatorios para los roles que manejan plata** (los que
  cobran, anulan cobros o cargan tesorería: de entrada `superadmin`, `admin` y `Tesorería`): en su próximo ingreso el
  sistema los lleva a activarlos con el teléfono. Se cambia por rol desde Roles y permisos, y volver a correr el script
  no pisa lo que el club haya decidido.
- **15** crea los recibos: todo cobro sale con un recibo numerado, que es de una familia y puede cubrir varias cuotas y
  pagarse con más de un medio. Lo que una familia paga de más queda como saldo a favor (cuenta «Pagos a cuenta» de tesorería)
  y se aplica solo a sus próximas cuotas. Un recibo no se borra: se anula, con motivo. La base rechaza borrar o cambiar el
  importe de recibos y pagos. Los pagos que ya existían reciben su recibo (uno por pago, numerados por fecha) la primera
  vez que arranca el backend nuevo.
- **14** crea los tipos de descuento con sus valores iniciales (Hermano 50 % sobre la actividad, Segunda actividad 0 %,
  Comisión directiva 100 % —también sobre la cuota social: sus hijos no pagan nada—, Personal del club 0 %, Beca) y copia las becas que ya existían como descuentos asignados de tipo Beca. La tabla `becas`
  queda como dato viejo. Los porcentajes se cambian desde **Descuentos y becas → Tipos y reglas**.
- **13** agrega a las cuotas el socio, el concepto (social o actividad), el vencimiento y la frase que explica el descuento.
  A las cuotas que ya existían no les cambia ningún importe. Crea la tabla de precios (cada grupo conserva el suyo como
  precio propio) y la configuración del club, con estos valores de arranque: vence el día 10, entre dos descuentos vale el
  mayor, sin redondeo, cuota social por socio y generación automática prendida. La cuota social arranca sin precio: mientras
  no se cargue en **Precios**, no se genera. De paso quita el borrado en cascada de las claves foráneas de `01_tables.sql`.
  Le da el permiso nuevo **Precios y reglas** a los roles que ya podían generar y anular cuotas; quien solo armaba los
  talleres deja de poder cambiar precios hasta que se le tilde ese permiso.
- **12** crea disciplinas, niveles y sedes. Los grupos que ya existían quedan «sin disciplina» y siguen funcionando igual;
  se les asigna desde **Actividades**.
- Con el backend nuevo las cuotas del mes **se generan solas**: una vez por día, al inscribir a alguien y con el botón
  «Actualizar». La primera vez que arranca genera las que falten del mes en curso (no duplica las que ya están). Si no se
  quiere eso todavía, se apaga en **Cuotas → Configuración** apenas se entra.
- **11** crea las tablas de familias y responsables. Los datos los completa el backend la primera vez que arranca: arma una
  familia para cada socio (junta a los que comparten apellido y teléfono del tutor) y pasa los accesos del portal a la familia.
- **10** crea las tablas de tesorería y carga como ingresos los pagos de cuotas que ya existían.
- **09** deja a los roles que ya existen con los mismos permisos que tenían: nadie nota diferencia al actualizar.
- **07** habilita el Portal del Socio. Si no se corre, el resto del sistema funciona igual y el portal avisa que falta.
  Si la aplicación se conecta con un usuario que no es el dueño de las tablas, descomentar los `GRANT` del final del script.

### Cargar datos de prueba (opcional)

Con la base completa (después del 14):

```bash
psql -U user -d mydb -f database/04_seed_demo.sql
```

### Cargar la demo completa para presentaciones (recomendado)

Genera 60 alumnos en 50 familias (diez con dos hermanos), 5 disciplinas (fútbol con Liga, Preliga y Academia por año de
nacimiento), 10 grupos en dos sedes, precios con un aumento a mitad de temporada, cuota social, becas y una familia de
comisión directiva, 9 meses de cuotas, un recibo por cada cobro a una familia (que también entra a tesorería) y 5 semanas de asistencia. Las cuotas
se generan con la misma función que usa el sistema: los hermanos tienen su descuento y cada cuota guarda la frase que lo
explica. Todo con fechas relativas a hoy (el Dashboard y las Métricas se ven con datos reales).

```bash
cd backend
npm run seed:demo                             # solo si la base no tiene alumnos
npm run seed:demo -- --archivar=<nombre_db>   # da de baja lógica lo que haya (no borra nada) y carga la demo al lado
npm run seed:demo -- --reset=<nombre_db>      # ⚠️ BORRA alumnos/talleres/cuotas/pagos y recarga (solo bases locales o de prueba)
npm run seed:demo -- --archivar=<nombre_db> --portal-password=<clave>   # además crea un acceso de demo al portal
npm run seed:demo -- --solo-accesos --profesor-password=<clave>         # no toca datos: solo crea el usuario de un profesor de la demo
```

`--archivar` es la opción para una base que ya se está usando: desactiva alumnos, familias, profesores, talleres, inscripciones,
descuentos, accesos del portal y novedades, y anula las cuotas pendientes sin pagos. Los pagos, las cuotas cobradas,
las asistencias y la auditoría quedan como están, y lo anterior se sigue viendo con el filtro **Inactivos**.

Con `--portal-password` se crea el usuario `familia.demo@argdelsud.com` (con la clave que elijas) de una familia con dos hermanos,
para mostrar el Portal del Socio. Sin ese parámetro no se crea ningún usuario.

Con `--profesor-password` se crea el usuario `carlos.gomez@argdelsud.com` (rol profesor), que es el profesor de dos
talleres de la demo: sirve para mostrar la pantalla **Mis cursos**. `--solo-accesos` crea esos usuarios (o les renueva
la clave) sobre los datos que ya están cargados, sin tocar nada más.

No toca usuarios, roles ni días. `--archivar` y `--reset` exigen escribir el nombre de la base para evitar accidentes.

### Probar

```bash
cd backend
npm test                                          # el cálculo de cuotas y la imputación de un cobro, sin base de datos
node scripts/api-check.mjs http://localhost:3000/api   # toda la API, contra una base de PRUEBAS con el backend levantado
```

### Borrar todo y empezar de cero (⚠️ DESTRUCTIVO)
```bash
psql -U user -d mydb -f database/99_drop_all.sql
```

## Notas

- Todas las tablas viven en el esquema `argentinos_del_sud`
- El backend usa **Prisma ORM** como fuente de verdad (`prisma/schema.prisma`)
- Estos SQL son un espejo manual para deploy directo, portabilidad, y documentación
- Si se modifica el schema de Prisma, hay que actualizar estos archivos también
- El usuario inicial es `admin@argdelsud.com` / `admin123` — **cambiar la contraseña antes de dar acceso a terceros** (Usuarios → editar)
- Fechas y horas se guardan en UTC; el backend calcula "hoy" y "el mes actual" en hora de Argentina

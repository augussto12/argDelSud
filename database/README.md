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
├── 04_seed_demo.sql    ← Datos de prueba mínimos (10 alumnos, 1 mes de cuotas)
├── 05_audit_logs.sql   ← Tabla de auditoría (obligatoria: el backend la usa)
├── 06_baja_logica.sql  ← Columnas de baja lógica en pagos y horarios (para bases ya creadas)
├── 07_portal_socio.sql ← Portal del socio: rol "socio", accesos de familias y novedades
├── 08_profesor_usuario.sql ← Vincula cada usuario profesor con su ficha (ve solo sus cursos)
├── 09_roles_permisos.sql ← Roles configurables: permisos de cada rol (pantalla "Roles y permisos")
├── 10_tesoreria.sql    ← Tesorería: cuentas, cajas, centros y movimientos
├── 11_familias.sql     ← Familias y responsables: cada socio pertenece a una familia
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
```

El **09** va después del seed: les carga los permisos a los roles que el seed crea. El **10** va después del 09 y el **11** después del 10.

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
```

- **06**, **08**, **09**, **10** y **11** son obligatorios: sin ellos el backend no arranca.
- **11** crea las tablas de familias y responsables. Los datos los completa el backend la primera vez que arranca: arma una
  familia para cada socio (junta a los que comparten apellido y teléfono del tutor) y pasa los accesos del portal a la familia.
- **10** crea las tablas de tesorería y carga como ingresos los pagos de cuotas que ya existían.
- **09** deja a los roles que ya existen con los mismos permisos que tenían: nadie nota diferencia al actualizar.
- **07** habilita el Portal del Socio. Si no se corre, el resto del sistema funciona igual y el portal avisa que falta.
  Si la aplicación se conecta con un usuario que no es el dueño de las tablas, descomentar los `GRANT` del final del script.

### Cargar datos de prueba (opcional)
```bash
psql -U user -d mydb -f database/04_seed_demo.sql
```

### Cargar la demo completa para presentaciones (recomendado)

Genera 60 alumnos en 50 familias (diez con dos hermanos), 8 talleres, 9 meses de cuotas y pagos y 5 semanas de asistencia,
todo con fechas relativas a hoy (el Dashboard y las Métricas se ven con datos reales).

```bash
cd backend
npm run seed:demo                             # solo si la base no tiene alumnos
npm run seed:demo -- --archivar=<nombre_db>   # da de baja lógica lo que haya (no borra nada) y carga la demo al lado
npm run seed:demo -- --reset=<nombre_db>      # ⚠️ BORRA alumnos/talleres/cuotas/pagos y recarga (solo bases locales o de prueba)
npm run seed:demo -- --archivar=<nombre_db> --portal-password=<clave>   # además crea un acceso de demo al portal
npm run seed:demo -- --solo-accesos --profesor-password=<clave>         # no toca datos: solo crea el usuario de un profesor de la demo
```

`--archivar` es la opción para una base que ya se está usando: desactiva alumnos, familias, profesores, talleres, inscripciones,
becas, accesos del portal y novedades, y anula las cuotas pendientes sin pagos. Los pagos, las cuotas cobradas,
las asistencias y la auditoría quedan como están, y lo anterior se sigue viendo con el filtro **Inactivos**.

Con `--portal-password` se crea el usuario `familia.demo@argdelsud.com` (con la clave que elijas) de una familia con dos hermanos,
para mostrar el Portal del Socio. Sin ese parámetro no se crea ningún usuario.

Con `--profesor-password` se crea el usuario `carlos.gomez@argdelsud.com` (rol profesor), que es el profesor de dos
talleres de la demo: sirve para mostrar la pantalla **Mis cursos**. `--solo-accesos` crea esos usuarios (o les renueva
la clave) sobre los datos que ya están cargados, sin tocar nada más.

No toca usuarios, roles ni días. `--archivar` y `--reset` exigen escribir el nombre de la base para evitar accidentes.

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

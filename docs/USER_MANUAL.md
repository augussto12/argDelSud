# 📘 Manual de Usuario — argDelSud

> Guía completa para el uso del sistema de gestión de talleres y cursos deportivos.

---

## Tabla de Contenidos

1. [Inicio de Sesión](#1-inicio-de-sesión)
2. [Panel Principal (Dashboard)](#2-panel-principal-dashboard)
3. [Alumnos](#3-alumnos)
4. [Profesores](#4-profesores)
5. [Talleres](#5-talleres)
6. [Asistencia](#6-asistencia)
7. [Tesorería](#7-tesorería)
8. [Becas](#8-becas)
9. [Usuarios](#9-usuarios)
10. [Auditoría](#10-auditoría)
11. [Métricas](#11-métricas)
12. [Errores y Validaciones](#12-errores-y-validaciones)
13. [Preguntas Frecuentes (FAQ)](#13-preguntas-frecuentes-faq)

---

## 1. Inicio de Sesión

### ¿Para qué sirve?
Es la puerta de entrada al sistema. Necesitás un email y contraseña proporcionados por el administrador.

### Cómo ingresar

1. Abrí el navegador y accedé a la URL del sistema.
2. Ingresá tu **email** y **contraseña**.
3. Hacé clic en **"Iniciar sesión"**.
4. Serás redirigido al Panel Principal.

### Cosas a tener en cuenta
- Si ingresás credenciales incorrectas, verás un mensaje: *"Credenciales inválidas"*.
- Después de muchos intentos fallidos, el sistema te bloqueará temporalmente por seguridad (15 minutos).
- Tu sesión dura **4 horas**. Después de ese tiempo, el sistema te pedirá volver a ingresar.

---

## 2. Panel Principal (Dashboard)

### ¿Para qué sirve?
Te da una visión general del estado del club de un vistazo: cuántos alumnos hay, cuántos talleres están activos, la recaudación del mes y un calendario con los horarios.

### Qué vas a encontrar

| Sección | Qué muestra |
|---------|-------------|
| **Tarjetas superiores** | Total de alumnos activos, talleres activos, profesores e inscripciones |
| **Recaudación** | Cuánto se cobró este mes vs. cuánto se esperaba cobrar |
| **Calendario** | Los talleres del mes con sus días y horarios |

> 💡 El Dashboard es de solo lectura — no se edita nada desde acá. Para hacer cambios, usá los módulos correspondientes.

---

## 3. Alumnos

### ¿Para qué sirve?
Gestionar la información de todos los alumnos inscriptos en el club: datos personales, contacto, tutor y estado.

### Cómo crear un alumno nuevo

1. Hacé clic en el botón **"+ Nuevo Alumno"**.
2. Completá el formulario:
   - **Nombre** *(obligatorio)* — Mínimo 2 caracteres
   - **Apellido** *(obligatorio)* — Mínimo 2 caracteres
   - **DNI** *(obligatorio)* — Solo números, entre 7 y 9 dígitos
   - **Fecha de Nacimiento** *(obligatorio)*
   - **Teléfono** — Solo números, máximo 15 dígitos
   - **Teléfono del Tutor** — Solo números, máximo 15 dígitos
   - **Nombre del Tutor**, **Dirección**, **Notas** — opcionales
3. Hacé clic en **"Crear"**.
4. Verás una notificación verde: *"Alumno creado exitosamente"*.

### Cómo editar un alumno

1. Buscá al alumno en la lista usando el **buscador** (podés buscar por nombre, apellido o DNI).
2. Hacé clic en el ícono de **lápiz** (✏️) en la fila del alumno.
3. Modificá los campos que necesites.
4. Hacé clic en **"Guardar Cambios"**.

### Cómo desactivar un alumno

1. Hacé clic en el ícono de **prohibido** (🚫) en la fila del alumno.
2. Confirmá en el diálogo que aparece.
3. El alumno no se borra — pasa a la pestaña **"Inactivos"**. Además se lo da de baja de sus talleres
   (libera el cupo y no se le generan más cuotas). Sus cuotas y pagos anteriores se conservan.

### Cómo reactivar un alumno

1. Elegí la pestaña **"Inactivos"** (al lado del buscador).
2. Hacé clic en **"Reactivar"**.
3. Volvé a inscribirlo en sus talleres desde la sección Talleres.

> Si al crear un alumno el sistema avisa que el DNI ya existe pero está desactivado, buscalo en "Inactivos" y reactivalo.

### Cómo ver el historial de asistencia de un alumno

1. Hacé clic en el ícono de **planilla** (📋) en la fila del alumno.
2. Vas a ver su porcentaje de asistencia, presentes y ausentes, y el detalle día por día.
3. Si está en más de un taller, podés filtrar por taller.

### Funcionalidades clave
- **Buscador**: Filtrá por nombre, apellido o DNI escribiendo en el campo de búsqueda.
- **Filtro de estado**: Pestañas "Activos" e "Inactivos".
- **Profesores**: un usuario con rol profesor ve esta pantalla como **"Mis alumnos"**, solo con los alumnos inscriptos en sus cursos. Puede consultar el historial, pero no crear, editar ni desactivar.

---

## 4. Profesores

### ¿Para qué sirve?
Administrar la información de los profesores que dictan talleres en el club.

### Cómo crear un profesor

1. Hacé clic en **"+ Nuevo Profesor"**.
2. Completá el formulario:
   - **Nombre** *(obligatorio)* — Mínimo 2 caracteres
   - **Apellido** *(obligatorio)* — Mínimo 2 caracteres
   - **DNI** *(obligatorio)* — Solo números, 7 a 9 dígitos
   - **Teléfono** — Solo números
   - **Email** — Debe ser un email válido (ej: profesor@mail.com)
   - **Especialidad** — Opcional (ej: "Fútbol", "Natación")
3. Hacé clic en **"Crear"**.

### Cómo editar o desactivar
Funciona exactamente igual que en Alumnos: ícono de lápiz para editar, papelera para desactivar.

> ⚠️ **Importante**: Un profesor no puede ser eliminado si tiene talleres activos asignados. Primero debés reasignar o desactivar esos talleres.

---

## 5. Talleres

### ¿Para qué sirve?
Crear y gestionar los talleres/cursos del club, asignar profesores, definir horarios y gestionar las inscripciones de alumnos.

### Cómo crear un taller

1. Hacé clic en **"+ Nuevo Taller"**.
2. Completá el formulario:
   - **Nombre** *(obligatorio)* — Ej: "Fútbol Sub-12"
   - **Categoría** *(obligatorio)* — Seleccioná del desplegable
   - **Precio Mensual** *(obligatorio)* — Valor mayor a $0
   - **Cupo Máximo** *(obligatorio)* — Número de vacantes
   - **Profesor** *(obligatorio)* — Seleccioná del desplegable
   - **Fecha de Inicio / Fin** *(obligatorio)* — Período del taller
3. **Días y Horarios**:
   - Hacé clic en **"+ Agregar día"**.
   - Seleccioná el día de la semana, hora de inicio y hora de fin.
   - Podés agregar múltiples días (ej: Lunes y Miércoles).
   - Usá la **X** para eliminar un día que no querés.
4. Hacé clic en **"Crear"**.

### Cómo inscribir un alumno al taller

1. En la tarjeta del taller, hacé clic en el ícono de **persona con +** (👤+).
2. Se abre un buscador — escribí el nombre o DNI del alumno.
3. Seleccionalo de la lista.
4. Confirmá la inscripción.

### Cómo desinscribir un alumno

1. Hacé clic en el ícono de **ojo** (👁️) para ver el detalle del taller.
2. En la lista de inscriptos, hacé clic en el ícono para desinscribir al alumno.

### Cómo ver el detalle del taller

Hacé clic en el ícono de **ojo** (👁️) — verás: datos del taller, lista de inscriptos, barra de cupo (con color rojo si está lleno).

### Funcionalidades clave
- **Barra de cupo**: Muestra visualmente cuántos inscriptos hay vs. el máximo. Se pone roja cuando el taller está lleno.
- **Filtro por categoría**: Filtrá talleres por su categoría deportiva.
- **Buscador**: Buscá talleres por nombre.

---

## 6. Asistencia

### ¿Para qué sirve?
Registrar la asistencia diaria de los alumnos a cada taller. Es el módulo que usan los profesores o administradores al inicio de cada clase.

### Cómo tomar asistencia

1. **Seleccioná el taller** del desplegable.
2. **Seleccioná la fecha** (por defecto es hoy).
3. Aparecerá la lista de alumnos inscriptos en ese taller.
4. Marcá como **"Presente"** o **"Ausente"** a cada alumno.
5. Hacé clic en **"Guardar Asistencia"**.
6. Verás una notificación verde: *"Asistencia registrada correctamente"*.

### Cómo ver el historial de asistencia de un alumno

Desde la sección **Alumnos**, con el ícono de planilla (📋) de cada alumno. Ver "Alumnos → Cómo ver el historial de asistencia".

### Funcionalidades clave
- **Acceso para profesores**: los usuarios con rol profesor pasan lista desde el celular y solo de sus cursos. Llegan desde **Mis cursos** con el curso ya elegido (ver "Usuarios → Qué ve un profesor").
- **Asistencia retroactiva**: podés cambiar la fecha para cargar o corregir días anteriores. No se pueden cargar fechas futuras.
- **Aviso de día**: si la fecha elegida no coincide con los días en que se dicta el taller, aparece un aviso antes de guardar.
- **Sin marcar**: los alumnos que queden sin marcar se guardan como ausentes (el sistema lo avisa antes).
- **Una lista por día**: si volvés a guardar el mismo taller y día, se actualiza la lista anterior.
- **Cambios sin guardar**: si cambiás de taller o de fecha con marcas sin guardar, el sistema pide confirmación.

---

## 7. Tesorería

### ¿Para qué sirve?
Es el módulo financiero del club. Gestiona las cuotas mensuales, registra pagos, identifica deudores y lleva la cuenta corriente de cada alumno.

### Secciones dentro de Tesorería

El módulo tiene pestañas internas para organizar el trabajo:

| Pestaña | Función |
|---------|---------|
| **Cuotas** | Ver y filtrar todas las cuotas generadas |
| **Deudores** | Lista de alumnos con cuotas pendientes |
| **Cuenta Alumno** | Estado de cuenta detallado de un alumno |

### Cómo generar cuotas

1. En la pestaña **"Cuotas del Mes"** elegí el **mes** y el **año**.
2. Hacé clic en **"Generar cuotas de <mes>"** y confirmá.
3. Se generan las cuotas de todos los alumnos activos inscriptos en talleres activos, con el precio del taller
   y la mejor beca vigente en ese mes.

A tener en cuenta:
- Se puede repetir sin riesgo: las cuotas que ya existen **no se duplican ni se modifican**.
- No se generan cuotas de un taller fuera de sus fechas de inicio y fin (el sistema avisa cuáles quedaron afuera).
- No se le cobra a un alumno un mes anterior a su inscripción.
- Una beca del 100% deja la cuota en $0 y queda directamente como pagada.

### Cómo registrar un pago

1. Buscá la cuota en **"Cuotas del Mes"**, o buscá al alumno en **"Cuenta Alumno"** (ahí ves todas sus cuotas juntas).
2. Hacé clic en **"Cobrar"**.
3. Completá:
   - **Monto** — viene cargado el saldo pendiente. Si es menos, queda como pago parcial. No puede superar el saldo.
   - **Método de pago** — Efectivo, Transferencia o Débito
   - **Observaciones** — Opcional (por ejemplo, el número de comprobante)
4. Hacé clic en **"Registrar Pago"**.
5. Cuando lo abonado cubre el total, la cuota pasa automáticamente a **"Pagada"**.

### Cómo corregir un pago mal cargado

1. Abrí el **detalle** de la cuota (ícono de ojo 👁️).
2. En "Pagos registrados", hacé clic en **"Anular"** en ese pago y confirmá.
3. La cuota vuelve a quedar con ese saldo pendiente.

El pago **no se borra**: queda en el detalle, tachado y marcado como "Anulado", con la fecha. También queda en Auditoría quién lo anuló.

### Cómo anular una cuota

1. Encontrá la cuota en la lista.
2. Hacé clic en el ícono de **prohibido** (🚫) y confirmá.
3. La cuota pasa a estado *"Anulada"* y ya no se cuenta como deuda ni en las métricas.

> Una cuota con pagos registrados no se puede anular: primero hay que anular sus pagos desde el detalle.

> **Nada se borra en el sistema.** Alumnos, profesores, talleres, usuarios y becas se desactivan; las cuotas y los pagos se anulan; al quitar un día de un taller, ese horario queda guardado como inactivo.

### Deudores

Lista de alumnos con cuotas pendientes, ordenada por antigüedad de la deuda. **"Mes en curso"** significa que solo
debe la cuota del mes actual (todavía no está atrasado). Con **"Ver cuenta"** pasás directo a su cuenta para cobrarle.

### Estados de una cuota

| Estado | Color | Significado |
|--------|-------|-------------|
| **Pendiente** | 🟡 Amarillo | No fue pagada todavía |
| **Pagada** | 🟢 Verde | Fue pagada en su totalidad |
| **Anulada** | ⚫ Gris | Fue cancelada, no genera deuda |

---

## 8. Becas

### ¿Para qué sirve?
Aplicar descuentos porcentuales a las cuotas de alumnos que tienen algún beneficio (mérito deportivo, situación económica, etc.).

### Cómo crear una beca

1. Hacé clic en **"+ Nueva Beca"**.
2. **Seleccioná la inscripción**: Buscá al alumno por nombre, apellido o DNI en el buscador. Seleccionalo de la lista.
3. Completá:
   - **% Descuento** *(obligatorio)* — Número entre 1 y 100
   - **Motivo** — Opcional, pero útil para recordar por qué se dio
   - **Fecha Desde** *(obligatorio)*
   - **Fecha Hasta** *(obligatorio)*
4. **Aplicar a cuota actual** (checkbox): Si está activo, el descuento se aplica automáticamente a la cuota pendiente del mes actual.
5. Hacé clic en **"Crear Beca"**.

### Cómo editar una beca

1. Hacé clic en el ícono de **lápiz** (✏️) en la fila de la beca.
2. Modificá los campos (porcentaje, fechas, motivo).
3. Hacé clic en **"Actualizar"**.

### Cómo desactivar una beca

1. Hacé clic en el ícono de **X** roja en la fila de la beca.
2. Confirmá.
3. La beca deja de aplicarse a las cuotas futuras.

### Funcionalidades clave
- **Filtro de estado**: Filtrá entre becas activas, inactivas, o todas.
- **Aplicación automática**: Al crear o editar una beca con el checkbox activo, el sistema recalcula la cuota del mes actual automáticamente.

---

## 9. Usuarios

### ¿Para qué sirve?
Administrar las cuentas de acceso al sistema. Solo el **Superadmin** puede acceder a este módulo.

### Roles disponibles

| Rol | Qué puede hacer |
|-----|-----------------|
| **Superadmin** | Todo: crear usuarios, gestionar talleres, ver auditoría, etc. |
| **Admin** | Gestionar alumnos, profesores, talleres, cuotas, becas. No puede crear usuarios. |
| **Profesor** | Ve sus cursos y sus alumnos, y pasa lista. No ve tesorería, becas ni los datos de otros cursos. |

### Qué ve un profesor

Un usuario con rol **Profesor** *es* el profesor: no hay que vincularlo a nada.

- Al crearlo, el sistema le arma su ficha en **Profesores**. Si esa persona ya estaba cargada ahí con el **mismo email**,
  el usuario toma esa ficha y entra directamente con los cursos que ya tenía asignados.
- Si es nuevo, aparece en Profesores sin DNI ("Sin cargar"): se completa después, y los cursos se le asignan desde **Talleres**.

Al ingresar, el profesor tiene tres secciones:

| Sección | Qué muestra |
|---------|-------------|
| **Mis cursos** | Sus talleres con días y horarios, cuántos inscriptos tiene, el promedio de asistencia y la última clase. Resalta la clase de hoy y avisa si quedó alguna clase de la última semana sin pasar lista. Tocando "Ver alumnos" aparece cada alumno con su edad, su tutor, su porcentaje de asistencia y un botón para llamar; si faltó a las últimas clases, lo marca. |
| **Mis alumnos** | Los alumnos inscriptos en sus cursos, con su historial de asistencia. |
| **Pasar lista** | La lista de un curso suyo para el día elegido. |

Si a un usuario le cambian el rol, su ficha de profesor no se toca: sigue figurando como profesor de sus talleres.

### Cómo crear un usuario

1. Hacé clic en **"+ Nuevo Usuario"**.
2. Completá:
   - **Nombre** *(obligatorio)* — Mínimo 2 caracteres
   - **Email** *(obligatorio)* — Debe ser un email válido y no repetido
   - **Contraseña** *(obligatorio)* — Mínimo 6 caracteres
   - **Rol** *(obligatorio)* — Seleccioná del desplegable
3. Hacé clic en **"Crear"**.

### Cómo editar un usuario

1. Hacé clic en el ícono de **lápiz** (✏️).
2. Podés cambiar nombre, email, rol.
3. Si dejás la contraseña vacía, **no se cambia** — solo se actualiza si escribís una nueva.
4. Hacé clic en **"Guardar Cambios"**.

El cambio de rol aplica al instante (el usuario no necesita volver a iniciar sesión).

### Cómo desactivar o reactivar un usuario

1. Hacé clic en el ícono de **usuario tachado** y confirmá. El usuario pierde el acceso en el momento, pero su historial se mantiene.
2. Para devolverle el acceso, hacé clic en **"Reactivar"** en su fila.

Protecciones: no podés desactivarte ni cambiarte el rol a vos mismo, y el sistema no permite quedarse sin ningún superadmin activo.

---

## 10. Auditoría

### ¿Para qué sirve?
Ver un registro detallado de todas las acciones realizadas en el sistema: quién hizo qué, cuándo, y desde dónde.

### Qué muestra

Cada registro incluye:
- **Fecha y hora** de la acción
- **Usuario** que la realizó
- **Acción** (login, crear, editar, eliminar)
- **Entidad** afectada (alumno, taller, cuota, etc.)
- **Detalle** con información específica del cambio

### Cómo filtrar los registros

Usá los filtros disponibles:
- **Por usuario** — Ver solo acciones de un usuario específico
- **Por acción** — Filtrar por tipo (login, crear, editar, eliminar)
- **Por entidad** — Filtrar por módulo (alumno, taller, etc.)
- **Por fecha** — Rango de fechas (desde/hasta)

> 💡 Este módulo es de solo lectura. Los registros no se pueden editar ni eliminar — esto garantiza la integridad de la auditoría.

---

## 11. Métricas

### ¿Para qué sirve?
Visualizar estadísticas avanzadas y tendencias del club: crecimiento, comparativas entre períodos, y rendimiento general.

### Qué vas a encontrar
- Gráficos de tendencia de inscripciones
- Comparativas de recaudación entre meses
- Indicadores de rendimiento por taller

> 💡 Las métricas se actualizan automáticamente con los datos del sistema.

---

## 11 bis. Portal del Socio

### ¿Para qué sirve?
Es la parte del sistema que usan las **familias**, desde el celular. Cada familia entra con su email y contraseña
y ve solo a sus hijos (o a sí mismo, si es un socio adulto).

### Qué ve la familia
- **Inicio**: estado de cuenta, actividades con días y horarios, y las novedades del club.
- **Cuotas**: todas las cuotas con su estado y los pagos registrados.
- **Asistencia**: presentes y ausentes de los últimos 90 días.
- **Carnet**: carnet digital con un código QR. Quien lo escanea (la portería, un comercio adherido) ve si el socio está activo y al día.

Si la familia tiene más de un hijo en el club, elige a quién ver con los botones de arriba.

> El pago online todavía no está disponible: figura como "próximamente".

### Cómo dar acceso a una familia (administración)
1. Entrá a **Portal del Socio** en el menú y hacé clic en **"Nuevo acceso"**.
2. Buscá y agregá al alumno. Si son hermanos, agregalos a todos en el mismo acceso.
3. Completá el nombre de la familia, el email con el que van a ingresar y una contraseña.
4. Hacé clic en **"Crear acceso"** y pasale el email y la contraseña a la familia.

Para quitarle el acceso a alguien usá **"Desactivar"** (se puede reactivar después).

### Cómo publicar una novedad
1. En **Portal del Socio**, pestaña **"Novedades"**, hacé clic en **"Nueva novedad"**.
2. Escribí el título y el contenido y hacé clic en **"Publicar"**.
3. Para que deje de verse usá **"Ocultar"**. No se borra: la podés volver a publicar.

---

## 12. Errores y Validaciones

### Los asteriscos rojos (*)

Cuando ves un campo con un **asterisco rojo** al lado del nombre, significa que es **obligatorio**. No podés guardar el formulario si ese campo está vacío.

### Mensajes de error debajo de los campos

Si completás algo mal, el error aparece **debajo del campo específico** en color rojo:

| Mensaje | Qué significa | Cómo solucionarlo |
|---------|---------------|-------------------|
| *"El nombre es obligatorio"* | Dejaste el campo vacío | Escribí el nombre |
| *"Mínimo 2 caracteres"* | Escribiste muy poco | Agregá más caracteres |
| *"El DNI es obligatorio"* | Falta el DNI | Ingresá el número |
| *"El DNI debe tener al menos 7 dígitos"* | DNI muy corto | Verificá que sea correcto |
| *"Formato de email inválido"* | El email no tiene el formato correcto | Asegurate que tenga @ y un dominio (ej: user@mail.com) |
| *"Mínimo 6 caracteres"* | Contraseña muy corta | Usá una contraseña más larga |
| *"Ingresá un precio válido mayor a 0"* | El precio está vacío o es $0 | Poné un valor positivo |
| *"Debe ser entre 1 y 100"* | El porcentaje de beca está fuera de rango | Poné un valor entre 1 y 100 |
| *"Seleccioná un profesor"* | No elegiste profesor del desplegable | Seleccioná uno |
| *"La fecha de inicio es obligatoria"* | Falta una fecha | Elegí una fecha del calendario |

### Borde rojo en los campos

Cuando un campo tiene un **borde rojo**, significa que tiene un error. Al empezar a corregirlo (escribir o seleccionar algo), el borde rojo y el mensaje desaparecen automáticamente.

### Notificaciones Toast (esquina derecha)

Después de cada acción, aparece una notificación deslizante en la esquina:

| Color | Tipo | Ejemplo |
|-------|------|---------|
| 🟢 **Verde** | Éxito | *"Alumno creado exitosamente"* |
| 🔴 **Rojo** | Error | *"Error al guardar"*, *"Ya existe un alumno con ese DNI"* |

Estas notificaciones desaparecen solas después de unos segundos.

---

## 13. Preguntas Frecuentes (FAQ)

### Generales

**❓ La pantalla está en blanco al entrar a un módulo**
> Es normal por unos segundos — el sistema está cargando los datos. Verás un indicador de carga (spinner girando). Si tarda más de 30 segundos, refrescá la página.

**❓ Mi sesión se cerró sola**
> Las sesiones duran 4 horas por seguridad. Volvé a iniciar sesión normalmente.

**❓ No tengo acceso a un módulo**
> Depende de tu rol. Los profesores ven Mis cursos, Mis alumnos y Pasar lista. Si necesitás más acceso, pedile al administrador que te suba el rol.

### Alumnos / Profesores

**❓ Quiero dar de baja a un alumno pero aparece un error**
> Verificá que el alumno no tenga cuotas pendientes o inscripciones activas. Primero resolvé esas situaciones y después desactivalo.

**❓ Intenté crear un alumno y dice "Ya existe un alumno con ese DNI"**
> El DNI es único en el sistema. Buscá al alumno existente — puede que esté inactivo. Si es el caso, podés reactivarlo editándolo.

**❓ El campo de DNI no me deja escribir letras**
> Es correcto: el DNI solo acepta números (dígitos). Esto previene errores de carga.

### Talleres

**❓ No puedo inscribir más alumnos a un taller**
> El taller alcanzó su cupo máximo. Podés aumentar el cupo editando el taller, o desinscribir algún alumno para liberar lugar.

**❓ ¿Puedo tener un taller con más de un profesor?**
> Actualmente, cada taller tiene un solo profesor asignado. Para actividades con múltiples profesores, creá talleres separados.

### Tesorería

**❓ ¿Cómo genero las cuotas del mes?**
> Usá el botón "Generar Masivo" — genera cuotas para todas las inscripciones activas de un mes y año específico. Si una cuota ya existe, no la duplica.

**❓ Un alumno me pagó de más, ¿qué hago?**
> Registrá el pago con el monto real que pagó. El sistema mantiene el registro del monto abonado vs. el monto final de la cuota.

**❓ ¿Puedo anular un pago ya registrado?**
> Sí, buscá el pago en la sección de pagos y hacé clic en eliminar. La cuota volverá al estado que corresponda.

**❓ ¿Las becas se aplican automáticamente a las cuotas?**
> Al crear una beca con el checkbox "Aplicar a la cuota actual" activo, sí. Para meses futuros, las cuotas nuevas toman el descuento automáticamente si la beca está activa en ese período.

### Usuarios

**❓ Olvidé mi contraseña, ¿cómo la recupero?**
> Actualmente no hay recuperación automática. Pedile al superadmin que te edite la contraseña desde el módulo de Usuarios.

**❓ ¿Puedo borrar un usuario?**
> No se borran — se desactivan. El historial de acciones queda asociado al usuario para la auditoría.

---

> 📌 **¿Tenés dudas que no están en este manual?** Contactá al administrador del sistema.

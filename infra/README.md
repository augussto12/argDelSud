# Puesta a punto del servidor

Lo que hace falta en el servidor antes de cargar datos reales del club, en el orden en que conviene hacerlo.
Los scripts de esta carpeta están probados en una base local; **en el servidor todavía no se corrió nada**.

| Archivo | Para qué |
|---|---|
| `usuario_de_la_aplicacion.sql` | Crea el usuario con el que el sistema entra a la base: lee, carga y modifica, pero no borra ni cambia tablas |
| `copia_diaria.sh` | Copia diaria de la base, cifrada, con 30 días de retención y subida a un destino externo |
| `probar_restauracion.sh` | Prueba mensual: abre una copia, la restaura en una base aparte y cuenta lo que trajo |

## 1. Repositorio privado

1. En GitHub: Settings → General → Change visibility → Private.
2. El servidor baja el código con `git pull`. Con el repositorio privado necesita una llave de solo lectura:
   en el servidor `ssh-keygen -t ed25519 -f ~/.ssh/argdelsud_deploy -N ""`, cargar la parte pública en GitHub
   (Settings → Deploy keys, sin permiso de escritura) y cambiar el origen a `git@github.com:augussto12/argDelSud.git`.

## 2. Dirección propia con HTTPS

Necesita el dominio.

1. Apuntar el dominio (registro A) a la IP del servidor.
2. En Nginx Proxy Manager: un Proxy Host del dominio al contenedor `argdelsud-frontend`, puerto 80, con certificado de
   Let's Encrypt, «Force SSL», «HTTP/2» y «HSTS».
3. En `docker-compose.yml`: quitar `ports` del backend (el frontend le habla por la red interna) y dejar el del frontend
   solo para el servidor (`127.0.0.1:8092:80`) o quitarlo. Hoy los dos puertos están abiertos a internet sin cifrar.
4. En el `.env` del servidor: `FRONTEND_URL=https://el-dominio`.
5. Comprobar desde afuera que `http://IP:8092` y `http://IP:3002` ya no responden.

## 3. Base y usuario propios

Hoy el club comparte base y usuario con otros proyectos. El usuario nuevo no puede borrar.

1. Copia de la base (ver el punto 4, o un `pg_dump` a mano).
2. Crear la base del club y pasar los datos:
   ```bash
   docker exec postgres-db psql -U postgres -c "CREATE DATABASE club_argdelsud"
   docker exec postgres-db pg_dump -U postgres -d vps_apps_db -n argentinos_del_sud -Fc --no-owner \
     | docker exec -i postgres-db pg_restore -U postgres -d club_argdelsud --no-owner --no-privileges
   ```
3. Correr en la base nueva, como `postgres`, los scripts de `database/` que falten (del 09 al 21, en orden).
4. Crear el usuario de la aplicación, con una clave larga al azar (`openssl rand -hex 24`):
   ```bash
   docker exec -i postgres-db psql -U postgres -d club_argdelsud \
     -v usuario=club_app -v clave='LA-CLAVE' < infra/usuario_de_la_aplicacion.sql
   ```
   Tiene que terminar con «ok: sin permiso de borrado en ninguna tabla».
5. En el `.env` del servidor: `DATABASE_URL=postgresql://club_app:LA-CLAVE@postgres-db:5432/club_argdelsud?schema=argentinos_del_sud`.
   El backend ya está en la red de `postgres-db`: se conecta por nombre, sin pasar por la IP pública.
6. Reconstruir y levantar. Cuando esté comprobado, el esquema viejo de `vps_apps_db` queda como respaldo: no se borra.

Los scripts de `database/` se siguen corriendo como `postgres`. Las tablas que crean ya nacen con los permisos del
usuario de la aplicación.

## 4. Copias diarias

1. En tu computadora, una sola vez, generar el par de claves:
   ```bash
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -out copias_privada.pem
   openssl pkey -in copias_privada.pem -pubout -out copias_publica.pem
   ```
   `copias_privada.pem` **no va al servidor ni al repositorio**: guardala en dos lugares seguros. Sin ella las copias
   no se pueden abrir.
2. Subir `copias_publica.pem` a `/root/backups/argdelsud/` y dejar esta carpeta en `/opt/argdelsud/infra/`.
3. Elegir dónde se guardan afuera (un almacenamiento de objetos o un disco en la nube) y configurarlo con `rclone config`.
4. Probar a mano: `BASE=club_argdelsud ESQUEMA= REMOTO=copias:club /opt/argdelsud/infra/copia_diaria.sh`
5. Programarla (`crontab -e`, como root), todos los días a las 3:15:
   ```
   15 3 * * * BASE=club_argdelsud ESQUEMA= REMOTO=copias:club AVISO_URL=https://... /opt/argdelsud/infra/copia_diaria.sh >> /var/log/argdelsud-copias.log 2>&1
   ```
6. Una vez por mes, en tu computadora, bajar la última copia y correr `probar_restauracion.sh`.

Mientras el club siga en la base compartida, la copia va con `BASE=vps_apps_db` y sin `ESQUEMA=` (toma solo el esquema
del club).

## 5. Avisos

Un servicio de monitoreo externo (tiene que estar fuera del servidor, si no, no se entera de una caída) con dos controles:

- La dirección del sistema: `https://el-dominio/api/health` cada cinco minutos.
- La copia diaria: el script avisa a `AVISO_URL` cuando termina bien. Si un día no avisa, el servicio te avisa a vos.

Los intentos repetidos de ingreso quedan en la auditoría (`login_fallido`, `cuenta_bloqueada`).

## 6. Entorno de prueba

Una segunda copia del sistema en el mismo servidor, con su propia base (`club_argdelsud_prueba`) y datos de demostración,
en otro subdominio. Sirve para que el club pruebe cada entrega sin tocar los datos reales. Se levanta con el mismo
`docker-compose.yml`, otro nombre de proyecto (`-p argdelsud-prueba`) y otro `.env`.

## Antes de cargar datos reales

- [ ] El repositorio es privado.
- [ ] Se entra solo por `https://` y los puertos 3002 y 8092 no responden desde afuera.
- [ ] El sistema se conecta con `club_app`, que no puede borrar.
- [ ] La copia diaria corre, sale del servidor y se probó una restauración.
- [ ] Llega el aviso si el sistema se cae.
- [ ] `JWT_SECRET` es una clave al azar de 64 caracteres, distinta de la del entorno de prueba.
- [ ] El administrador inicial ya no tiene la contraseña de fábrica: entró, la cambió y activó los dos pasos.
- [ ] Administración general, Administración y Tesorería exigen los dos pasos (Roles y permisos).
- [ ] No quedan activos usuarios de prueba ni de demostración.
- [ ] Las pruebas automáticas (`backend/scripts/api-check.mjs`) nunca se corrieron contra esta base: cambian la
      contraseña del administrador y le sacan la exigencia de los dos pasos a los roles.

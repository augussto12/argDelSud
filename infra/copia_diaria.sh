#!/usr/bin/env bash
# =====================================================
# copia_diaria.sh — Copia de seguridad diaria de la base del club
# =====================================================
# Saca un volcado completo de la base, lo cifra con AES-256 y lo guarda con fecha. Borra las
# copias de más de 30 días. Si hay un destino externo configurado, las sube ahí: la copia sale
# del servidor ya cifrada.
#
# El cifrado es de clave pública: en el servidor está solo la clave que CIERRA
# (copias_publica.pem). La que ABRE (copias_privada.pem) la guarda el responsable fuera del
# servidor. Así, quien entre al servidor no puede leer las copias.
#
# Cómo generar el par de claves (una sola vez, en la computadora del responsable):
#   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -out copias_privada.pem
#   openssl pkey -in copias_privada.pem -pubout -out copias_publica.pem
# Al servidor se sube solamente copias_publica.pem. La privada se guarda en dos lugares
# seguros: sin ella las copias no se pueden abrir.
#
# Uso (los valores entre corchetes son los que toma si no se le dice otra cosa):
#   BASE=nombre_de_la_base ./copia_diaria.sh
#
#   CONTENEDOR     contenedor de PostgreSQL                     [postgres-db]
#   ESQUEMA        solo ese esquema; vacío = la base entera      [argentinos_del_sud]
#   DESTINO        carpeta donde quedan las copias               [/root/backups/argdelsud/diarias]
#   CLAVE_PUBLICA  la clave que cierra                           [/root/backups/argdelsud/copias_publica.pem]
#   DIAS           cuántos días se conservan                     [30]
#   REMOTO         destino de rclone, por ejemplo  copias:club   [vacío = no sube]
#   AVISO_URL      dirección a la que se avisa que salió bien    [vacío = no avisa]
#
# Para que corra todos los días a las 3:15 (crontab -e, como root):
#   15 3 * * * BASE=nombre_de_la_base /opt/argdelsud/infra/copia_diaria.sh >> /var/log/argdelsud-copias.log 2>&1
#
# Sale con error (y no borra nada) si algo falla: así el aviso de «la copia no corrió» sirve.
set -euo pipefail

CONTENEDOR="${CONTENEDOR:-postgres-db}"
BASE="${BASE:?Falta decir la base: BASE=nombre ./copia_diaria.sh}"
ESQUEMA="${ESQUEMA-argentinos_del_sud}"
DESTINO="${DESTINO:-/root/backups/argdelsud/diarias}"
CLAVE_PUBLICA="${CLAVE_PUBLICA:-/root/backups/argdelsud/copias_publica.pem}"
DIAS="${DIAS:-30}"
REMOTO="${REMOTO:-}"
AVISO_URL="${AVISO_URL:-}"

[ -f "$CLAVE_PUBLICA" ] || { echo "No encuentro la clave pública en $CLAVE_PUBLICA" >&2; exit 1; }
mkdir -p "$DESTINO"
chmod 700 "$DESTINO" 2>/dev/null || true

nombre="club_$(date +%Y-%m-%d_%H%M)"
trabajo="$(mktemp -d)"
trap 'rm -rf "$trabajo"' EXIT

# 1. Volcado completo, en el formato propio de PostgreSQL (se restaura con pg_restore)
docker exec "$CONTENEDOR" pg_dump -U postgres -d "$BASE" ${ESQUEMA:+-n "$ESQUEMA"} -Fc --no-owner > "$trabajo/volcado.dump"
tamano=$(wc -c < "$trabajo/volcado.dump")
[ "$tamano" -gt 1000 ] || { echo "El volcado salió vacío ($tamano bytes): no se guarda" >&2; exit 1; }

# 2. Cifrado: una clave al azar para esta copia (AES-256), cerrada con la clave pública
openssl rand -hex 32 > "$trabajo/clave"
openssl enc -aes-256-cbc -pbkdf2 -salt -in "$trabajo/volcado.dump" -out "$trabajo/$nombre.dump.enc" -pass stdin < "$trabajo/clave"
openssl pkeyutl -encrypt -pubin -inkey "$CLAVE_PUBLICA" -pkeyopt rsa_padding_mode:oaep -in "$trabajo/clave" -out "$trabajo/$nombre.clave.enc"
(cd "$trabajo" && sha256sum "$nombre.dump.enc" "$nombre.clave.enc" > "$nombre.sha256")

mv "$trabajo/$nombre.dump.enc" "$trabajo/$nombre.clave.enc" "$trabajo/$nombre.sha256" "$DESTINO/"
chmod 600 "$DESTINO/$nombre".* 2>/dev/null || true

# 3. Las copias viejas se van (recién cuando la de hoy ya está guardada)
find "$DESTINO" -maxdepth 1 -name 'club_*' -type f -mtime "+$DIAS" -delete

# 4. Afuera del servidor, si hay destino
if [ -n "$REMOTO" ]; then
    rclone copy "$DESTINO" "$REMOTO" --include "club_*"
    rclone delete "$REMOTO" --min-age "${DIAS}d" --include "club_*"
fi

echo "$(date '+%Y-%m-%d %H:%M') copia $nombre: $tamano bytes · quedan $(find "$DESTINO" -maxdepth 1 -name 'club_*.dump.enc' | wc -l) copias${REMOTO:+ · subida a $REMOTO}"
[ -z "$AVISO_URL" ] || curl -fsS -m 20 "$AVISO_URL" > /dev/null || echo "No se pudo avisar a $AVISO_URL" >&2

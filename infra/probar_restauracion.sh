#!/usr/bin/env bash
# =====================================================
# probar_restauracion.sh — Prueba mensual: ¿la copia se puede abrir y restaurar?
# =====================================================
# Una copia que nunca se probó no es una copia. Este script toma una copia cifrada, la abre
# con la clave privada, la restaura en una base de prueba aparte y cuenta lo que trajo.
# No toca la base del club: trabaja sobre una base temporal que crea y da de baja al terminar.
#
# Se corre donde está la clave privada (la computadora del responsable), nunca en el servidor.
# Hace falta Docker con un PostgreSQL de la misma versión que el del servidor:
#   docker run -d --name restauracion -e POSTGRES_PASSWORD=prueba postgres:17-alpine
#
# Uso:
#   CLAVE_PRIVADA=copias_privada.pem ./probar_restauracion.sh carpeta/club_2026-12-07_0315
#   (el último argumento es el nombre de la copia, sin la terminación)
#
#   CONTENEDOR     contenedor de PostgreSQL donde se prueba      [restauracion]
#   ESQUEMA        esquema que tiene que venir en la copia       [argentinos_del_sud]
set -euo pipefail

copia="${1:?Falta la copia: ./probar_restauracion.sh carpeta/club_AAAA-MM-DD_HHMM}"
CLAVE_PRIVADA="${CLAVE_PRIVADA:?Falta la clave privada: CLAVE_PRIVADA=copias_privada.pem}"
CONTENEDOR="${CONTENEDOR:-restauracion}"
ESQUEMA="${ESQUEMA:-argentinos_del_sud}"
base_de_prueba="restauracion_$(date +%Y%m%d%H%M%S)"

trabajo="$(mktemp -d)"
terminar() {
    docker exec "$CONTENEDOR" psql -q -U postgres -c "DROP DATABASE IF EXISTS $base_de_prueba WITH (FORCE)" > /dev/null 2>&1 || true
    rm -rf "$trabajo"
}
trap terminar EXIT

# 1. La copia llegó entera
(cd "$(dirname "$copia")" && sha256sum -c "$(basename "$copia").sha256" > /dev/null) || { echo "La copia está dañada: no coincide con su suma de control" >&2; exit 1; }

# 2. Se abre con la clave privada
openssl pkeyutl -decrypt -inkey "$CLAVE_PRIVADA" -pkeyopt rsa_padding_mode:oaep -in "$copia.clave.enc" -out "$trabajo/clave"
openssl enc -d -aes-256-cbc -pbkdf2 -in "$copia.dump.enc" -out "$trabajo/volcado.dump" -pass stdin < "$trabajo/clave"

# 3. Se restaura en una base aparte
docker exec "$CONTENEDOR" psql -q -U postgres -c "CREATE DATABASE $base_de_prueba"
docker exec -i "$CONTENEDOR" pg_restore -U postgres -d "$base_de_prueba" --no-owner --no-privileges --exit-on-error < "$trabajo/volcado.dump"

# 4. Se cuenta lo que trajo
contar() { docker exec "$CONTENEDOR" psql -U postgres -d "$base_de_prueba" -At -c "SELECT count(*) FROM $ESQUEMA.$1"; }
tablas=$(docker exec "$CONTENEDOR" psql -U postgres -d "$base_de_prueba" -At -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = '$ESQUEMA'")
[ "$tablas" -gt 20 ] || { echo "La copia trajo solo $tablas tablas: algo anda mal" >&2; exit 1; }

echo "Restauración correcta de $(basename "$copia"): $tablas tablas"
for tabla in alumnos familias cuotas recibos movimientos usuarios audit_logs; do
    printf '  %-12s %s filas\n' "$tabla" "$(contar "$tabla")"
done
ultimo=$(docker exec "$CONTENEDOR" psql -U postgres -d "$base_de_prueba" -At -c "SELECT to_char(max(creado_at), 'YYYY-MM-DD HH24:MI') FROM $ESQUEMA.audit_logs")
echo "  último movimiento registrado en la auditoría: ${ultimo:-ninguno}"

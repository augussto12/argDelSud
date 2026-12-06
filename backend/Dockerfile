# ═══════════════════════════════════════════════
# Backend — Node.js + Prisma
# ═══════════════════════════════════════════════
# Node 24 es la versión con soporte de largo plazo (hasta abril de 2028). La 20 ya no recibe parches.
FROM node:24-alpine

WORKDIR /app

# Copiar package files e instalar deps
COPY package*.json ./
RUN npm ci

# Copiar prisma schema y generar client
COPY prisma ./prisma
RUN npx prisma generate

# Copiar código fuente y compilar TypeScript
COPY src ./src
COPY tsconfig.json ./
RUN npm run build

# El proceso no corre como root: si alguien lograra ejecutar código dentro del contenedor,
# no puede modificar la aplicación ni el sistema. No hace falta escribir en disco (el log va a la salida).
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "dist/index.js"]


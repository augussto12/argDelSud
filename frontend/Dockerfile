# ═══════════════════════════════════════════════
# Frontend — Vite build → Nginx serve
# ═══════════════════════════════════════════════

# --- Stage 1: Build ---
FROM node:24-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm install --legacy-peer-deps

COPY . .
RUN npx vite build

# --- Stage 2: Serve ---
FROM nginx:alpine

# Copiar build de Vite
COPY --from=build /app/dist /usr/share/nginx/html

# Config de Nginx para SPA (redirigir todo a index.html)
COPY nginx.conf /etc/nginx/conf.d/default.conf
# Cabeceras de seguridad: van en un archivo aparte porque hay que incluirlas en cada bloque
COPY nginx-seguridad.conf /etc/nginx/snippets/seguridad.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

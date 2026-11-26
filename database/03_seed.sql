-- =====================================================
-- 03_seed.sql — Datos iniciales obligatorios
-- =====================================================
-- Catálogos y usuario admin por defecto
-- Ejecutar en una base limpia después de 01_tables.sql

SET search_path TO argentinos_del_sud;

-- ─── Días de la semana ───────────────────────────────

INSERT INTO dias (nombre) VALUES
    ('Lunes'), ('Martes'), ('Miércoles'), ('Jueves'),
    ('Viernes'), ('Sábado'), ('Domingo')
ON CONFLICT (nombre) DO NOTHING;

-- ─── Roles del sistema ──────────────────────────────

INSERT INTO roles (nombre) VALUES
    ('superadmin'), ('admin'), ('profesor'), ('socio')
ON CONFLICT (nombre) DO NOTHING;

-- ─── Usuario admin por defecto ───────────────────────
-- Password: admin123 (hasheada con bcrypt, 12 rounds)
-- ⚠️ CAMBIAR EN PRODUCCIÓN

INSERT INTO usuarios (nombre, email, password, rol_id) VALUES
    ('Administrador', 'admin@argdelsud.com',
     '$2b$12$3R3xL2/htr9kPI3doovgwO/ilWVLsehZl.4jZJkQ0mhStJ./3W/Y.',
     (SELECT id FROM roles WHERE nombre = 'superadmin'))
ON CONFLICT (email) DO NOTHING;

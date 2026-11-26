-- =====================================================
-- 08_profesor_usuario.sql — El usuario con rol profesor ES el profesor
-- =====================================================
-- Un usuario con rol "profesor" tiene su ficha de profesor (la de la pantalla
-- Profesores, a la que se le asignan los talleres). Así, al entrar, ve SOLO sus
-- cursos y los alumnos inscriptos en ellos.
--
-- Nadie "vincula" nada a mano: al asignar el rol, el backend asocia la ficha que
-- tenga el mismo email o crea una nueva. Por eso el DNI de la ficha pasa a ser
-- opcional (se completa después desde Profesores).
--
-- ⚠️  Correr ANTES de deployar el backend nuevo: sin esta columna el backend
--     no arranca (lo avisa en el log y se detiene).
--
-- Es idempotente (se puede correr más de una vez) y no modifica datos existentes.

SET search_path TO argentinos_del_sud;

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS profesor_id INT REFERENCES profesores(id);

-- Una ficha de profesor corresponde, como mucho, a un usuario
CREATE UNIQUE INDEX IF NOT EXISTS usuarios_profesor_id_key ON usuarios (profesor_id);

-- La ficha creada a partir de un usuario todavía no tiene DNI
ALTER TABLE profesores ALTER COLUMN dni DROP NOT NULL;

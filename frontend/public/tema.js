// Aplica el tema guardado antes de pintar, para que no parpadee en blanco al recargar en modo oscuro.
// Va en un archivo aparte (y no escrito dentro de index.html) porque la política de seguridad del
// servidor solo deja ejecutar scripts servidos por el propio sitio.
try {
  var t = localStorage.getItem('theme');
  if (!t) t = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
} catch (e) {}

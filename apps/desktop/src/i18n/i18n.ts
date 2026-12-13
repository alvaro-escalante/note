/**
 * Menu bar, tray and dialog text in the system language: Spanish when the
 * first preferred system language is Spanish, otherwise English. main.ts sets
 * the language once the app is ready; English strings are the keys.
 */
const es: Record<string, string> = {
  'New note': 'Nueva nota',
  'New Note': 'Nueva nota',
  'Open {app}': 'Abrir {app}',
  'Sync status: {status}': 'Sincronización: {status}',
  'Signed out': 'Sesión cerrada',
  'Up to date': 'Al día',
  Syncing: 'Sincronizando',
  Offline: 'Sin conexión',
  'Sync error': 'Error de sincronización',
  'Sign in again': 'Vuelve a iniciar sesión',
  'About {app}': 'Acerca de {app}',
  'Settings…': 'Ajustes…',
  'What’s New…': 'Novedades…',
  'Import Markdown Notes…': 'Importar notas Markdown…',
  'Hide {app}': 'Ocultar {app}',
  'Hide Others': 'Ocultar otros',
  'Show All': 'Mostrar todo',
  'Quit {app}': 'Salir de {app}',
  File: 'Archivo',
  'Close Window': 'Cerrar ventana',
  Edit: 'Edición',
  Undo: 'Deshacer',
  Redo: 'Rehacer',
  Cut: 'Cortar',
  Copy: 'Copiar',
  Paste: 'Pegar',
  'Select All': 'Seleccionar todo',
  'Find Notes': 'Buscar notas',
  View: 'Ver',
  'Toggle Sidebar': 'Mostrar u ocultar barra lateral',
  'Toggle Note List': 'Mostrar u ocultar lista de notas',
  Reload: 'Recargar',
  'Toggle Full Screen': 'Pantalla completa',
  Window: 'Ventana',
  Help: 'Ayuda',
  'Check for Updates…': 'Buscar actualizaciones…',
  '{app} {version} is ready to install.':
    '{app} {version} está lista para instalar.',
  '{app} restarts to finish. Your notes and settings are kept.':
    '{app} se reinicia para terminar. Tus notas y ajustes se conservan.',
  'Install & Restart': 'Instalar y reiniciar',
  Later: 'Más tarde',
  'This build of {app} cannot update itself.':
    'Esta versión de {app} no puede actualizarse sola.',
  'You’re up to date.': 'Está al día.',
  '{app} {version} is the newest version.':
    '{app} {version} es la versión más reciente.',
  '{app} {version} is available.': '{app} {version} está disponible.',
  'It is downloading now. You can keep working.':
    'Se está descargando. Puedes seguir trabajando.',
  'Could not update {app}.': 'No se pudo actualizar {app}.',
  'Move {app} to the Applications folder to update it.':
    'Mueve {app} a la carpeta Aplicaciones para actualizarla.',
  'Install a newer {app} DMG over /Applications/{app}.app. Your local notes and settings are kept.':
    'Instala un DMG más reciente de {app} sobre /Applications/{app}.app. Tus notas locales y ajustes se conservan.',
  'Keep editing': 'Seguir editando',
  'Discard unsaved edits': 'Descartar ediciones sin guardar',
  'A note edit has not saved to this Mac yet.':
    'Una edición de nota aún no se ha guardado en este Mac.',
  'Could not open the link.': 'No se pudo abrir el enlace.',
  'Could not load {app}.': 'No se pudo cargar {app}.',
  'Could not start {app}. Check the desktop preferences and app files.':
    'No se pudo iniciar {app}. Revisa las preferencias y los archivos de la app.',
  'Sign out before changing the server URL.':
    'Cierra sesión antes de cambiar la URL del servidor.',
  'Invalid email or password.': 'Correo o contraseña incorrectos.',
  'Too many sign-in attempts. Try again in a minute.':
    'Demasiados intentos. Vuelve a intentarlo en un minuto.',
  'Could not reach the notes server. Check your connection and server URL.':
    'No se pudo conectar con el servidor de notas. Revisa la conexión y la URL del servidor.',
  'Enter a valid server URL.': 'Escribe una URL de servidor válida.',
  'Choose your notes server first.': 'Primero elige tu servidor de notas.',
};

let spanish = false;

export const setLanguage = (preferred: readonly string[]) => {
  spanish = !!preferred[0]?.toLowerCase().startsWith('es');
};

export const t = (text: string, values?: Record<string, string | number>) => {
  const out = (spanish && es[text]) || text;
  return values
    ? out.replace(/\{(\w+)\}/g, (match, name: string) =>
        name in values ? String(values[name]) : match,
      )
    : out;
};

# PhotoRecord

Aplicación React + TypeScript + Vite, organizada como los proyectos de WorkPanel. La interfaz se adapta a móvil, tablet y ordenador, con navegación lateral y álbumes en varias columnas en pantallas amplias. Permite guardar recuerdos por mes, personalizar álbumes y crear collages.

La interfaz utiliza una paleta clara con acentos violetas y tarjetas redondeadas. La imagen de cámara retro identifica la aplicación en la portada, la cabecera y el icono del navegador.

## Desarrollo

Requiere Node.js compatible con Vite (20.19 o posterior). Desde esta carpeta:

```powershell
npm.cmd install
npm.cmd run dev
```

Abre la dirección que muestra Vite. Para comprobar y compilar:

```powershell
npm.cmd test
npm.cmd run build
```

## Estructura

- `src/App.tsx`: pantalla principal y coordinación de los flujos.
- `src/App.css`: estilos adaptables, con clases específicas de PhotoRecord.
- `src/components/`: formularios, ventanas y representación de recuerdos.
- `src/data/domain.ts`: agrupación y ordenación de álbumes.
- `src/data/repository.ts`: contrato y almacenamiento local.
- `src/types.ts`: modelos de recuerdos, álbumes y collages.

## Datos e integración

La aplicación principal requiere iniciar sesión en Supabase y utiliza su base de datos y Storage para guardar recuerdos y fotos. Las fotos seleccionadas se comprimen en el navegador, normalmente como WebP. Las imágenes de ejemplo requieren conexión.

El componente `App` acepta un `PhotoRecordRepository` que gestiona los recuerdos, los textos y el borrado. También existe un repositorio local en `localStorage`, limitado al navegador o WebView y sin sincronización automática. Los datos locales anteriores no se importan automáticamente a Supabase.

### Recuerdos, collages y personalización

- Puedes editar los textos de bienvenida y cabecera, y personalizar el nombre, descripción, portada y aspecto de cada álbum. Los textos se comparten entre miembros y avisan si otra persona los ha cambiado antes de guardar.
- El detalle muestra las fotos completas sin recortarlas, también en formato 16:9.
- Al añadir una foto puedes indicar si está tomada con la cámara retro. La opción es una declaración manual y aparece en el detalle del recuerdo.
- Puedes descargar los collages como PNG desde el editor o desde el detalle. Los nuevos collages se guardan además como una imagen PNG independiente, por lo que sobreviven al borrado de las fotos originales.
- Antes de borrar fotos usadas por collages antiguos sin copia, la aplicación genera y guarda una imagen de cada collage afectado. Si falta una imagen, una URL ha caducado o un servidor externo no permite leerla por CORS, se muestra un error y no se borran los recuerdos.
- Eliminar un recuerdo requiere confirmación. Eliminar un álbum también elimina todos sus recuerdos, tras confirmar. La limpieza de archivos de Storage se realiza después del borrado; si falla, aparece un aviso para reintentar y la limpieza pendiente persiste.
- Las recompensas disponibles se pueden editar, activar, desactivar o eliminar. Las recompensas canjeadas conservan su historial.

Algunas operaciones requieren que las imágenes originales y sus permisos sigan disponibles; si la aplicación no puede confirmar una subida o un guardado, puede quedar un archivo temporal en Storage y avisa para revisar el estado antes de reintentar.

El formato y la clave de almacenamiento web de la versión Expo anterior se mantienen, pero `localStorage` pertenece a cada origen (protocolo, dominio y puerto). Si Vite se sirve desde otro origen, o al incluirlo en un WebView de WorkPanel, no verá automáticamente esos datos; hay que migrarlos explícitamente. Los datos nativos de Expo tampoco se migran de forma automática. El prototipo HTML utiliza otro formato y no se importa.

La aplicación todavía **no está integrada** en WorkPanel de escritorio ni en WorkPanel Android. Compartir los componentes con ambos requiere incorporarlos a sus compilaciones, importar sus estilos y conectar un repositorio apropiado para cada plataforma. Las rutas de almacenamiento y el origen del WebView deben decidirse antes de migrar datos; una integración no comparte por sí sola el almacenamiento entre aplicaciones.

## Supabase (login + base de datos)

Para añadir una cuenta a una instalación ya configurada, sigue la [guía para añadir usuarios](./supabase/README-usuarios.md).

Antes de actualizar una instalación existente, haz una copia de seguridad de la base de datos y de los archivos de Storage. Ejecuta cada archivo completo por separado en **Supabase > SQL Editor**, comprueba que termine sin errores y detente si alguno falla:

1. Solo en un proyecto nuevo, ejecuta [supabase/schema.sql](./supabase/schema.sql). En Supabase > Authentication > Providers > Email desactiva el registro libre; crea los usuarios permitidos en Authentication > Users y añádelos a `members` con el ejemplo al final de ese archivo.
2. Tanto en instalaciones nuevas como existentes, ejecuta, en este orden:
   1. [supabase/migracion-puntos.sql](./supabase/migracion-puntos.sql)
   2. [supabase/migracion-recompensas.sql](./supabase/migracion-recompensas.sql)
   3. [supabase/migracion-textos.sql](./supabase/migracion-textos.sql)
   4. [supabase/migracion-borrado.sql](./supabase/migracion-borrado.sql)
   5. [supabase/migracion-fotos-retro.sql](./supabase/migracion-fotos-retro.sql)
3. Solo después, despliega o ejecuta la nueva versión. La migración de puntos desactiva la antigua función de suma manual y la de borrado exige copias para collages nuevos: durante la actualización, versiones antiguas de la app pueden dejar de funcionar correctamente. No uses simultáneamente versiones anteriores.
4. Copia `.env.example` a `.env` y rellena `suprl` con la URL del proyecto y `sup` con la clave `anon` (Project Settings > API). Nunca pongas la contraseña de la base de datos ni la `service_role` en el frontend.

Las migraciones se pueden repetir sin volver a puntuar los recuerdos existentes. La migración de borrado actualiza el bucket privado `photos` para admitir WebP, JPEG y PNG de hasta 8 MiB; las fotos normales se comprimen hasta 1000 px. La migración de puntos habilita Realtime para el saldo si existe la publicación `supabase_realtime`.

El indicador de puntos abre el historial y una guía: guardar un recuerdo suma 10 puntos; si se marca como foto de cámara retro, suma 10 puntos extra (20 en total). Guardar un collage de 2 a 4 fotos suma 15 (sin sumar también los del recuerdo ni el extra retro) y completar un plan canjeado suma 20. Ambos usuarios contribuyen al mismo saldo; los canjes descuentan su coste. Los puntos por recuerdos y collages se registran en la misma transacción de su creación. La migración retro no modifica ni puntúa recuerdos anteriores.

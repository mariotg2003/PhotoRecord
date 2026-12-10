# Añadir un usuario a PhotoRecord

Esta guía es para una instalación de PhotoRecord que ya funciona con Supabase. Necesitas acceso de administración al proyecto de Supabase que utiliza la aplicación.

> **Importante:** todos los miembros acceden al mismo espacio compartido: fotos, recuerdos, álbumes, textos, puntos y recompensas. También pueden modificar o borrar contenido. No se crea una colección privada para cada usuario.

## 1. Crear la cuenta

1. Entra en el [panel de Supabase](https://supabase.com/dashboard) y abre el proyecto de PhotoRecord.
2. Ve a **Authentication > Users** y selecciona **Add user > Create new user**.
3. Introduce el correo y una contraseña segura. Confirma el correo en el panel si aparece la opción **Auto Confirm User**, o sigue el proceso de confirmación configurado en tu proyecto.
4. Crea la cuenta y copia su **User UID** de la lista de usuarios. Si la cuenta ya existía, utiliza su UID en lugar de crearla otra vez.

PhotoRecord inicia sesión con correo y contraseña; no tiene una pantalla para establecer o recuperar contraseñas desde una invitación. Comparte las credenciales por un canal seguro y nunca guardes contraseñas ni claves privadas en el repositorio. Mantén desactivado el registro libre, pero no desactives el proveedor de correo.

## 2. Autorizar la cuenta

Crear la cuenta no basta: también hay que añadirla a la tabla `members`.

1. En el mismo proyecto, abre **SQL Editor > New query**.
2. Sustituye `UID_DEL_USUARIO` por el UID copiado, conservando las comillas:

```sql
insert into public.members (user_id)
values ('UID_DEL_USUARIO'::uuid)
on conflict (user_id) do nothing
returning user_id;
```

3. Ejecuta la consulta con **Run**. Si devuelve el UID, la autorización se ha añadido. Si no devuelve filas, comprueba si el usuario ya estaba autorizado:

```sql
select user_id, display_name
from public.members
where user_id = 'UID_DEL_USUARIO'::uuid;
```

Sustituye de nuevo el UID antes de ejecutar la comprobación. Si la consulta no devuelve ninguna fila, revisa el UID y el proyecto seleccionado; si aparece un error, no continúes hasta resolverlo.

## 3. Comprobar el acceso

Abre PhotoRecord e inicia sesión con el correo y la contraseña de la nueva cuenta. Comprueba que se cargan los álbumes, las fotos y el saldo compartido.

Si no puede entrar, verifica el correo, la contraseña y que la cuenta esté confirmada en **Authentication > Users**. Si entra pero no puede acceder a los datos, verifica que su UID esté en `public.members` y que la aplicación esté conectada al mismo proyecto de Supabase.

Para más información sobre la configuración inicial y las migraciones, consulta el [README principal](../README.md#supabase-login--base-de-datos).

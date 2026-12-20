# Novedades

<!--
Spanish release notes, shown instead of releases.md when the app is in
Spanish. Same layout and versions as releases.md: write this release's
notes under "## Next" in both files. The release script stamps both. A
release missing here shows its English notes.
-->

## Next

## Note 2.4.0 · 2026-12-20

Todas las listas, estados vacíos más amables, notas con más aire y atajo para la regla

- Todas las listas, en la barra lateral bajo Todas las notas, muestra las listas de todas las carpetas.
- Más aire en las notas: más espacio entre párrafos, elementos de lista y títulos.
- Las citas son un panel con una barra del color de acento de tus notas.
- Añade una regla (línea divisoria) con Cmd+R en la app de Mac, u Option+Cmd+R en la web.
- La fila de un título pliega su sección con doble clic; un solo clic solo coloca el cursor, y el chevrón sigue plegando con un clic.
- Las notas, listas y Eliminadas recientemente vacías muestran un mensaje más amable, con un botón para empezar.
- Ajustes en la app de Mac: Actualizaciones ahora está justo debajo de Novedades.
- Cmd+R ya no recarga la app de Mac.

## Note 2.3.0 · 2026-12-20

Más formas de trabajar con notas bloqueadas, imágenes y la barra de herramientas

- Al desbloquear una nota bloqueada se abren todas, hasta que abras una nota que no esté bloqueada
- En escritorio y web el menú de tres puntos pasa junto a Atrás y Adelante, y Adjuntos ocupa su lugar
- El cursor ya no puede quedar después del chevrón de un título
- Al restaurar una nota de Eliminadas recientemente se abre en su carpeta
- Cmd/Ctrl+L bloquea la nota abierta, y la barra tiene un candado junto a Copiar y una papelera junto al lápiz
- Nuevo formato Elemento copiable: selecciona texto y se convierte en un chip con estilo de código y botón de copiar
- El botón de lista de tareas se expande al pasar el ratón con viñetas, números, guiones y tabla, y recuerda tu última elección
- Cmd+C sobre una imagen seleccionada la copia; arrastrar una imagen a otra nota la copia allí y la abre; las imágenes soltadas van al final de la nota
- Elemento copiable también está en el menú contextual, y las líneas de Título pliegan su texto como los encabezados

## Note 2.2.0 · 2026-12-18

Las notas nuevas empiezan con la etiqueta en la que estás, y elegir servidor se ve mejor

- Una nota creada mientras ves una etiqueta ahora empieza con esa etiqueta
- Te quedas en la vista de la etiqueta en vez de saltar a Todas las notas
- El servidor en la pantalla de inicio de sesión es ahora una pequeña píldora con un botón Cambiar
- Al editarlo hay un campo propio con los botones Cancelar y Guardar lado a lado

## Note 2.1.0 · 2026-12-17

Los bloques de código entienden MDX y colorean los valores según su tipo

- Los bloques de código ahora admiten MDX, y reconocen MDX y Markdown por sí solos.
- La cabecera (front matter) y el código delimitado dentro de Markdown se colorean.
- En YAML, las cadenas, los números y los booleanos tienen cada uno su color.

## Note 2.0.2 · 2026-12-15

Listas y etiquetas mejores, y píldoras en las que puedes hacer clic

- Haz clic en la píldora de carpeta o etiqueta de una nota para ir a esa carpeta o etiqueta.
- Eliminar una etiqueta ahora pregunta en el centro de la ventana, con un botón Eliminar rojo, y avisa de que no se eliminará ninguna nota.
- Añadir etiqueta pone el cursor en su campo, e Intro crea la etiqueta o añade la que tenga ese nombre. Las etiquetas de una nota usan todo el ancho del menú.
- En una lista, + añade un elemento aunque estés escribiendo uno.
- Retroceso en un elemento vacío de una lista lo elimina y lleva el cursor al final del de arriba.
- Los elementos completados muestran arriba el último que marcaste.

## Note 2.0.1 · 2026-12-14

Arreglos en los títulos plegados, las sugerencias de ortografía, Atrás y Adelante, y las imágenes

- Intro al final de un título plegado vuelve a empezar una línea nueva después de su sección oculta, aunque la nota haya cambiado en otro dispositivo. Antes podía partir una línea dentro de la sección.
- Las sugerencias de ortografía muestran primero el idioma de la nota con más acierto: ahora los diccionarios dicen en qué idioma están la mayoría de sus palabras, así que una nota en inglés lista primero las sugerencias en inglés aunque no tenga palabras comunes como «the».
- Atrás y Adelante se saltan la nota que se abre sola al elegir una carpeta. Ve de la nota A a una carpeta, haz clic en la nota C y Atrás vuelve a A. Un clic en esa primera nota cuenta como visita.
- Una imagen muestra un borde de color de acento mientras apuntas a su tirador de tamaño y mientras lo arrastras, para ver qué estás redimensionando.
- Al hacer clic en una imagen para verla en grande, su nombre aparece debajo, a la izquierda, en letra blanca pequeña.

## Note 2.0.0 · 2026-12-14

Tema claro, azul por defecto, una nueva ventana de actualización en el Mac y borrados más rápidos

- Ajustes > Apariencia: elige Claro, Oscuro o Sistema (sigue a tu Mac o tu móvil). Es Sistema salvo que lo cambies, y la elección llega a todos tus dispositivos. En el tema claro el cursor de texto es oscuro como el texto.
- Una sección o carpeta vacía se elimina al momento, sin preguntar.
- El azul es el nuevo color de acento por defecto. Si elegiste otro color, se mantiene. Para volver al dorado, elige la muestra dorada en Ajustes > Color de acento.
- Las actualizaciones en el Mac se abren en una ventana nueva con las novedades, una barra de progreso mientras se descarga y Instalar y reiniciar.
- Ajustes > Actualizaciones: elige Preguntarme antes (un aviso te dice que hay una versión nueva) o Instalar actualizaciones automáticamente (se descarga en segundo plano y se instala al salir de Note).

## Note 1.9.4 · 2026-12-13

Elige tu servidor en Android

- La pantalla de inicio de sesión de Android muestra qué servidor usa la app, con Cambiar… para apuntarla a otro, como en la app de Mac.
- Una instalación nueva ya no empieza con un servidor fijo: la pantalla de inicio de sesión pregunta qué servidor usar.
- La app de Mac se actualiza sola: busca una versión nueva cada hora y muestra Instalar y reiniciar cuando está lista. Note > Buscar actualizaciones… y Ajustes > Acerca de lo comprueban al momento.
- La app de Mac ya no pide la contraseña del Mac después de actualizar. Guarda tu sesión en su propia carpeta en lugar del Llavero. Tras esta actualización, inicia sesión una vez más.
- En el diálogo de eliminar, Eliminar ahora pasa a ser un botón negro, como Cancelar y Eliminar.
- Al eliminar una sección o carpeta se abre el mismo diálogo que al eliminar una nota. Conservar carpetas (o Conservar notas) elimina solo la sección o carpeta, como antes. Eliminar las notas (o Eliminar todas las notas) elimina también sus carpetas, y sus notas pasan a Eliminadas recientemente, desde donde puedes recuperarlas.

## Note 1.9.3 · 2026-12-12

Carpetas más ordenadas y una cabecera que se queda en su sitio

- Al elegir una carpeta mientras se ven las Listas, se vuelve a Notas. En el ordenador se abre su primera nota; en el móvil te quedas en las notas de la carpeta.
- El nombre de la carpeta y el selector Notas | Listas se quedan arriba en la columna de notas al desplazarte. En el móvil la búsqueda se desliza por debajo.
- En el móvil, el menú ... tiene Eliminar mientras hay una nota abierta. Pregunta antes y luego te lleva de vuelta a las notas.
- Hacer clic en el nombre de una sección de la barra lateral abre o cierra sus carpetas en vez de mostrar sus notas.
- El resaltado de la carpeta seleccionada llega ahora a ambos bordes de la barra lateral, con un color más claro.
- Cambiar de una nota a otra es más rápido.
- El botón de cerrar de la ventana de Novedades funciona dondequiera que hagas clic.
- La flecha que pliega la sección de un encabezado es un poco más grande.
- Las imágenes ya no muestran un botón de mover: arrastra la propia imagen para moverla.

## Note 1.9.1 · 2026-12-10

Volver atrás más fácil, y mejores vistas previas en el móvil

- Atrás y Adelante ahora también vuelven a las listas, y dejan la columna de notas como estaba: la misma carpeta, Notas o Listas, con el elemento seleccionado.
- Toca otra vez el icono de Adjuntos para cerrarlos y volver a donde estabas.
- Las sugerencias de ortografía muestran primero el idioma principal de la nota.
- En el móvil, un botón Deshacer aparece junto al menú ... mientras editas una nota.
- En el móvil, tocar la vista previa de una imagen ya no la cierra. Pellizca para ampliar, arrastra para moverte, toca dos veces para acercar o alejar, y toca fuera de la imagen para cerrar.
- En Adjuntos, toca la miniatura de una imagen para verla a tamaño completo ahí mismo.
- Solo -> se convierte en flecha; --> se queda como lo escribiste.
- Haz clic o toca en cualquier parte de la fila de un encabezado, fuera del texto, para plegar o desplegar su sección.
- En una tabla, Retroceso en una fila vacía elimina la fila.

## Note 1.9.0 · 2026-12-10

Mejores imágenes y tablas, y un texto a la medida de tu pantalla

- El tamaño del texto ahora escala toda la app en el ordenador, de 14 a 17 px. Cada pantalla recuerda su propio tamaño.
- El texto se ve más nítido en pantallas 1080p, y los títulos de la lista son un poco más pequeños en ellas.
- Haz clic en una imagen para verla a tamaño completo. Arrástrala para moverla a cualquier parte de la nota.
- Las imágenes se muestran a su tamaño, como mucho la mitad de alto de la ventana y la mitad de ancho de la nota.
- Haz clic debajo de una imagen, o debajo de la última línea, para empezar a escribir ahí.
- Las flechas Atrás y Adelante (Cmd+[ y Cmd+]) vuelven a las notas que tenías abiertas.
- Escribir -> crea una flecha ➔.
- Elige el tamaño de una tabla nueva en una cuadrícula desde Aa > Tabla.
- Haz clic derecho en una tabla para añadir o quitar filas y columnas, o ajustar las columnas al contenido.
- Arrastra el borde de una columna para cambiar su ancho.
- En una tabla, Cmd+Intro añade una fila debajo y Opción+Intro una columna a la derecha.
- Las tablas tienen esquinas redondeadas como los bloques de código, con líneas de columna en los encabezados.
- Las flechas del teclado ahora entran y salen de los bloques de código.
- Borrar debajo de un bloque de código ya no mete la línea siguiente en el código.

## Note 1.8.4 · 2026-12-08

Bloques de código y tablas más ordenados

- Los bloques de código tienen un botón Eliminar junto a Copiar, y un borde inferior más firme.
- Al salir del modo foco vuelven los paneles que tenías abiertos.
- Los encabezados de tabla se alinean a la izquierda, como el resto de la tabla.

## Note 1.8.3 · 2026-12-08

Títulos de nota más suaves

- Los títulos de las notas en la lista son más ligeros y descansan la vista.
- Con Anthropic Sans, el texto de las notas se ve como en la app de chat de Claude.
- Ajustes tiene una opción de Tamaño del texto para las notas: 15, 16 o 17 px.
- Borrar al principio de un bloque de código selecciona su código, para que puedas eliminarlo

## Note 1.8.2 · 2026-12-08

Pon tus notas y listas en tu propio orden

- Arrastra una nota o lista para ponerla donde quieras. En el móvil, mantenla pulsada y arrastra
- Editar una nota, o crear una nueva, la pone arriba
- Las notas y listas fijadas siguen en su propia sección y se pueden reordenar ahí

## Note 1.8.0 · 2026-12-07

Carpetas más ordenadas, Encabezados pequeños y bloques de código más listos

- Una ventana de "Novedades" muestra lo que cambió tras cada actualización. Ajustes > Novedades la vuelve a abrir
- Las carpetas muestran su portada a la izquierda del nombre, con Nueva nota a la derecha de la cabecera
- Un botón de Adjuntos en la barra superior; abrir una nota desde ahí la muestra en su carpeta
- Encabezado pequeño en el menú Aa, con Cmd+4 en la app de Mac. El menú Aa ahora muestra sus atajos
- Los bloques de código adivinan su lenguaje al pegar o escribir; elegir Texto sin formato lo deja sin formato
- El código copiado de un bloque de código se pega como bloque de código
- El botón de bloque de código convierte en código solo la línea actual
- Barras de desplazamiento finas que solo se ven al desplazarte
- Un diálogo de eliminar más grande, con Eliminar ahora para notas y listas
- Las secciones contraídas no ocupan nada de espacio

## Note 1.7.6 · 2026-12-07

Los encabezados contraídos se quedan contraídos

- Los encabezados contraídos se recuerdan en cada nota
- Borrar nunca alcanza una sección contraída
- La app de Mac mantiene las barras de desplazamiento nativas, sin hueco junto a la lista de notas
- Dos encabezados seguidos ya no quedan demasiado separados

## Note 1.7.5 · 2026-12-07

Nuevos iconos de candado, chincheta y Solo lectura

- Iconos sólidos de candado, chincheta y lápiz de Solo lectura
- El candado de una nota bloqueada en la lista se abre mientras se ve su texto
- La barra de herramientas muestra un candado abierto para volver a bloquear la nota
- Las pantallas del móvil solo se deslizan hacia los lados

## Note 1.7.4 · 2026-12-07

Importar desde Apple Notas, y listas más ordenadas

- Importa exportaciones Markdown de Apple Notas desde Ajustes
- Las etiquetas se pueden eliminar desde la barra lateral
- Una nota o lista nueva que dejas vacía se elimina al salir de ella
- Cambiar a Listas abre la lista más reciente, o una nueva
- Los interruptores del menú de nota se quedan abiertos y muestran su estado
- Las pantallas del móvil entran desde la derecha y vuelven desde la izquierda
- Copiar código funciona en la app de escritorio

## Note 1.7.3 · 2026-12-07

Arreglo de Copiar nota

- Copiar nota funciona en la app de escritorio y en Android

# VECY Bienes Raíces · Informe para revisión en Antigravity

**Estado de la entrega.** Cambios locales en `codex/jania-cierre-lanzamiento`, sobre `3394ebf7` («Aclara las reacciones y la participación en el Grupo 1»). El árbol de trabajo incluye modificaciones de varias sesiones y archivos nuevos. Para revisar esta entrega hacen falta `git diff`, `git status --short` y los archivos nuevos que figuran allí. El envío a GitHub, la aplicación de la migración en el VPS, la reclasificación de fichas históricas y la verificación de avisos reales siguen pendientes. [Bitácora maestra](HISTORIAL_CONVERSACIONES_MAESTRO.md)

**Objetivo.** Que un agente pueda publicar una oferta o una demanda y que VECY pueda mostrar qué recibió JanIA, qué datos conservó, por qué el motor propuso un cruce y si el aviso salió por el canal previsto. Para el piloto, el público principal son los agentes del Grupo 1. La entrada web para propietarios, compradores y arrendatarios directos queda para una etapa posterior.

**Dictamen.** La base está lista para revisión técnica. Antes de habilitar el piloto conviene corregir cuatro casos reproducidos con parqueaderos, revisar el contenido de las alertas públicas y probar el recorrido completo con fichas reales autorizadas. Las pruebas locales acreditan comportamientos específicos. La tasa de captura, la precisión comercial y la conversión a pago requieren medición con agentes.

## 1. Cambios hechos

### Captación, extracción y registro

| Cambio | Comportamiento en la rama local |
| --- | --- |
| Texto, enlace, imagen y PDF | La ingesta de WhatsApp conserva el mensaje, el texto legible recuperado de un enlace y las transcripciones que obtuvo de flyers y PDF inmobiliarios. Los enlaces ilegibles pueden pedir al usuario que pegue la descripción en privado. El procesamiento de adjuntos depende de que se puedan recuperar y leer. |
| Magnitudes y condiciones comerciales | Se corrige la administración escrita como `$512.000` o `512 mil`, se separa el área construida del terreno cuando el anuncio lo distingue y se limita la lectura de «independiente» al contexto del garaje. Se evita tomar teléfonos por precios, convertir ingresos anunciados en canon o asumir permuta cuando el aviso la excluye. |
| Vivienda y parqueaderos | Se toma el estrato publicado cuando está disponible y se conserva el medio baño aparte del total informado. Un cupo comunal o sujeto a sorteo queda sin asignación garantizada. La ficha puede conservar la descripción de ese régimen. |
| Aclaraciones | Los borradores reutilizan datos ya leídos y permiten preguntar de a uno. El metraje declarado flexible se conserva. Se puede pedir confirmación al usuario en DM, chat web y cuando solicita orientación en el Grupo 1. El sistema distingue el acuse de una ficha guardada. |
| Bandeja JanIA | El trabajo relacionado que ya está en la rama usa los metadatos del mensaje para indicar formato, estado de procesamiento y fichas relacionadas. Distingue la revisión del mensaje, el guardado, el cruce y el despacho del aviso. |

[Ingesta](../../server/_core/jania/handlers/propertiesHandler.ts) · [Parser inmobiliario](../../server/_core/jania/parsers.ts) · [Reglas compartidas](../../shared/colombianRealEstateParser.ts) · [Importador web](../../server/_core/urlImportService.ts) · [Aclaraciones](../../server/_core/jania/listingClarification.ts) · [Progreso en la Bandeja](../../server/_core/whatsappInboxService.ts)

### Motor y Mesa de Coincidencias

- **Arquitectura.** «Motor de coincidencias con IA» describe el conjunto. JanIA aplica IA y reglas de extracción para interpretar el anuncio. El servidor compara los registros mediante reglas y algoritmos en TypeScript. Los descartes comerciales se guardan como retroalimentación. El rechazo de un par sirve para evitar que reaparezca. La modificación automática de ponderaciones y el entrenamiento estadístico continuo quedan fuera de esta entrega.
- **Un porcentaje oficial.** La Mesa usa `matchScore` del servidor para mostrar y filtrar los cruces. Antes, en una reproducción ficticia, la Mesa calculó 96,2 % para un par que el servidor puntuó con 90 %. La tabla conserva lógica local para las filas y su vista previa de edición. Queda por reconciliar esa lógica con el detalle del servidor para que cada fila represente exactamente la misma decisión.
- **Evidencia y campos opcionales.** El contacto se rotula como informativo. La tabla distingue «Sin exigencia» de «Por confirmar». El motor diferencia el total de baños de un baño privado por habitación, y «moderno» de «para estrenar». Se excluye del denominador el metraje declarado flexible. Algunas evaluaciones adjuntan `reviewQuestion` con la pregunta y el lado que puede responderla.
- **Alcance del 85 % al 100 %.** El guardado automático conserva el umbral de 85 %. El porcentaje combina filtros y completitud según el tipo de inmueble. El 100 % indica el resultado de esas reglas con los datos disponibles. Como el flujo de cruces guarda los pares elegibles, los pares bloqueados no cuentan hoy con una cola propia donde el equipo pueda ver y resolver sus preguntas.

[Motor TypeScript](../../server/_core/matching.ts) · [Mesa de Coincidencias](../../client/src/components/admin/AdminMatches.tsx) · [Regresión de pruebas de evidencia](../../server/__tests__/listingEvidenceAndMatch.test.ts)

### Clasificación de garajes y estacionamientos

| Caso | Representación | Tienda y cotejo |
| --- | --- | --- |
| Garaje incluido en un inmueble | Cantidad, régimen y características de la ficha principal | Un apartamento con dos garajes sigue siendo apartamento. Se compara como requisito de ese apartamento. |
| Cupo independiente | Tipo `parking` en ofertas y demandas | **Lotes / Terrenos → Garajes y cupos individuales**. Tiene ficha propia y se cruza con ese tipo. |
| Parqueadero comercial | Tipo `commercial_parking` en ofertas y demandas | **Lotes / Terrenos → Parqueaderos comerciales**. En el motor usa reglas generales comerciales y un filtro de tipología. Cuando la demanda especifica qué quiere adquirir, el código comprueba si la oferta indica solo predio, solo operación o ambos. |
| Lote por adecuar | Tipo `land` cuando el anuncio pide un terreno para adecuarlo | Permanece en Lotes y terrenos. La destinación futura se conserva como contexto de la ficha. |

El filtro padre reúne los tres tipos de ficha. Cada subfiltro devuelve únicamente el suyo. Los formularios, la ficha pública, los lectores de texto y enlace y las instrucciones de visión reconocen las opciones. Los dos tipos nuevos se agregan al enum PostgreSQL compartido por ofertas y demandas. La migración es aditiva y se puede repetir. El clasificador y el cotejo de alcance dependen hoy del texto y de patrones explícitos. La guía de JanIA ya pide distinguir **predio, negocio o ambos**, capacidad por tipo de vehículo, acceso, ingresos, gastos y evidencia de la operación. La representación como campos estructurados y verificables es un siguiente paso.

[Catálogo compartido](../../shared/colombiaCatalog.ts) · [Filtro de tiendas](../../client/src/components/LandCatalogFilter.tsx) · [Formularios](../../client/src/components/publish/UnifiedPublishModal.tsx) · [Fichas](../../shared/propertyFichaTemplates.ts) · [Migración](../../drizzle/0020_parking_property_type.sql) · [Instrucciones de JanIA](../../server/_core/prompts/base.md)

### Participación y avisos

- **Grupo 1.** El recorrido previsto considera cruces entre dos fichas del mismo grupo y cruces de Grupo 1 con registros externos en ambos sentidos. Si hay un miembro elegible, el aviso se dirige a él en Grupo 1. La Mesa conserva los detalles para administración. El mensaje debe proteger al publicador externo y a la contraparte.
- **Grupos externos.** La regla vigente en la rama es captación silenciosa. Los grupos oficiales 2 y 3 remiten las consultas de registro al Grupo 1 o al canal privado. La reacción, el guardado, la detección de un MATCH y el despacho son señales distintas.
- **Chat privado y web.** El trabajo relacionado en la rama incorpora códigos en el canal donde el usuario registró su ficha y seguimiento de coincidencias vigentes para el titular. En WhatsApp y web se conserva la referencia de lo despachado. El despacho registrado acredita la respuesta del emisor. Para afirmar entrega o lectura se requiere evidencia del canal.

[Flujo WhatsApp](../../server/_core/whatsapp-match.ts) · [Avisos del Grupo 1](../../server/_core/jania/group1CommunityService.ts) · [Seguimiento privado](../../server/_core/jania/privateMatchFollowup.ts) · [Pruebas de seguimiento](../../server/__tests__/privateMatchFollowup.test.ts)

### Primer uso y propuesta comercial

En Planes se agregó **Revisar mi ficha**, que abre el chat web, y un ejemplo verificable de arriendo. Si el máximo es $4.200.000 con administración, $3.800.000 de canon más $450.000 de administración exceden el tope en $50.000. El piloto puede usar el plan Gratis durante una ventana de evaluación de 15 días. El plan Gratis, la vigencia de las fichas en tienda y una prueba de un plan de pago son tres conceptos comerciales distintos. La entrega agrega el punto de entrada y el ejemplo. Los derechos de suscripción, el cobro y una prueba de pago permanecen sujetos a su configuración y validación comercial.

[Planes](../../client/src/pages/Planes.tsx) · [Vigencia del catálogo](../../server/_core/publicVisibilityPolicy.ts) · [Facturación](../../server/routers/billing.ts)

## 2. Evidencia de verificación

| Comprobación | Evidencia | Límite |
| --- | --- | --- |
| Ficha de Wasi en Rosales | La repetición recuperó apartamento, $1.800 millones, 186 m², dos garajes y estrato 6. El importador web devolvió piso 2. | Se usaron datos descargados previamente. Año de construcción, área privada y distribución de garajes requieren evidencia adicional. La repetición local no prueba guardado o vigencia en producción. |
| Cinco flyers ya autorizados | Bodega en Bogotá, canon de $4 millones. Casa de El Luján, $1.030 millones y 400 m² construidos. Madrid, venta con precio por confirmar y exclusión de permuta. Tocancipá, cupo comunal sin asignación garantizada. Pasadena, consultorio con canon y área pendientes. | La última repetición usó las respuestas de visión ya obtenidas. El tipo de permiso, medidas opcionales y demás afirmaciones requieren su soporte. |
| Mesa y Planes | Chromium a 390 y 1440 px con API simulada. El panel mostró el porcentaje oficial de la ficha ficticia y el cotejo expandido. El botón de Planes llevó al chat web. | Prueba local del navegador. |
| Ofertas y Demandas | Chromium a 390 y 1440 px comprobó los filtros independientes de cupo y parqueadero comercial y las consultas correspondientes. | API simulada. |
| Migración | En PostgreSQL temporal se aplicó dos veces `0020_parking_property_type.sql`. Las dos categorías se insertaron y filtraron junto a lotes existentes en tablas de prueba. | Base temporal con esquema reducido. Queda validar la migración sobre copia del esquema productivo y el recorrido completo de publicación y edición. |
| Pruebas automatizadas | TypeScript, compilación Vite y compilación esbuild aprobaron para la entrega de parqueaderos. Pasaron 66 pruebas dirigidas en 6 archivos. Para este informe se repitió la suite general sobre el árbol actualizado. Pasaron 1.200 pruebas en 68 archivos y quedaron tres omitidas por sus dependencias. | Las cifras corresponden a las suites de código. La cobertura comercial y de producción requiere el piloto. |

[Pruebas de parqueaderos](../../server/__tests__/parkingCatalog.test.ts) · [Pruebas de extracción y cotejo](../../server/__tests__/listingEvidenceAndMatch.test.ts) · [Historial de auditorías](HISTORIAL_CONVERSACIONES_MAESTRO.md)

## 3. Hallazgos que Antigravity debería reproducir

Estos ejemplos son ficticios y se ejecutaron contra el lector y el motor locales al elaborar el informe. Cada reproducción identifica una decisión que se puede corregir y retestar sin duplicar la ruta de ingesta.

| Prioridad | Entrada probada y resultado actual | Resultado propuesto |
| --- | --- | --- |
| P0 | «Arriendo un garaje en Cedritos, Bogotá. Canon $250.000 mensuales». Reconoce `parking` y arriendo. El canon queda vacío. | Guardar $250.000 como canon. Probar cifra completa, «250 mil», canon con administración y valor que corresponda solo a administración. |
| P0 | «Vendo parqueadero para 30 tractocamiones en Bogotá, con acceso independiente». El lector devuelve `parking`. | Reconocer `commercial_parking` cuando el anuncio describe una instalación o capacidad para muchos vehículos. El anuncio de un solo cupo para tractocamión debe seguir siendo individual. |
| P0 | «En arriendo: parqueadero cubierto en Cedritos, Bogotá». El lector devuelve `apartment`. | Reconocer los encabezados habituales y conservar el tipo de inmueble original cuando la palabra aparezca solo como amenidad o referencia del entorno. |
| P0 | «Ofrezco parqueadero comercial. Sólo el predio». El tipo es correcto. El alcance queda vacío por la forma escrita con tilde. | Normalizar variantes ortográficas y pedir alcance solo si la evidencia sigue incompleta. Probar «se vende con la operación», «vendo los derechos del negocio» y cláusulas que excluyan el terreno. |
| Decisión de negocio | Con las mismas condiciones y tope de $45 millones, un cupo de $42 millones obtiene 100 %. Al bajar la oferta a $40 millones el motor devuelve 0 % por quedar debajo de su piso del 90 %. | Confirmar con Eduardo cuándo el presupuesto es un máximo y cuándo existe un rango o segmento pedido. Probar por separado los dos casos y la vigencia de los cruces existentes antes de modificar una regla compartida. |
| P0 · Privacidad | La inspección del constructor de alertas del Grupo 1 muestra que algunos mensajes incluyen código, porcentaje redondeado, título, zona y precio. | Unificar la plantilla pública con la política acordada. Mostrar al destinatario su referencia y los códigos `#M…`. Verificar con emisores simulados los tres sentidos de cruce y comprobar que el grupo de origen y los datos de la contraparte quedan protegidos. |
| P1 · Mesa | `reviewQuestion` puede acompañar un resultado bloqueado, pero el flujo automático guarda el MATCH desde 85 %. Las filas de la tabla todavía se derivan en el navegador. | Conservar la pregunta en una revisión alcanzable desde la Bandeja o la Mesa, sin emitir un código elegible. Usar la misma evidencia del servidor para las filas, las razones y el porcentaje. |

[Detector y alcance comercial](../../shared/colombiaCatalog.ts) · [Extracción monetaria](../../server/_core/jania/parsers.ts) · [Reglas y persistencia del cruce](../../server/_core/matching.ts) · [Plantillas del Grupo 1](../../server/_core/jania/group1CommunityService.ts)

## 4. Orden de trabajo propuesto para el piloto

1. **Corregir los falsos positivos y los datos críticos.** Resolver los casos P0 con el parser y las rutas existentes. Verificar canon y precio, administración, cantidad y modalidad de cupos. Añadir casos de atención en privado y conservar silenciosos los grupos externos. Acordar el comportamiento del piso de precio antes de cambiarlo.
2. **Guardar la evidencia que explica el registro.** Reutilizar la Bandeja y los campos existentes para asociar mensaje, archivo, ficha e intento de procesamiento. Para cada dato crítico, distinguir fuente legible, valor declarado, valor confirmado, dato ausente, dato ilegible, contradicción y condición flexible. Para parqueaderos comerciales, estructurar si se negocia predio, operación o ambos, capacidad por vehículo, dimensiones y accesos, situación operativa, precio, canon, ingresos y gastos. Pedir una aclaración que pueda cambiar el resultado e indicar cuál dato ya se leyó. Si el alcance es indispensable, permitir revisión antes de un aviso.
3. **Probar el cotejo contra casos esperados.** Preparar ejemplos revisados por operación con resultados válidos, descartados y pendientes. Incluir abreviaturas, negaciones, dos inmuebles en un mensaje, precio en miles, republicación, PDF con varias páginas y flyer parcialmente legible. Incluir cupo de moto, dos cupos con negociación separada, lote vacío por adecuar, patio para vehículos pesados, solo negocio, solo predio y paquete completo. Exigir explicaciones consistentes en el 84,99 %, 85 %, 99,99 % y 100 %. Aclarar con operaciones si una oferta de predio más negocio puede evaluarse frente a quien solo quiere uno de ellos. El comportamiento actual exige alcance igual cuando el comprador lo precisa.
4. **Verificar entrega y migración en un ambiente de ensayo.** Aplicar la migración sobre una copia del esquema utilizado por el VPS antes de habilitar las escrituras de los nuevos tipos. Validar los valores del enum, publicar y editar las dos categorías, comprobar la vigencia, los filtros y los datos históricos. Probar reintentos y reinicio, ambos orígenes en Grupo 1, cada sentido de cruce externo y la cuenta titular en privado. Revisar una muestra histórica antes de cualquier reclasificación masiva. Conservar los registros anteriores y preparar una vuelta a la versión de aplicación previa.
5. **Medir el beneficio antes de ampliar la promoción.** Probar el recorrido con un grupo pequeño de agentes del Grupo 1 y publicaciones autorizadas. Medir captura por formato, exactitud de campos críticos, alertas sin duplicados, coincidencias que el agente considera útiles, tiempo hasta la primera respuesta útil, porcentaje que publica otra ficha y conversión de Gratis a pago. Registrar también las publicaciones sin contraparte. Usar la cuenta gratuita como entrada y evaluar con operaciones qué beneficio concreto justifica el plan de pago.

**Preparación de JanIA por rama inmobiliaria.** Empezar con las tipologías que el piloto usa más. Para cada una, mantener en el catálogo y la memoria existentes un vocabulario de avisos reales, los datos que cambian la búsqueda, ejemplos de mensajes ambiguos y criterios para preguntar. Revisar cada cambio con casos anonimizados y resultados esperados. Usar el mismo conjunto de casos al ajustar instrucciones, actualizar reglas o cambiar el modelo de lectura.

### Criterio de salida para la primera publicación del piloto

- Los casos críticos tienen salida esperada y una prueba reproducible. Cada tipo nuevo se registra, se publica si cumple las reglas de la tienda y aparece bajo su filtro.
- Los pares válidos o descartados muestran la misma evidencia en el servidor y en la Mesa. El equipo puede identificar dónde completar una ficha pendiente.
- Una publicación oficial y una externa pueden generar un único aviso autorizado en Grupo 1. El origen externo y los datos de la contraparte quedan protegidos. Los avisos privados llegan al titular por su canal.
- El registro de producción identifica versión de Git, aplicación efectiva de la migración, comprobaciones posteriores, incidencias y cómo recuperar el servicio anterior.
- El piloto tiene una muestra revisada por agentes y una persona responsable de decidir, con los resultados a la vista, si se amplía la difusión.

## 5. Cómo revisar el cambio

Desde la raíz del repositorio, en un entorno de pruebas sin credenciales ni base de datos de producción:

```bash
git status --short
git diff --check
pnpm check
pnpm build
pnpm exec vitest run --minWorkers=2 --maxWorkers=2 \
  server/__tests__/parkingCatalog.test.ts \
  server/__tests__/listingEvidenceAndMatch.test.ts \
  server/__tests__/colombianParser.test.ts \
  server/__tests__/perfect_100_match.test.ts \
  server/__tests__/privateMatchFollowup.test.ts \
  server/__tests__/stage1BehaviorIsolationV34_68.test.ts
```

Para la suite general aislada se usaron servicios HTTP locales, Python para las imágenes de prueba y una copia sin credenciales. Se omitieron únicamente las comprobaciones que leen la configuración privada de Gemini y Google TTS, y la que depende del repositorio vecino `vecy-agenda-pro`. La expresión de selección usada fue `^(?!.*Doctrina v32\.(47|48):|.*vecy-agenda-pro 301).*`. La migración requiere un PostgreSQL temporal de ensayo para repetir la comprobación de inserción y filtrado.

**Entrega esperada de Antigravity.** Devolver los hallazgos ordenados por impacto. Para cada uno, indicar archivo o ruta, entrada exacta, resultado actual, resultado esperado, alcance del cambio y una prueba que lo compruebe. Documentar en la bitácora las decisiones que cambien una regla de negocio, la fecha de despliegue efectivo y las verificaciones de producción.

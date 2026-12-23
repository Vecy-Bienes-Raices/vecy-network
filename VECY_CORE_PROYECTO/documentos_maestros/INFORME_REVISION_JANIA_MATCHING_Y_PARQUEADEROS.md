# VECY Bienes Raíces · Informe para revisión en Antigravity

**Estado inicial de la entrega.** Informe del trabajo local en `codex/jania-cierre-lanzamiento`, sobre `3394ebf7`. El seguimiento del 22 de diciembre que aparece a continuación recoge los cambios de Antigravity y el estado posterior. [Bitácora maestra](HISTORIAL_CONVERSACIONES_MAESTRO.md)

**Objetivo.** Que un agente pueda publicar una oferta o una demanda y que VECY pueda mostrar qué recibió JanIA, qué datos conservó, por qué el motor propuso un cruce y si el aviso salió por el canal previsto. Para el piloto, el público principal son los agentes del Grupo 1. La entrada web para propietarios, compradores y arrendatarios directos queda para una etapa posterior.

**Dictamen inicial.** El informe identificó cuatro casos de parqueaderos, el contenido de las alertas públicas y la necesidad de probar el recorrido completo con fichas autorizadas. El seguimiento registra las correcciones posteriores y los hallazgos que permanecen. Las pruebas locales acreditan comportamientos específicos. La tasa de captura, la precisión comercial y la conversión a pago requieren medición con agentes.

## Verificación de la continuación de Antigravity en producción (`v35.01.0`)

- `main` y Contabo ejecutan `bef80b6a`, que incorpora la corrección `8974b982` y las versiones posteriores de Antigravity. La comprobación del VPS devolvió la versión `v35.01`, servicio activo y Baileys listo. Pasaron 73 pruebas dirigidas de la versión desplegada y el chequeo de tipos.
- La afinidad mínima de registro y de la Mesa es 80 %. La regla de precio posterior, registrada como aprobada en la bitácora de `v34.98.0`, fija el corredor general en 90–100 % del presupuesto, con la excepción documentada para oportunidades. Los apartados anteriores describen el estado de cada entrega.
- En el momento de la auditoría había 16 pares guardados y vigentes, uno con afinidad de al menos 95 % y ninguno duplicado. El falso positivo `#M16490` ya no figuraba. De los 19 cruces del respaldo revisado, dos conservan su código, tres tienen el mismo par con un código nuevo y catorce pares no figuraban en la tabla actual. El conteo corresponde a PostgreSQL.
- La tarea nocturna consulta los 15 días desde PostgreSQL y reutiliza registros existentes. Todavía puede eliminar un código cuando falla la evaluación o cuando un par no queda validado en la corrida. La preservación de códigos y de motivos de descarte sigue siendo una mejora independiente. La comprobación de producción fue de solo lectura.

[Bitácora de las versiones posteriores](HISTORIAL_CONVERSACIONES_MAESTRO.md) · [Recálculo nocturno](../../server/jobs/nightlyRematch.ts)

## Incidente de captura de rangos en Grupo 1 · 22 de diciembre de 2026

- En producción (`8c04738b`), la Bandeja marcó como incompleta una demanda recibida a las 11:08 de Bogotá. PostgreSQL conservó la ficha con estado `expired`, el mínimo de área en 150 m² y el presupuesto máximo en $5 millones. En una reproducción aislada, el extractor interpretó «entre 80 y 150 metros» como 150 m² y leyó solo el primer importe de «Presupuesto 5 mm y 10 mm».
- Se corrigió en el VPS la ficha existente a 80–150 m² y $5–10 millones. Se conservó el texto original y su fecha. La revisión de inventario vigente encontró cero oficinas de arriendo con North Point mencionado en la ficha. La validación de completitud deja la demanda pendiente hasta aclarar la administración. La operación fue puntual y silenciosa.
- La corrección local comparte la lectura de rangos explícitos entre extracción, guardado, Match Rápido, motor y Mesa. El aviso original prevalece cuando trae ambos límites. La Bandeja conserva el ID y la cantidad de campos pendientes aunque falte un dato indispensable. La ruta de respaldo confirma la captura comercial únicamente si la ficha se guardó completa.
- La prueba de ingreso de WhatsApp simulado conserva el aviso, ambos rangos y el ID tanto en la ruta directa como en la de respaldo. En el cotejo de oficina se verifican los extremos de 80 y 150 m² y el tope de $10 millones. El corredor financiero vigente se aplica después de extraer ambos importes. La corrección queda en revisión local, con despliegue pendiente.
- Pasaron 85 pruebas dirigidas, el chequeo de TypeScript y las compilaciones del cliente y del servidor. La suite general tiene 26 fallos que se reprodujeron también en la base `8c04738b` bajo el mismo entorno aislado. Una prueba adicional esperaba una captura exitosa con la base de datos inaccesible. Se actualizó para verificar que el aviso sea reconocido sin confirmar su guardado, y pasó por separado con el fallo simulado.

[Extractor](../../server/_core/jania/parsers.ts) · [Validador de completitud](../../server/_core/jania/prompts.ts) · [Lectura de rangos](../../shared/colombianRealEstateParser.ts) · [Prueba de ingreso](../../server/__tests__/stage1BehaviorIsolationV34_68.test.ts) · [Prueba de cotejo](../../server/__tests__/listingEvidenceAndMatch.test.ts)

## Cierre de continuación en Antigravity (`v34.97.0`) — 22 de diciembre de 2026

Se consolida `v34.96.0` (`8974b982`) junto con las correcciones pendientes identificadas en el informe y las capturas de Codex:

- **Suite completa desbloqueada:** Se alinearon las 2 pruebas obsoletas de emojis (`paso5PrivateJaniaAndLegalSuite.test.ts` y `regression.test.ts` `Suite v33.49`) con la leyenda vigente (`🏷️`, `🗝️`, `🔀`, `🔎`, `📋`, `🔁`).
- **Cuatro correcciones del informe/capturas cerradas:** (1) `group1CommunityService.ts` bloquea alertas en Grupo 1 para cruces Externo↔Externo aunque un autor sea miembro; (2) `propertiesHandler.ts`, `colombianRealEstateParser.ts` y `matching.ts` preservan el canon total cuando la administración ya está incluida en `venta_o_arriendo`, leen `"Hasta $2.500M"` y descartan celulares/montos `> $50.000M` en `budgetMax`; (3) `listingReactions.ts` usa `🏷️`/`🔎` para duales `venta_o_arriendo`; (4) `adresProviderAdapter.ts` usa `/\bactiv[oa]\b/i` y `identityVerificationService.ts` entrega el mensaje limpio acordado con `https://www.adres.gov.co/consulte-su-eps` sin alterar `cleanAdresErrorMessage()`.
- **Anomalías empíricas 15d corregidas:** Desambiguación `building` → `apartment` en servidor (`matching.ts`) y Mesa (`AdminMatches.tsx`) para apartamentos de Qrador/Wasi mal etiquetados en BD (preservando edificios completos reales), y precompilación de regex geográficas en `deducirLocalidadesDesdeTexto()`.
- **Causa exacta de los 14 códigos desaparecidos (auditoría de solo lectura):** 3 por piso `95 %` (`#M16476`, `#M16467`, `#M16460`), 3 por tope `+5 %` de área (`#M16486`, `#M16485`, `#M16461`), 4 por `CBS`/`Terraza` sin acreditar (`#M16484`, `#M16482`, `#M16481`, `#M16477`), 2 por superar presupuesto (`#M16488` `$920M` vs `$900M`, `#M16459` `$1.600M` vs `$1.500M`) y 2 por vencer > 15 días (`#M16487`, `#M16455`). **No se ejecutó recálculo ni borrado en PostgreSQL productivo** a la espera de autorización de Eduardo.

## Corrección del 22 de diciembre en la versión 34.96

### Diagnóstico comprobado en producción

- La versión `v34.95.0` ofrecía el intervalo 80–100 % en el menú, con 85 % en la persistencia inmediata, la consulta del servidor y la visibilidad de la Mesa. Una prueba con las mismas fichas hizo visible 85 % y ocultó 84,99 %. La tarea nocturna ya usaba 80 %.
- El respaldo `vecy_network_pre_v34_92_20261222_050743.dump` tenía 21 cruces. El respaldo `vecy_network_20261222_100002.dump` conservaba 19. En la consulta de producción había ocho registrados y la captura de la Mesa enseñaba tres vigentes. Entre el segundo respaldo y la consulta desaparecieron 12 códigos y se encontró uno posterior. Las fichas de los 12 códigos seguían activas en ambas puntas, dentro de los 15 días y sin veto registrado. Las comprobaciones fueron de solo lectura.
- El caso `#M16490` mostró una oferta en piso 2 contra una demanda de tercer piso en adelante. Se reprodujo el error con esa redacción y se comprobó la diferencia con «piso 3 en adelante».

### Cambios aplicados

| Área | Cambio y verificación |
| --- | --- |
| Registro y vista de MATCH | La ingesta en ambos sentidos, las consultas y contadores del servidor, la Mesa y el recálculo programado comparten `VECY_MIN_MATCH_SCORE = 80`. La Mesa abre en 80 % y muestra aproximados hasta 94,99 % y perfectos desde 95 %. Los cruces de 80 % a 84,99 % pasan el umbral cuando cumplen las condiciones indispensables. |
| Precio y ventana | El presupuesto acepta desde el 95 % hasta el tope anunciado, con un mínimo explícito superior cuando corresponda. La vigencia de 15 días y los demás requisitos comerciales conservan sus reglas. Con un tope de $900 millones, los límites inclusivos de precio son $855 y $900 millones. |
| Piso mínimo | El motor y la tabla leen el mismo piso mínimo explícito, tanto en números como en palabras. Una oferta de piso 2 falla frente a un mínimo de 3. Se actualizó la versión de la evaluación para que el servidor vuelva a validar las explicaciones anteriores. |
| Búsqueda y avisos | La búsqueda administrativa y el modo Admin de Match Rápido usan 80 %. La búsqueda externa y los avisos mantienen su regla previa de 85 %. Los registros de 80 % a 84,99 % no se encolan como avisos por el evento de creación. |
| Redacción de JanIA | Se incorporó el ajuste local pendiente que simplifica la presentación de JanIA en el mensaje de protección de datos personales. WhatsApp privado y chat web reciben una pauta común para usar una sola denominación por idea y respetar la marca. |

[Política compartida](../../shared/const.ts) · [Guardado de cruces](../../server/_core/matching.ts) · [Mesa](../../client/src/components/admin/AdminMatches.tsx) · [Regla de precio y piso](../../shared/colombianRealEstateParser.ts) · [Pruebas de límites](../../server/__tests__/requiredMatchFeatures.test.ts)

**Recuperación pendiente.** Los códigos eliminados del respaldo requieren un cotejo con la última revisión de cada ficha antes de recuperar su registro. El cambio de umbral permite descubrir cruces elegibles a partir de 80 %. El recálculo de recuperación debe preservar los códigos históricos y el historial de revisión, con comprobación previa de presupuesto, vigencia, condiciones indispensables y alertas. Esta preparación no ejecuta una restauración ni un recálculo masivo en producción.

## Requisitos indispensables y reacciones en la versión 34.94

Las validaciones del motor y de la Mesa comparten la misma fuente para Club House, terraza privada, balcones por cantidad y ubicación, y cuarto con baño de servicio. Antes, una piscina o gimnasio podía contarse como Club House y una mención de servicio podía marcar CBS. La nueva comprobación exige evidencia para cada condición solicitada. Los casos con menos balcones, una terraza sin privacidad acreditada o un cuarto sin su baño quedan fuera. Estrato y habitaciones exigen los valores aceptados por la demanda.

La leyenda de JanIA se aplica después del guardado en Grupo 1 y grupos externos elegibles. Las seis reacciones identifican la operación. La validación de datos y los avisos de MATCH transcurren por sus vías habituales. La comprobación de GitHub Actions precede al despliegue en Contabo. [Reglas compartidas](../../shared/matchRequiredFeatures.ts) · [Reacciones de registro](../../server/_core/jania/listingReactions.ts) · [Pruebas](../../server/__tests__/requiredMatchFeatures.test.ts)

## Reglas aprobadas y reemplazo de fichas

Eduardo aprobó aplicar el corredor del **95 % al 100 %** del presupuesto. La bitácora anterior documentaba un piso del 90 % y un tramo óptimo que empezaba en 95 %. Esta revisión establece el 95 % como límite inferior de elegibilidad.

| Criterio | Regla vigente en el cambio local | Ejemplo |
| --- | --- | --- |
| Presupuesto | Precio entre el mayor de dos valores, el 95 % del tope y el mínimo explícito, y el tope inclusive. En arriendo se coteja el canon más la administración separada. | Para $900 millones, de $855 a $900 millones. Si el canon es $3.800.000 y la administración $200.000, el total es $4.000.000. |
| Metraje | Cuando se da una sola cifra, se admite esa área y hasta un 5 % más. Un rango explícito define sus propios límites. | Para 100 m², de 100 a 105 m². Para un rango explícito de 100 a 120 m², se admite 120 m². |
| Baños | La oferta debe aportar al menos la cantidad pedida. Un medio baño se distingue de uno completo. Si el agente pide un baño por alcoba, la oferta debe acreditar esa distribución. | Si la demanda exige tres baños, dos quedan fuera y cuatro cumplen. |

El resultado de un par se evalúa con las publicaciones de las dos fichas. Al reconocer una republicación de la misma oferta o demanda, se actualiza la fila existente con la nueva información comercial y se conservan su identificador y trazabilidad. Los datos omitidos quedan sin confirmar. La oferta se identifica por portal y referencia, matrícula o texto idéntico. En demanda se usa el texto idéntico del mismo asesor o el mismo documento PDF de origen. Una publicación con referencias insuficientes se guarda aparte hasta que pueda identificarse la ficha correspondiente.

La Mesa toma el texto actual y los datos estructurados de la ficha. Se prioriza la evidencia publicada que puede leerse inequívocamente para precio, presupuesto, área y baños. El servidor reutiliza una evaluación cuando las revisiones de ambas fichas y la versión de reglas coinciden. Si la ficha del ejemplo de Colina trae $920 millones y 114 m² frente a $900 millones y 100 m², queda fuera por ambos límites. El repositorio de producción y los registros existentes requieren una verificación aparte. [Reglas compartidas](../../shared/colombianRealEstateParser.ts) · [Ingesta de fichas](../../server/_core/jania/handlers/propertiesHandler.ts) · [Consulta de la Mesa](../../server/routers/janIA.ts) · [Pruebas de cotejo](../../server/__tests__/listingEvidenceAndMatch.test.ts)

**Validación local.** Pasaron las pruebas de límites de presupuesto, área y baños, las republicaciones de ofertas y demandas sin crear otra ficha y la invalidación en la Mesa de un cruce guardado frente al nuevo precio publicado. En la ejecución general se confirmaron 1.207 pruebas. Los 18 casos pendientes pasaron en ejecuciones complementarias, incluidas las suites que necesitan Python o un servidor en `127.0.0.1`. Se omitieron tres verificaciones que requieren configuración o credenciales de otros entornos. TypeScript y la compilación de cliente y servidor pasaron.

## Seguimiento del 22 de diciembre de 2026

**Versión revisada.** La rama local `main` y su referencia `origin/main` apuntaban a `869c88aa` (`v34.93.0`). Los cambios versionados incluyen el manejo de varias localidades, la recuperación de filtros del panel y las correcciones de parqueaderos. El endpoint público de salud respondió `ok` sin identificar el commit. Antigravity reportó los despliegues en Contabo y la aplicación de las migraciones `0020` y `0021`. También reportó el cierre de la exposición anónima de tablas de negocio en Supabase y dos avisos pendientes sobre PostGIS y protección de contraseñas filtradas. El estado del Security Advisor corresponde a su verificación. [Bitácora](HISTORIAL_CONVERSACIONES_MAESTRO.md) · [Migración RLS](../../drizzle/0021_rls_public_tables_hardening.sql) · [Supabase Advisors](https://supabase.com/docs/guides/observability/advisors)

**Decisiones del lanzamiento revisadas antes del cambio local.** Aplicaba el piso del 90 % y el presupuesto máximo como límite superior. Para un presupuesto de $45 millones, la reproducción acepta desde $40.500.000 hasta $45.000.000 inclusive y descarta importes fuera de ese tramo. Cuando existe un mínimo expreso, el código actual calcula el piso sobre ese mínimo. Una excepción futura para una ganga se ensayaría en revisión privada, con el descuento confirmado y todos los requisitos indispensables acreditados. En Grupo 1 se conserva la mención, el código, la afinidad, la zona, el precio y la línea «Coincide en», con la información pública autorizada. [Reglas financieras](../../server/_core/matching.ts) · [Avisos del Grupo 1](../../server/_core/jania/group1CommunityService.ts)

### Confirmaciones en el código y pruebas locales

| Caso | Resultado de la reproducción |
| --- | --- |
| Datos viejos en una ficha inspirada en `#M16488` | El anuncio indica $920 millones y 114 m². El extractor obtiene ambos valores. Con $830 millones y 116 m² todavía guardados, el motor sigue devolviendo 88,75 % y la Mesa lo muestra. La localidad sí se acepta como Suba frente a Suba o Usaquén. |
| Datos alineados y evaluación anterior | Con $920 millones y 114 m² guardados, el servidor devuelve 0 % por superar los $900 millones. Si la Mesa recibe todavía el 88,75 % anterior, marca el precio como aproximado y el resultado sigue visible en la reproducción. Esto exige revalidar el par al cambiar la ficha. |
| Campos verdes del aviso | Con un área ofertada de 103 m² y un mínimo de 110 m², el formateador puede listar «Área ≥ 110 m²» a partir de la demanda. Con una oferta de un baño y una demanda de dos, puede listar «2 baños». Se reprodujo el constructor de texto localmente. |
| Suite dirigida actual | Pasaron 53 pruebas en seis archivos, incluidos los casos de localidades, presupuesto, parqueaderos y alertas. La prueba existente de `#M16488` representa texto y ficha ya alineados en los valores viejos. Por eso sirve para probar geografía, mientras que la discrepancia de precio y metraje merece su propio caso. |

Atribuir el problema únicamente a la localidad o al filtro del panel deja pendiente la causa de fondo. El guardado de una republicación ya reemplaza los campos cuando recibe valores nuevos válidos. La discrepancia de la ficha exige rastrear qué ruta guardó el texto, qué valores llegaron al guardado y cuándo se ejecutó el nuevo cruce. El servidor usa el precio y el área estructurados cuando son utilizables y recurre al texto cuando esos campos faltan. Además, al actualizar un par existente se renueva su `createdAt` y se actualizan el porcentaje y la explicación. `matchReason`, escrito al crearlo, puede conservar el valor previo. Conviene distinguir la fecha de creación de la fecha de evaluación y generar el resumen desde la explicación actual. [Guardado de republicaciones](../../server/_core/jania/handlers/propertiesHandler.ts) · [Evaluación y persistencia](../../server/_core/matching.ts) · [Filtro de la Mesa](../../client/src/components/admin/AdminMatches.tsx) · [Prueba de geografía](../../server/__tests__/multiLocalityAndCoreSixGuillotineV34_93.test.ts)

### Propuesta de cálculo y de sincronización previa a la aprobación

1. **Actualizar por ficha y por revisión.** Si una republicación del mismo inmueble confirma precio, canon, área o disponibilidad, guardar los cambios juntos y conservar el dato previo en el historial. Si dos fuentes vigentes se contradicen y la precedencia es incierta, poner el campo en revisión. Una republicación sin precio conserva el último valor confirmado y su procedencia. Una vez cambie un dato crítico de cualquiera de las dos fichas, invalidar la evaluación anterior y volver a cotejar ese par antes de mostrarlo como vigente o anunciarlo.
2. **Resolver los requisitos indispensables antes de asignar afinidad.** Tipo, negocio, ubicación aceptada, edificio si se exige, presupuesto y cualquier condición marcada como indispensable. Una incompatibilidad descarta el par. La información insuficiente lo deja por confirmar. Para varias zonas, comparar alternativas completas, como barrio y localidad asociados a la misma opción. Cuando haya canon y administración separada, comparar su suma con el presupuesto que las incluye. Preservar el piso aprobado y usar montos enteros en COP para evitar variaciones en los límites. Dentro del intervalo permitido, la distancia a un precio objetivo explícito puede servir para desempatar.
3. **Separar afinidad y cobertura.** La fórmula actual conserva umbrales útiles, pero su tramo `80 + 19,99 × completitud` premia la presencia de datos y, en algunas categorías, parte del contexto textual. Para el nuevo cálculo, usar `afinidad = 100 × suma(peso × cumplimiento) / suma(pesos evaluados)` sobre criterios aplicables, con parcialidad únicamente para preferencias explícitamente admitidas. Medir por separado `cobertura = 100 × peso evaluado / peso aplicable`. Los campos sin exigencia, los contactos y los extras quedan fuera del denominador. Una obligación pendiente impide la publicación, y las aproximaciones o pendientes aplicables impiden presentar 100 % como coincidencia plena. Validar cada peso con pares ya revisados por el equipo antes de reemplazar el cálculo vigente.
4. **Compartir el resultado del servidor.** Guardar la revisión de oferta y demanda usada, la versión de reglas, los estados y el porcentaje. La Mesa, la búsqueda rápida y los avisos deben leer esas mismas decisiones. La alerta toma únicamente las etiquetas autorizadas de filas realmente confirmadas. La preselección de candidatos por negocio, vigencia, zona y presupuesto reduce el volumen que llega al cotejo detallado sin cambiar las reglas finales.

**Orden de ejecución propuesto.** Primero corregir la coherencia entre texto y ficha, y proteger las alertas de resultados desactualizados. Recalcular una muestra de pares vigentes con un informe de diferencias. Después comparar la fórmula nueva con la actual en paralelo, de forma interna, usando datos actualizados. Evaluar falsos positivos, oportunidades válidas omitidas y calidad de la explicación antes de cambiar lo que recibe el agente.

---

## 1. Cambios de la entrega inicial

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

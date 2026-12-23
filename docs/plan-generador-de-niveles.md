# Plan: crear un nivel a partir de un texto

Estado: implementado. Probado de punta a punta con un Supabase local y un modelo simulado.

Pendiente, porque necesita tu clave y tu proyecto:

- La fase 4 con el modelo real (`npm run eval:generator`): tasa de specs válidos, costo y
  latencia no están medidos.
- El despliegue y la prueba en el sitio (pasos en [supabase-setup.md](supabase-setup.md)).

Se resolvieron así las preguntas abiertas: tope diario de 20 llamadas al modelo
(`LEVEL_DAILY_LIMIT`) y un nivel suelto y sin fin.

## Objetivo

Una opción nueva en el menú donde el jugador describe el nivel que quiere (*"una casa embrujada
donde las piezas cambian de forma y cada tanto se apagan las luces"*), el juego lo genera sobre el
harness de mods, lo verifica y lo deja jugar.

## Decisión principal: el modelo genera datos, no código

Los mods de hoy son TypeScript con funciones. Ejecutar en el navegador código escrito por un modelo
a partir de texto libre significa darle acceso a la página (sesión anónima, `localStorage`, red).
Además, un bucle infinito colgaría la pestaña, y el verificador no lo detecta.

Por eso el modelo devuelve un **JSON declarativo** (`LevelSpec`) y un intérprete nuestro lo convierte
en un `ModPack` normal. Desde ahí se usa el harness sin cambios de reglas.

```text
texto ──► modelo ──► LevelSpec (JSON) ──► compileSpec ──► ModPack
                                                           │
                              validateModPack + checkModPack
                                                           │
                                            vista previa ──► jugar
```

El costo de esta decisión: solo se pueden pedir mecánicas que salgan de combinar las piezas del
vocabulario. Lo que no entre se le informa al jugador, y el vocabulario crece con cada versión.

### Forma del `LevelSpec`

```json
{
  "name": "Casa embrujada",
  "speed": 450,
  "chaosInterval": 5000,
  "backgroundColor": "#1b1030",
  "officialEffects": ["locked-controls", "color-blind"],
  "effects": [{
    "name": "Apagón",
    "description": "Se apagan las luces",
    "durationMs": 3000,
    "gravityScale": 1,
    "onStart": [{ "action": "swapPiece", "piece": "random" }],
    "every": null,
    "onEnd": [],
    "overlay": "spotlight"
  }],
  "unsupported": ["fantasmas que persiguen la pieza"]
}
```

| Parte | Vocabulario inicial |
|-------|---------------------|
| Acciones | mover, rotar, hard drop, cambiar de pieza, bloquear o invertir controles, ocultar o forzar la siguiente, subir el tablero, espejar, agregar o borrar bloques, limpiar filas |
| Disparo | al empezar, cada N ms mientras dura, al terminar |
| Visual | apagón, niebla, foco sobre la pieza |
| Modificador | `gravityScale` |

El intérprete usa solo `api.random()`, así que los niveles son deterministas por construcción. Los
rangos (velocidad, intervalos, cantidad de efectos y acciones) se validan en nuestro código, con
límites más estrictos que los del harness para que no salgan niveles injugables. `spotlight` sigue
la pieza. El temblor queda para más adelante: no se puede hacer con una capa superpuesta, hay que
mover el tablero, y tiene que respetar `prefers-reduced-motion`.

## Dónde corre el modelo

La clave de API no puede ir en el frontend de GitHub Pages.

| Opción | A favor | En contra |
|--------|---------|-----------|
| **A. Edge Function de Supabase (elegida)** | Funciona para cualquier jugador; reutiliza Auth anónimo, Turnstile y CORS | Cada generación la pagás vos |
| B. Clave propia del jugador | Sin costo para vos ni backend | Casi nadie tiene una; la clave queda en el navegador |
| C. Solo en desarrollo local | Simple, sirve a quien forkea | No existe en el sitio publicado |

**Decidido:** la opción es para cualquier jugador del sitio, así que se usa A. La llamada queda detrás de una interfaz `generate(prompt) => LevelSpec`, así que
B o C se pueden sumar después.

### Función `generate-level`

- Autenticación como en `start-run`; límites propios por usuario, IP y **tope global diario**. Hace
  falta una migración: `ranking_attempt` solo acepta `start`, `submit` y `read`.
- Pedido de hasta 500 caracteres.
- SDK oficial (`npm:@anthropic-ai/sdk`), modelo `claude-opus-5-6`, *structured outputs* con el
  schema del `LevelSpec`, `effort: medium`, `fallbacks` del lado del servidor. Este modelo requiere
  retención de datos de 30 días.
- El schema de la API no admite límites numéricos ni de largo: se validan después.
- Si la validación o el verificador fallan, un solo reintento enviando los errores.
- Tratar `refusal`, `max_tokens` y `schema_enforcement_failed` como error visible, sin jugar nada.
- El secreto `ANTHROPIC_API_KEY` vive solo en Supabase. No registrar el texto del jugador.
- Verificar antes de publicar que la duración de una generación entra en el límite de tiempo de las
  Edge Functions del plan contratado.

**Costo estimado, sin medir:** con unos 3.000 tokens de entrada y 4.000 de salida, cerca de USD 0,09
por generación (USD 9 por cada 100). Con `claude-haiku-5-5` sería del orden de USD 0,002, a cambio
de niveles probablemente menos creativos. Conviene comparar ambos con los mismos pedidos antes de
decidir.

## Cambios en el juego

1. **Contenido en tiempo de ejecución.** `ActiveContent.ts` fija el mod al cargar. `GameScene`,
   `GameOverScene` y el ranking local tienen que recibirlo al activar la escena. `mods/active.ts`
   sigue siendo el valor por defecto. RESET desde la pausa conserva el nivel generado.
2. **Menú.** Botón `CREATE` que abre un panel HTML (el canvas no sirve para escribir texto), como el
   de Turnstile. El teclado del panel no debe llegar al juego (`M`, `L`, `P`, `Esc`).
3. **Vista previa.** Nombre, dificultad, efectos con su descripción y lo que no se pudo hacer;
   botones PLAY, REGENERATE y BACK.
4. **Guardado.** Los últimos niveles en `localStorage`. Al leerlos se validan de nuevo.
5. **Ranking.** Las partidas generadas son siempre locales, con una sola tabla `generated` para no
   crear una clave por nivel.
6. **Sin configuración online**, el botón no aparece.

## Fases

| Fase | Entrega | Listo cuando |
|------|---------|--------------|
| 1. Spec e intérprete | `_shared/game/spec.ts`, mover ahí el verificador (hecho), `mod -- import archivo.json` | Specs escritos a mano pasan `check`; specs inválidos se rechazan; los vectores de replay no cambian |
| 2. Jugar un spec | Contenido por escena, vista previa, guardado, carga de JSON en modo admin | Se juega un nivel desde JSON en desktop y móvil |
| 3. Generación | Migración, `generate-level`, secretos, `docs/supabase-setup.md` | Tests de límites, errores y reintento con el modelo simulado |
| 4. Calidad | 20–30 pedidos de ejemplo como evaluación; comparar modelos | Se conoce la tasa de specs válidos, el costo y la latencia reales |
| 5. Publicación | Botón `CREATE` visible, README y `AGENTS.md` | Prueba manual de punta a punta en el sitio |

Las fases 1 y 2 no necesitan clave ni backend y ya se pueden revisar por separado.

## Riesgos

- **Gasto por abuso.** Mitigado con Turnstile, límites y tope diario; fijar además un límite de
  gasto en la consola de la API.
- **El nivel no se parece a lo pedido.** El verificador asegura que funciona, no que sea bueno. La
  vista previa y la fase 4 son la defensa.
- **Texto ofensivo en nombres.** Hoy solo lo ve quien lo pidió. Si algún día se comparten niveles,
  hace falta moderación.
- **Intentos de manipular el modelo.** La salida solo puede ser un `LevelSpec` acotado.

## Fuera de alcance

Compartir niveles, ranking global de niveles generados, campañas de varios niveles, piezas o
tableros nuevos y código arbitrario.

## Preguntas abiertas

1. ¿Qué gasto diario máximo es aceptable? Define el tope global de la función.
2. ¿Un nivel suelto y sin fin (supuesto del plan) o un nivel que se agrega a la campaña oficial?

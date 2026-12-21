# Auditoría de BirdNET+ y modelos locales (Tarea D)

- **Fecha:** 2026-12-21
- **Ámbito:** `C:\Users\Pablo\Documents\naturaleza\_wt\cuaderno-gemini` (sin modificar ficheros existentes ni acceder a red externa).
- **Archivos auditados:**
  - `cliente/src/edicion.ts`
  - `cliente/src/modelos/paquete.ts`
  - `cliente/src/ficheros.ts`
  - `cliente/src/birdnet/index.ts`
  - `cliente/src/birdnet/logica.ts`
  - `cliente/src/birdnet/ejecutor-tfjs.ts`
  - `cliente/src/birdnet/ejecutor-ausente.ts`
  - `cliente/src/birdnet/trabajador.ts`
  - `cliente/src/birdnet/trabajador-onnx.ts`
  - `cliente/vite.config.ts`
  - `cliente/src/pantalla-modelos.tsx`
  - `cliente/src/imagen/index.ts` y `cliente/src/imagen/panel.tsx` (revisados por el acoplamiento con `ejecutor: 'onnx'` y `edicion.ts`)
  - `datos/birdnet/empaquetar.py`, `datos/birdnet/empaquetar_v3.py`, `datos/birdnet/V2.4/{etiquetas.tsv,version.json}` y `datos/birdnet/V3.0/{etiquetas.tsv,version.json}`
- **Archivo de pruebas entregado:** [`cliente/src/gemini-modelos.test.ts`](../cliente/src/gemini-modelos.test.ts)
- **Inventario de ficheros `.modelo` en disco:**
  - Dentro de `_wt\cuaderno-gemini`: **no hay ningún fichero `.modelo` empaquetado en disco**.
  - En el árbol hermano `_wt\cuaderno-birdnet3` (solo lectura): sí existe `birdnet-3.0.modelo` (`75.435.976` bytes) en `datos/birdnet/V3.0/birdnet-3.0.modelo` y `dist/modelos/birdnet-3.0.modelo`. Se inspeccionó únicamente su cabecera de `12 + 865` bytes (`CDCMODEL`, `formato: 1`, `modelo: "birdnet"`, `pesos: "V3.0"`, `etiquetas: 10064`, `conMetadatos: true`, `licencia: "Apache-2.0"`, `ejecutor: "onnx"`, `audio: { hz: 32000, segundosVentana: 3 }`, `geomodelo: "BirdNET+ Geomodel V3.0.5"`, 3 partes cuya suma más cabecera coincide exactamente con `75.435.976` bytes). No hay en disco paquetes `.modelo` de BirdNET V2.4, PlantCLEF 2024 ni FungiTastic.

---

## Ejecutado

Se ejecutó la batería nueva en Node.js `v22.17.1` con paquetes `.modelo` sintéticos mínimos (`CDCMODEL` + entero sin signo de 32 bits en orden little-endian `uint32le` + cabecera JSON, *JavaScript Object Notation* + bytes de partes) y las tablas reales de etiquetas en disco (`datos/birdnet/V2.4/etiquetas.tsv` y `datos/birdnet/V3.0/etiquetas.tsv`):

```powershell
node --experimental-strip-types --experimental-sqlite --disable-warning=ExperimentalWarning --test cliente/src/gemini-modelos.test.ts
```

Conteo literal de la ejecución: **14 pruebas en 6 suites: 11 superadas (`pass`), 0 fallidas (`fail`), 0 omitidas silenciosamente (`skipped`), 3 marcadas como `todo` (`G-D-01`, `G-D-02` y `G-D-03`)**, código de salida `0`.

### Tabla caso / categoría / resultado

| Caso | Categoría | Resultado |
|---|---|---|
| Importación de `.modelo` sintético, listado en `catalogo()` y lectura de partes por rango (`abrir`, `parte`, `texto`) | Ejecutado (OPFS simulado en memoria) | **Superado** |
| Rechazo de cabecera: formato desconocido (`0`, `2`), magia inválida, fichero `< 12` bytes, truncado, JSON inválido, tamaño real distinto y sin partes | Ejecutado (OPFS simulado en memoria) | **Superado** |
| Comprobación de espacio libre mínimo (`HOLGURA_MINIMA = 200 MiB` en `comprobarHueco`) antes de importar | Ejecutado (OPFS simulado en memoria) | **Superado** |
| Coexistencia de `V2.4` y `V3.0` en el directorio `modelos`: `paqueteDe('birdnet')` elige `V3.0` | Ejecutado (OPFS simulado en memoria) | **Superado** |
| Coexistencia de `V3.0` y `V10.0`: `paqueteDe('birdnet')` debe elegir `V10.0` (ordenación lexicográfica con `localeCompare`) | Ejecutado (OPFS simulado en memoria) | **Reproducido fallo `G-D-01` (`todo`)** |
| Coherencia entre `datos/birdnet/V2.4/etiquetas.tsv` (`6.522`), `V3.0/etiquetas.tsv` (`10.064`) y sus `version.json` mediante `parsearEtiquetas` | Ejecutado (ficheros reales en disco) | **Superado** |
| Despacho de `analizarAudio` entre `V2.4` (`48 kHz`, `birdnet-tfjs`) y `V3.0` (`32 kHz`, `birdnet-onnx`), firma en `yaOido`, tabla desconocida (`V9.9`) y desajuste de etiquetas | Ejecutado + Simulado (`Worker`, `OfflineAudioContext`, `fetch` local) | **Superado** |
| Descarga interrumpida en flujo `fetch`: `catalogo()` con `parcial: true`, `reanudables()`, `espacio()`, reanudación por cabecera HTTP `Range: bytes=<escritos>-` (`206 Partial Content`) y `borrar()` | Ejecutado + Simulado (OPFS en memoria y `fetch` con `ReadableStream`) | **Superado** |
| Cambio de etiqueta de entidad HTTP `ETag` entre intentos: reinicia desde `0` sin enviar `Range` | Ejecutado + Simulado (OPFS en memoria y `fetch`) | **Superado** |
| `licenciaComercial`: admisión de lista cerrada (`Apache-2.0`, `MIT`, `BSD-3-Clause`, `CC BY 4.0`, `CC0`) con mayúsculas/espacios y rechazo de `CC BY-NC-SA 4.0`, `CC BY-NC 4.0`, `CC BY-SA 4.0`, `GPL-3.0`, vacías y desconocidas | Ejecutado | **Superado** |
| Verificación del alias de construcción comercial en `cliente/vite.config.ts` (`./ejecutor-tfjs.ts` → `./ejecutor-ausente.ts`) | Ejecutado (lectura/aserción sobre configuración) | **Superado** |
| Flujo en edición `VITE_EDICION=comercial`: rechazo al importar/descargar modelos no comerciales, exclusión de `V2.4` previo en `paqueteDe`, y error de `ejecutor-ausente.ts` ante paquete `tfjs` | Ejecutado + Simulado (hooks `node:module` para `import.meta.env` y alias de Vite) | **Superado** |
| `modelosInstalados()` en `cliente/src/imagen/index.ts` en edición comercial con `birdnet` V3.0 (`onnx`) y `fungitastic` (`CC BY-NC 4.0`) en OPFS | Ejecutado + Simulado (OPFS en memoria y hook comercial) | **Reproducido fallo `G-D-02` (`todo`)** |
| Limpieza tras descarga rechazada por licencia no comercial: eliminación de `${nombre}.json` además de `.parcial` | Ejecutado + Simulado (OPFS en memoria, `fetch`, hook comercial) | **Reproducido fallo `G-D-03` (`todo`)** |
| Cabecera del paquete real `_wt\cuaderno-birdnet3\datos\birdnet\V3.0\birdnet-3.0.modelo` (`75.435.976` bytes) | Comprobado por lectura (solo lectura fuera del árbol) | **Verificado** |
| Construcción comercial real con Vite y ejecución real de inferencia TensorFlow.js / ONNX Runtime Web con pesos y audio real | Pendiente | **Pendiente** |

### Salida literal del comando de pruebas

```text
TAP version 13
# Subtest: Gemini · Modelos locales y BirdNET+ (Tarea D)
    # Subtest: 1. Lectura y validación de cabecera (.modelo)
        # Subtest: importa un paquete sintético válido, lo lista en catalogo y lee sus partes por rango
        ok 1 - importa un paquete sintético válido, lo lista en catalogo y lee sus partes por rango
          ---
          duration_ms: 4.0357
          type: 'test'
          ...
        # Subtest: rechaza formato desconocido, magia inválida, truncado, tamaño real distinto y sin partes
        ok 2 - rechaza formato desconocido, magia inválida, truncado, tamaño real distinto y sin partes
          ---
          duration_ms: 1.3649
          type: 'test'
          ...
        # Subtest: comprobarHueco impide importar si no queda holgura mínima de 200 MiB
        ok 3 - comprobarHueco impide importar si no queda holgura mínima de 200 MiB
          ---
          duration_ms: 0.4296
          type: 'test'
          ...
        1..3
    ok 1 - 1. Lectura y validación de cabecera (.modelo)
      ---
      duration_ms: 7.1354
      type: 'suite'
      ...
    # Subtest: 2. Coexistencia y selección de versiones
        # Subtest: con V2.4 y V3.0 en el mismo directorio OPFS, paqueteDe("birdnet") elige V3.0
        ok 1 - con V2.4 y V3.0 en el mismo directorio OPFS, paqueteDe("birdnet") elige V3.0
          ---
          duration_ms: 9.4237
          type: 'test'
          ...
        # Subtest: HALLAZGO G-D-01: paqueteDe("birdnet") debe elegir V10.0 frente a V3.0 (falla por ordenación lexicográfica)
        not ok 2 - HALLAZGO G-D-01: paqueteDe("birdnet") debe elegir V10.0 frente a V3.0 (falla por ordenación lexicográfica) # TODO G-D-01: paqueteDe en cliente/src/modelos/paquete.ts:195 ordena con localeCompare lexicográfico y elige V3.0 sobre V10.0
          ---
          duration_ms: 1.7207
          type: 'test'
          location: 'C:\\Users\\Pablo\\Documents\\naturaleza\\_wt\\cuaderno-gemini\\cliente\\src\\gemini-modelos.test.ts:419:5'
          failureType: 'testCodeFailure'
          error: |-
            Expected values to be strictly equal:
            
            'V3.0' !== 'V10.0'
            
          code: 'ERR_ASSERTION'
          name: 'AssertionError'
          expected: 'V10.0'
          actual: 'V3.0'
          operator: 'strictEqual'
          stack: |-
            TestContext.<anonymous> (file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/cliente/src/gemini-modelos.test.ts:435:16)
            async Test.run (node:internal/test_runner/test:1054:7)
            async Suite.processPendingSubtests (node:internal/test_runner/test:744:7)
          ...
        1..2
    ok 2 - 2. Coexistencia y selección de versiones
      ---
      duration_ms: 11.4505
      type: 'suite'
      ...
    # Subtest: 3. Compatibilidad de cachés, etiquetas reales en disco y ejecutores BirdNET
        # Subtest: datos/birdnet/V2.4/etiquetas.tsv y V3.0/etiquetas.tsv cuadran con sus version.json
        ok 1 - datos/birdnet/V2.4/etiquetas.tsv y V3.0/etiquetas.tsv cuadran con sus version.json
          ---
          duration_ms: 34.2896
          type: 'test'
          ...
        # Subtest: analizarAudio despacha V2.4 (48 kHz, tfjs) vs V3.0 (32 kHz, onnx), rechaza tabla desconocida y desajuste de etiquetas
        ok 2 - analizarAudio despacha V2.4 (48 kHz, tfjs) vs V3.0 (32 kHz, onnx), rechaza tabla desconocida y desajuste de etiquetas
          ---
          duration_ms: 60.6202
          type: 'test'
          ...
        1..2
    ok 3 - 3. Compatibilidad de cachés, etiquetas reales en disco y ejecutores BirdNET
      ---
      duration_ms: 95.1876
      type: 'suite'
      ...
    # Subtest: 4. Descarga interrumpida (.parcial) y reanudación por Range
        # Subtest: corte de stream deja .parcial visible en catalogo() y reanudables(), y el segundo intento reanuda con Range
        ok 1 - corte de stream deja .parcial visible en catalogo() y reanudables(), y el segundo intento reanuda con Range
          ---
          duration_ms: 3.7501
          type: 'test'
          ...
        # Subtest: si cambia el ETag del servidor, reinicia la descarga desde 0 sin enviar Range
        ok 2 - si cambia el ETag del servidor, reinicia la descarga desde 0 sin enviar Range
          ---
          duration_ms: 1.7383
          type: 'test'
          ...
        1..2
    ok 4 - 4. Descarga interrumpida (.parcial) y reanudación por Range
      ---
      duration_ms: 5.6344
      type: 'suite'
      ...
    # Subtest: 5. Separación de licencias: edición personal vs VITE_EDICION=comercial
        # Subtest: licenciaComercial admite solo la lista cerrada y rechaza NC, vacías y desconocidas
        ok 1 - licenciaComercial admite solo la lista cerrada y rechaza NC, vacías y desconocidas
          ---
          duration_ms: 0.4527
          type: 'test'
          ...
        # Subtest: vite.config.ts configura el alias comercial ejecutor-tfjs.ts -> ejecutor-ausente.ts
        ok 2 - vite.config.ts configura el alias comercial ejecutor-tfjs.ts -> ejecutor-ausente.ts
          ---
          duration_ms: 0.6154
          type: 'test'
          ...
        # Subtest: en edición comercial: rechaza NC al importar y descargar, ignora NC previo en paqueteDe y bloquea ejecutor TF.js
        ok 3 - en edición comercial: rechaza NC al importar y descargar, ignora NC previo en paqueteDe y bloquea ejecutor TF.js
          ---
          duration_ms: 10.5561
          type: 'test'
          ...
        # Subtest: HALLAZGO G-D-02: imagen/index.ts modelosInstalados() no debe incluir BirdNET+ V3.0 ni modelos NC en edición comercial
        not ok 4 - HALLAZGO G-D-02: imagen/index.ts modelosInstalados() no debe incluir BirdNET+ V3.0 ni modelos NC en edición comercial # TODO G-D-02: cliente/src/imagen/index.ts:32 solo filtra por ejecutor==="onnx", mezclando BirdNET+ V3.0 (audio) y omitiendo modeloAdmitido(licencia)
          ---
          duration_ms: 1.9446
          type: 'test'
          location: 'C:\\Users\\Pablo\\Documents\\naturaleza\\_wt\\cuaderno-gemini\\cliente\\src\\gemini-modelos.test.ts:879:5'
          failureType: 'testCodeFailure'
          error: |-
            Expected values to be strictly deep-equal:
            ...
        # Subtest: HALLAZGO G-D-03: descargar un modelo NC en edición comercial debe borrar también el metadato .json de reanudación
        not ok 5 - HALLAZGO G-D-03: descargar un modelo NC en edición comercial debe borrar también el metadato .json de reanudación # TODO G-D-03: cliente/src/modelos/paquete.ts:252 llama a borrarFichero(dir, `${nombre}.parcial`) en vez de nombre y deja huérfano `${nombre}.json`
          ---
          duration_ms: 1.5272
          type: 'test'
          location: 'C:\\Users\\Pablo\\Documents\\naturaleza\\_wt\\cuaderno-gemini\\cliente\\src\\gemini-modelos.test.ts:914:5'
          failureType: 'testCodeFailure'
          error: |-
            Expected values to be strictly deep-equal:
            + actual - expected
            
            + [
            +   'fungi.modelo.json'
            + ]
            - []
            
          code: 'ERR_ASSERTION'
          name: 'AssertionError'
          expected:
          actual:
            0: 'fungi.modelo.json'
          operator: 'deepStrictEqual'
          stack: |-
            TestContext.<anonymous> (file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/cliente/src/gemini-modelos.test.ts:937:18)
            async Test.run (node:internal/test_runner/test:1054:7)
            async Suite.processPendingSubtests (node:internal/test_runner/test:744:7)
          ...
        1..5
    ok 5 - 5. Separación de licencias: edición personal vs VITE_EDICION=comercial
      ---
      duration_ms: 15.3118
      type: 'suite'
      ...
    1..5
ok 1 - Gemini · Modelos locales y BirdNET+ (Tarea D)
  ---
  duration_ms: 135.5066
  type: 'suite'
  ...
1..1
# tests 14
# suites 6
# pass 11
# fail 0
# cancelled 0
# skipped 0
# todo 3
# duration_ms 456.8571
```

---

## Simulado

Para ejecutar el código cliente real en Node.js sin navegador ni red externa se simularon únicamente las APIs (*Application Programming Interfaces*, interfaces de programación de aplicaciones) de entorno:

1. **Sistema de archivos privado del origen (OPFS, *Origin Private File System*):** `navigator.storage.getDirectory()`, `navigator.storage.estimate()`, `FileSystemDirectoryHandle`, `FileSystemFileHandle` (con `move` y `createWritable` con `keepExistingData` y `seek`).
2. **Red HTTP (*Hypertext Transfer Protocol*, protocolo de transferencia de hipertexto):** `globalThis.fetch` para `HEAD`, `GET`, `Range: bytes=…`, `206 Partial Content`, `ETag`, cortes de `ReadableStream` y lectura local `file://` de las tablas de `datos/birdnet/`.
3. **Trabajador web (`Worker`) y contexto de audio (`OfflineAudioContext`):** simulados en `analizarAudio` para verificar frecuencia de remuestreo (`48 kHz` vs `32 kHz`), firma (`birdnet-tfjs` vs `birdnet-onnx`), nombre del trabajador (`birdnet` vs `birdnet-onnx`) y llamada a `lista`.
4. **Entorno de compilación Vite (`import.meta.env` y alias comercial):** mediante `registerHooks` de `node:module` para inyectar `VITE_EDICION='comercial'`, resolver importaciones `?url` y aplicar el alias `./ejecutor-tfjs.ts` → `./ejecutor-ausente.ts` definido en `cliente/vite.config.ts`.
5. **Paquetes `.modelo`:** paquetes sintéticos mínimos (`CDCMODEL` + `uint32le` + JSON + bytes de partes) en lugar de pesos reales de decenas o cientos de megabytes (MB).
6. **`localStorage`:** almacén en memoria para el arranque de `perfil.ts` / `campo.ts`.

---

## Comprobado por lectura

- **`cliente/vite.config.ts` (`:13,18-20,63-66`):** cuando `process.env.VITE_EDICION === 'comercial'`, `resolve.alias` sustituye `^\.\/ejecutor-tfjs\.ts$` por `./ejecutor-ausente.ts`. Como `cliente/src/birdnet/index.ts:30` importa literalmente `'./ejecutor-tfjs.ts'`, Vite reemplaza ese módulo antes de analizar el `new Worker(new URL('./trabajador.ts', ...))` de `ejecutor-tfjs.ts`, evitando empaquetar el trabajador y TensorFlow.js (TFJS). Además, `workbox.globPatterns` (`**/*.{js,css,html,wasm,svg,woff2,png,tsv,json,pbf}`) excluye `.modelo`, por lo que `modelos/birdnet-3.0.modelo` queda fuera de la precarga del trabajador de servicio (*Service Worker*) de la aplicación web progresiva (PWA, *Progressive Web App*).
- **`cliente/src/edicion.ts` (`:18-38`):** define una lista cerrada de licencias comerciales admitidas (`apache-2.0`, `apache 2.0`, `mit`, `bsd-3-clause`, `cc by 4.0`, `cc-by-4.0`, `cc0`, `cc0-1.0`), rechaza cualquier licencia vacía, desconocida o con marcadores de no comercial (`\bnc\b|non-?commercial|no comercial`), y exporta `modeloAdmitido`.
- **`cliente/src/birdnet/ejecutor-tfjs.ts` y `ejecutor-ausente.ts`:** aislamiento limpio de la única dependencia con `new Worker(... 'trabajador.ts')`; en la edición comercial lanza `Error('esta edición no incluye el ejecutor de BirdNET V2.4')`.
- **`cliente/src/birdnet/trabajador.ts` y `trabajador-onnx.ts`:** protocolo RPC (*Remote Procedure Call*, llamada a procedimiento remoto) homogéneo (`cargar`, `analizar`, `lista`). V2.4 reconstruye la capa personalizada `MelSpecLayerSimple` sobre TFJS WebGL/CPU a `48 kHz` (`labels.json` + `model.json` + `mdata/model.json`). V3.0 ejecuta `modelo.onnx` en media precisión (`FP16`, coma flotante de 16 bits) y `geomodelo.onnx` (siempre en WASM, *WebAssembly*) con prioridad WebGPU → WASM de un hilo (`numThreads = 1`, `proxy = false`) sobre audio PCM (*Pulse-Code Modulation*, modulación por impulsos codificados) mono a `32 kHz` en ventanas de `3 s`.
- **`cliente/src/birdnet/logica.ts`:** `ventanear` corta sin solape en ventanas de `3 s` descartando colas `< 1 s` (`SIG_MINLEN`), `semanaBirdnet` divide cada mes en 4 semanas (`1–48`, `-1` para todo el año) y `analizar` separa aves silvestres (`taxon_silvestre`, máximo 5 hipótesis sobre umbral `0.25`, o la mejor si ninguna lo supera) de señales no silvestres (`taxon_domestico`, `antropofonia`, `geofonia`, `artefacto`).
- **`cliente/src/pantalla-modelos.tsx`:** muestra la tarjeta de descarga de BirdNET+ V3.0 mientras no haya un paquete `birdnet` completo con `pesos === 'V3.0'` (`:75-93`); para paquetes ya presentes en OPFS cuya licencia no admite uso comercial muestra la etiqueta de candado (`:117-119`); y en edición comercial explica la ausencia de modelo para hongos (`:273-279`). Observación de UX (*User Experience*, experiencia de usuario): `reanudables()` de `paquete.ts:259` no se consume en `pantalla-modelos.tsx`, de modo que una descarga interrumpida distinta de `birdnet-3.0.modelo` muestra el aviso «reanuda o borra» pero solo ofrece botón de borrado en la tarjeta (para reanudarla hay que volver a introducir su URL, *Uniform Resource Locator*, en el formulario).
- **`cliente/src/ficheros.ts`:** `traer()` envía `HEAD`, comprueba `comprobarHueco(total, escritos)` manteniendo `200 MiB` (`HOLGURA_MINIMA`), reanuda con `Range: bytes=${escritos}-` salvo cambio de `ETag` o respuesta distinta de `206`, y ante corte de flujo cierra el escritor (`flujo.close()`) para persistir lo ya descargado. Caso límite menor por lectura: si una descarga completase `escritos === total` bytes pero fallase en `terminar()` por cabecera corrupta (dejando `.parcial` y `.json`), un reintento posterior pediría `Range: bytes=${total}-` y recibiría HTTP `416`.
- **`cliente/src/modelos/paquete.ts:104-134` (`leerCabecera`):** valida magia `CDCMODEL`, longitud `uint32le`, JSON, `formato === 1`, `partes.length > 0` y `inicio + cuerpo === fichero.size`. Caso límite menor por lectura: si la cabecera fuese JSON `null` o un primitivo lanzaría `TypeError` antes que `ErrorPaquete`, y no valida que `p.desplazamiento >= 0` ni `p.bytes >= 0` en cada elemento de `partes`.

---

## Hallazgos detectados (no corregidos)

### G-D-01 · Gravedad media · `paqueteDe` usa ordenación lexicográfica para elegir la versión de pesos más alta (**Ejecutado**)
- **Archivo y línea:** `cliente/src/modelos/paquete.ts:195` (y mismo patrón en `cliente/src/imagen/index.ts:34`).
- **Causa:** `candidatos.sort((a, b) => (b.cabecera?.pesos ?? '').localeCompare(a.cabecera?.pesos ?? ''))` compara cadenas lexicográficamente. Al pasar a versiones de dos dígitos (`V10.0` frente a `V3.0`, o `V2.10` frente a `V2.4`), `'V3.0'.localeCompare('V10.0') > 0`, por lo que selecciona `V3.0` y descarta `V10.0`.
- **Reproducción mínima:** `cliente/src/gemini-modelos.test.ts`, prueba `HALLAZGO G-D-01` (marcada con `{ todo }`).
- **Corrección propuesta (para el coordinador):** comparar las versiones por segmentos numéricos (p. ej. `pesos.replace(/^V/i, '').split('.').map(Number)` o `localeCompare(..., undefined, { numeric: true })`).

### G-D-02 · Gravedad alta · `imagen/index.ts` expone BirdNET+ V3.0 (audio) y modelos no comerciales como modelos de imagen utilizables (**Ejecutado**)
- **Archivo y línea:** `cliente/src/imagen/index.ts:28-37` (especialmente `:32-34`).
- **Causa:** `modelosInstalados()` filtra paquetes por `p.cabecera.ejecutor !== 'onnx'` asumiendo que todo paquete ONNX (*Open Neural Network Exchange*) es un modelo de imagen. Sin embargo, BirdNET+ V3.0 (`datos/birdnet/empaquetar_v3.py:134`) también declara `ejecutor: "onnx"` (con `audio` y sin `entrada`). Como resultado:
  1. Si el usuario instala BirdNET+ V3.0, `PanelImagen` (`cliente/src/imagen/panel.tsx`) lo lista como modelo disponible para analizar fotografías, y al pulsarlo falla con `ErrorImagen: el paquete no trae la tabla de etiquetas`.
  2. Tampoco comprueba `modeloAdmitido(p.cabecera.licencia)` (al contrario que `paqueteDe` en `paquete.ts:193`), por lo que un modelo de imagen no comercial preexistente (como FungiTastic `CC BY-NC 4.0`) seguiría siendo utilizable en la edición comercial, incumpliendo el contrato de `cliente/src/edicion.ts:11-13`.
- **Reproducción mínima:** `cliente/src/gemini-modelos.test.ts`, prueba `HALLAZGO G-D-02` (marcada con `{ todo }`).
- **Corrección propuesta (para el coordinador):** en `modelosInstalados()`, exigir `Boolean(p.cabecera.entrada)` y `modeloAdmitido(p.cabecera.licencia)`, además de usar comparación numérica para `pesos`.

### G-D-03 · Gravedad baja · `terminar()` deja huérfano el fichero `.json` de reanudación al rechazar una descarga por licencia no comercial (**Ejecutado**)
- **Archivo y línea:** `cliente/src/modelos/paquete.ts:252`.
- **Causa:** en `terminar(dir, nombre)`, cuando `!modeloAdmitido(cabecera.licencia)`, el código llama a `await borrarFichero(dir, `${nombre}.parcial`)`. Pero `borrar()` de `cliente/src/ficheros.ts:126-130` espera el `nombre` base y añade los sufijos `""`, `".parcial"` y `".json"`. Al recibir `${nombre}.parcial`, elimina `${nombre}.parcial`, intenta borrar `${nombre}.parcial.parcial` y `${nombre}.parcial.json` (inexistentes) y deja huérfano en OPFS el fichero `${nombre}.json` con la URL y el `ETag` de la descarga rechazada.
- **Reproducción mínima:** `cliente/src/gemini-modelos.test.ts`, prueba `HALLAZGO G-D-03` (marcada con `{ todo }`).
- **Corrección propuesta (para el coordinador):** sustituir `borrarFichero(dir, `${nombre}.parcial`)` por `borrarFichero(dir, nombre)` en `cliente/src/modelos/paquete.ts:252`.

---

## Pendiente

Elementos que quedan pendientes exclusivamente por **falta de pesos reales en disco** dentro de `_wt\cuaderno-gemini` (y prohibición de descargar modelos reales o ejecutar `vite build` sobre `dist/` en esta tarea):

1. **Inferencia real en navegador de BirdNET+ V3.0 (`trabajador-onnx.ts`):** carga real de `modelo.onnx` (`68 MB`, `FP16`) y `geomodelo.onnx` (`7 MB`) con `onnxruntime-web` sobre WebGPU y respaldo WASM de un hilo, comprobación de la primera pasada de compilación sin valores no finitos (`NaN`/`Infinity`) y verificación de salida con audio real a `32 kHz` frente al trabajador Python / referencia oficial.
2. **Inferencia real en navegador de BirdNET V2.4 (`trabajador.ts`):** carga real de los 23 ficheros empaquetados en `.modelo` de `V2.4`, ejecución de la capa personalizada `MelSpecLayerSimple` sobre WebGL (y respaldo CPU) con audio real a `48 kHz`, y paridad numérica con `trabajadores/birdnet/trabajo.py`.
3. **Modelos reales de imagen (`PlantCLEF 2024` bajo `CC BY 4.0` y `FungiTastic` bajo `CC BY-NC 4.0`):** empaquetado con `datos/imagen/exportar.py`, importación/descarga real en OPFS con archivos de `100–400 MB` (incluyendo fragmentación de `copiar()` en trozos de `4 MiB`) e inferencia real ONNX en `FP32`/`FP16`/`INT8` (cuantización a enteros de 8 bits).
4. **Descarga real en teléfono / navegador de `birdnet-3.0.modelo` (`75 MB`) desde GitHub Pages:** prueba de extremo a extremo de reanudación HTTP `206` tras pérdida real de cobertura y verificación de que el trabajador de servicio PWA no precachea ni intercepta indebidamente el `.modelo`.
5. **Empaquetado real de producción con `VITE_EDICION=comercial` (`vite build`):** verificación sobre el `dist/` generado de la ausencia total de `trabajador.ts` y `@tensorflow/tfjs` en los activos finales (no ejecutado para no escribir en `dist/` compartido).

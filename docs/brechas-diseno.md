# Diferencias con el diseño y con el uso de décadas

20 de diciembre de 2026. Evaluación, no plan cerrado. Comparada con
`cuaderno-diseno/ESPECIFICACION.md` y con el objetivo: décadas de registros, teléfono y
ordenador como experiencias complementarias. Método: búsquedas dirigidas en `cliente/src`
(inventario hecho por una instancia más económica; las dos afirmaciones de más peso,
comprobadas a mano). Todo es **comprobado por lectura**: nada de esto se ha medido en pantalla.

## Lo que hay

- Captura sin cobertura, varias fotos y notas por observación, miniatura y original a demanda.
- Precisión (±m) y hora en el detalle. Hipótesis y determinación aceptada se distinguen.
- Series por taxón (1 mes a 5 años, por mes del año) y mapa.
- Copia ZIP completa desde la aplicación; Darwin Core solo desde Python (`nucleo/exportar`).
- Controles de 52 px de alto en general (`--toque`), alguno de 44 o 40 px.

## Lo que falta, por valor para el objetivo

| # | Hueco | Tamaño | Por qué importa |
|---|---|---|---|
| 1 | **Consulta del registro**: búsqueda de texto en notas, lugares y especies; filtros por fecha, taxón, lugar y sensibilidad; salidas agrupadas por año | M-L | Hoy la lista de salidas es plana y se pinta entera (`aplicacion.tsx`, `pasadas.map`). Con diez años no se encuentra nada |
| 2 | **Exportación abierta desde la aplicación**: Darwin Core y CSV (y GPX de recorridos) | M | Es el seguro contra el proveedor y contra la propia aplicación. Hoy exige Python |
| 3 | **Escritorio**: ninguna regla por ancho de pantalla; `main` a 34 rem; hojas a pantalla completa | M-L | Es donde Elisa compara la foto con la guía |
| 4 | **Fotos**: quitar o desvincular una foto, ordenar, bajar el original, elegir varias a la vez, ampliar | M | El motor ya sabe retirar un medio (`desadjuntarMedio`); falta la pantalla |
| 5 | **Comparar** dos observaciones o una foto con la ficha, lado a lado | M | Depende del 3 |
| 6 | Especificación: «✓ Guardado en el teléfono», variante `.sol`, botón de registro de 72 px, barra del pulgar de 76 px, copia y restauración en el pie del detalle | S cada uno | La especificación los deja pendientes de decisión de Pablo |

## Propuesta de orden

1. «✓ Guardado en el teléfono» y la copia en el pie del detalle (S): son seguridad del dato.
2. Exportación Darwin Core y CSV desde la aplicación (M), reutilizando el formato del núcleo.
3. Consulta: búsqueda y filtros sobre la proyección local (M-L). No necesita servidor.
4. Escritorio a dos columnas a partir de 1.024 px, y después comparar (M-L).
5. Gestión de fotos (M).

Ninguno toca el registro ni la sincronización: son pantallas sobre la proyección.

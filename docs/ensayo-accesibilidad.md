# Accesibilidad: hallazgos de Gemini (E) y su corrección (21-12-2026)

La auditoría de partida es `relevo-gemini/E-accesibilidad.md` (medidas en
`relevo-gemini/capturas-e/medidas-e.json`, versión 26f750d). La repetición después de corregir está
en `docs/ensayo-accesibilidad-medidas.json`. Se midió con el mismo banco
(`pruebas-navegador/accesibilidad.mjs`): Edge headless y DOM real, en cinco condiciones:
390 px, texto al 200 %, zoom al 200 %, 1.280 px y modo oscuro.

Para repetirlo:

```
npm run desarrollo -- --host 127.0.0.1 --port 5181 --strictPort
node pruebas-navegador/accesibilidad.mjs
node pruebas-navegador/comparar-accesibilidad.cjs relevo-gemini/capturas-e/medidas-e.json <LAB>/capturas/medidas-e.json
```

## Resultado (ejecutado)

| Hallazgo | Antes | Después |
|---|---|---|
| G-E-01 desbordes y recortes al 200 % | Inicio +70 px, Series +43/+24 px, Observación +64 px; 20 controles recortados | 0 px y 0 recortados en las ocho pantallas |
| G-E-02 foco y Escape en hojas | el foco salía de la hoja; Escape no cerraba | sin fugas en ocho pantallas; Escape cierra y, con algo sin guardar, pregunta antes |
| G-E-03 GPS denegado | solo se recuperaba recargando | botón «Reintentar»; al conceder el permiso la posición llega sin recargar (`±8 m`) |
| G-E-04 botones sin estilo | `principal` (clase inexistente) | `primario` |
| G-E-05 controles < 48 px | 18 en Observación, 10 en Series | 0 en Observación y 1 en Series. Quedan los enlaces dentro de texto del alta y del inicio |
| G-E-06 icono «+» casi invisible | contraste ~1,07:1 | el icono toma el color del texto del botón |
| G-E-07 avisos no anunciados | sin rol | `role="alert"` si algo sale mal, `status` en el resto |

Errores de consola y excepciones: 0 antes y 0 después.

## Pendiente

- **G-E-08**: variante de alto contraste al sol (`.sol`), texto «Grabando» y animaciones
  reducidas. La variante `.sol` es una decisión de diseño abierta en la especificación.
- **G-E-09** (títulos `h1` en las hojas) y **G-E-10** (estilo de foco propio y enlace a la
  política de datos), de gravedad baja.
- Lector de pantalla real (NVDA, TalkBack) y teléfono físico: no ensayados.

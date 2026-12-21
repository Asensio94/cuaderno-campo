# Aplicación Android

Una **actividad web de confianza** (Trusted Web Activity): una aplicación Android pequeña que abre
la aplicación publicada (`https://asensio94.github.io/cuaderno-campo/`) a pantalla completa, con el
motor de Chrome. No lleva código propio del cuaderno: se actualiza sola cada vez que se publica la
web, y comparte el almacén con Chrome, así que ve el mismo cuaderno que ya tengas abierto allí.

## Cómo se construye

No hace falta Android Studio. `.github/workflows/android.yml` la construye en GitHub Actions al
tocar `android/` y deja el `.apk` como artefacto; en `principal`, con la clave de firma, lo publica
en la versión **app-android** del repositorio, desde donde se descarga en el teléfono.

## Firma y verificación del dominio

Para que Android quite la barra de direcciones tienen que cuadrar dos cosas:

1. el `.apk` firmado con la clave del proyecto (secretos `ANDROID_FIRMA_ALMACEN_B64`,
   `ANDROID_FIRMA_CLAVE` y `ANDROID_FIRMA_ALIAS`);
2. `https://asensio94.github.io/.well-known/assetlinks.json`, en la raíz del dominio, con la huella
   SHA-256 de esa clave. Vive en el repositorio `Asensio94/asensio94.github.io`.

Sin la clave se firma con la de depuración: se instala y funciona, pero con barra de direcciones.

**La clave no se puede perder ni cambiar**: un `.apk` firmado con otra no actualiza la aplicación
instalada (hay que desinstalar e instalar; los datos del cuaderno siguen en Chrome).

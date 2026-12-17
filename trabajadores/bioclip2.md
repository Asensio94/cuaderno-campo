# Identificación fotográfica experimental con BioCLIP 2

Desde la raíz del proyecto, en PowerShell con Python 3.12:

```powershell
python -m venv trabajadores/bioclip2-env/.venv
$py = "trabajadores/bioclip2-env/.venv/Scripts/python.exe"
& $py -m trabajadores.bioclip2 pendientes copia.zip
& $py -m pip install pybioclip==2.1.6
& $py -m trabajadores.bioclip2 identificar copia.zip
```

La primera inferencia descarga los pesos y los vectores de TreeOfLife-200M.
Reserva varios GB de disco y memoria. Las fotos se procesan en CPU, incluidas las retenidas.
Para trabajar desconectado tras la descarga, prueba con `$env:HF_HUB_OFFLINE="1"`.
La orden pendientes funciona sin instalar el modelo.

Usa un ZIP reciente de un único cuaderno. Revisa las propuestas antes de importar el
bioclip2.jsonl indicado mediante Restaurar… en el teléfono. Conserva el directorio
~/.cuaderno-bioclip2 (configurable con --estado), que contiene el registro privado con GPS,
la identidad del trabajador y su historial acumulado. Los medios se extraen temporalmente.
Usa un estado distinto para pruebas. No ejecutes dos procesos sobre el mismo estado.

El primer candidato global decide si se propone algo. Aves y plantas llegan a especie,
hongos a género, insectos a género o familia por debajo de 0,5. Si el primero queda fuera
o falta el nombre permitido, se omite la foto y sigue pendiente. Se recortan también las
alternativas y se conserva la mejor puntuación de cada nombre entre las cinco primeras.
La puntuación original corresponde a una especie, sin calibrar. No expresa la probabilidad
del género o familia. No se asigna una clave GBIF ni se acepta una determinación.

## Validación antes de adoptar el modelo

Las pruebas de integración simulan la inferencia. Con una copia de ensayo, contrasta fotos
etiquetadas de ambas regiones, incluyendo sujetos lejanos, imágenes ambiguas y controles
sin organismo. Separa por grupo y registra aciertos al rango permitido, presencia entre
las cinco alternativas, omisiones, falsos positivos en controles, memoria y tiempo en frío
y en caliente. Compara las mismas fotos con PlantCLEF y FungiTastic donde corresponda.
BirdNET sigue cubriendo audio.

[Modelo y licencia MIT](https://huggingface.co/imageomics/bioclip-2) ·
[pybioclip](https://imageomics.org/pybioclip/)

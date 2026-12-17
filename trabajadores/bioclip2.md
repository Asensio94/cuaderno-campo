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

## Ensayo reproducible

Con el entorno anterior, en PowerShell:

```powershell
& $py -m trabajadores.ensayo_bioclip2 --ejemplos
& $py -m trabajadores.ensayo_bioclip2 --csv muestra.csv > resultados.csv
```

La primera orden usa fotos públicas de Wikimedia Commons y registra URL y SHA-256.
La segunda lee un CSV UTF-8. Las rutas relativas parten de la carpeta del CSV.
Ejemplo de formato:

```csv
foto,grupo,especie,familia
pas/01.jpg,aves,Erithacus rubecula,Muscicapidae
pas/02.jpg,plantas,Bellis perennis,Asteraceae
idf/03.jpg,hongos,Boletus edulis,Boletaceae
idf/04.jpg,insectos,Coccinella septempunctata,Coccinellidae
idf/05.jpg,control,,
```

Usa fotos de un solo sujeto con identificación independiente y reserva «control» para
escenas sin ninguno de los cuatro grupos. Revisa los sinónimos científicos antes de
contar errores. «Alternativa» significa que el nombre esperado está entre los demás
candidatos al mismo rango. Una omisión cuenta como fallo en una foto etiquetada.
Separa los resultados por rango para no equiparar acertar la familia con acertar la especie.
Los controles permiten detectar propuestas espurias. La salida contiene las rutas locales.

En la rama experimental, tras restaurar el JSONL en el teléfono, abre la observación y
pulsa **Revisar propuesta** para ver la versión del modelo y las alternativas disponibles.
La importación conserva las hipótesis pendientes de revisión.

### Primera ejecución en CPU

[Registro de GitHub Actions](https://github.com/Asensio94/cuaderno-campo/actions/runs/50077687874).
Carga inicial con descargas incluida en el tiempo de arranque del modelo (22,95 s).
Mediana de inferencia de las nueve imágenes: 1,027 s. Aciertos en primera posición:
aves 2/2 y plantas 1/2 a especie, hongos 2/2 e insectos 2/2 a género.
Bellis perennis apareció como alternativa a Bellis sylvestris. La aplicación omitió
el logotipo de la Torre Eiffel por quedar fuera del ámbito. No equivale a un ensayo
con paisajes. Las portadas pueden cambiar. Comprueba los hashes antes de comparar.
Estas imágenes públicas podrían estar representadas en el entrenamiento. No permiten
estimar la precisión en campo ni extrapolar la latencia al teléfono.

<details>
<summary>Resultados y fuentes originales en CSV</summary>

```csv
grupo,especie,rango,esperado,propuesta,score,resultado,segundos,sha256,fuente
aves,Erithacus rubecula,species,Erithacus rubecula,Erithacus rubecula,0.989934504032135,acierto,1.089,af56dd63e53dd77c60beb38c5725e6f28dc5ccc43d4f8f5824a7fc63c1769ca8,https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f3/Erithacus_rubecula_with_cocked_head.jpg/1280px-Erithacus_rubecula_with_cocked_head.jpg
aves,Turdus merula,species,Turdus merula,Turdus merula,0.9615170955657959,acierto,1.027,75533ce3265083bf3319e491088f2cfb005d96f2958a4f5b168e5b9d77ed5f83,https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a9/Common_Blackbird.jpg/1280px-Common_Blackbird.jpg
plantas,Bellis perennis,species,Bellis perennis,Bellis sylvestris,0.31864216923713684,alternativa,1.033,cd4aec1acdb0f32039bffe28bfa557a01ee5c8b9cfc504ddc9cdf8af3e84aaa7,https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4b/Bellis_perennis_sl1.jpg/1280px-Bellis_perennis_sl1.jpg
plantas,Digitalis purpurea,species,Digitalis purpurea,Digitalis purpurea,0.48425132036209106,acierto,1.065,b786cfbf3a44f268e7f43bc6a1dbcd3b4452b4e3736f1d93fdbd308845c18f85,https://thumb.wikimedia.org/wikipedia/commons/thumb/b/ba/Digitalis_purpurea_LC0101.jpg/960px-Digitalis_purpurea_LC0101.jpg
hongos,Amanita muscaria,genus,Amanita,Amanita,0.7072077393531799,acierto,1.016,df33b3e8972a11dab6a08039955d52d273b2885f5177dabbaf68479fee243d4b,https://thumb.wikimedia.org/wikipedia/commons/thumb/7/71/Amanita_muscaria_Aberystwyth_2023.jpg/1280px-Amanita_muscaria_Aberystwyth_2023.jpg
hongos,Boletus edulis,genus,Boletus,Boletus,0.8066959977149963,acierto,1.005,c1020f5a18827870f8534bdba9c14af9c1dc1b6ab220970134c5440a7d670b93,https://thumb.wikimedia.org/wikipedia/commons/thumb/3/34/Boletus_edulis_IT.jpg/960px-Boletus_edulis_IT.jpg
insectos,Aglais io,genus,Aglais,Aglais,0.9893937110900879,acierto,1.005,b57c906bd92a57a6826d446574f3bf6f61252154b431ee444acaa247635c001c,https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a6/Peacock_butterfly_%28Aglais_io%29_2.jpg/1280px-Peacock_butterfly_%28Aglais_io%29_2.jpg
insectos,Coccinella septempunctata,genus,Coccinella,Coccinella,0.8341848850250244,acierto,1.005,475f0691d0cefb06e57f95f528825f491302cffda44c2f35847bf1ce5a27499d,https://upload.wikimedia.org/wikipedia/commons/0/08/7-Spotted-Ladybug-Coccinella-septempunctata-sq1.jpg
control,,,,,,abstención correcta,1.037,da143ce647b1a708ffb2743a6b6a9b639383647138d5cbfecb00f3f233141a82,https://thumb.wikimedia.org/wikipedia/en/thumb/b/ba/Eiffel_Tower_logo.svg/960px-Eiffel_Tower_logo.svg.png
```
</details>

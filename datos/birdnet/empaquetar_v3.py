"""Empaqueta BirdNET+ V3.0 para el teléfono: el modelo de audio, el geomodelo y las etiquetas.

La fuente es la que el propio equipo de BirdNET prepara para correr en un móvil: el paquete
«BirdNET Live» (`BirdNET+_V3.0_Global_10K_BNL.zip`) del registro de Zenodo 24362980, versión
3.0.1 del 19 de noviembre de 2026. Trae dos ONNX en media precisión —el de audio (68 MB, 10.064
clases) y el geomodelo V3.0.5 (7 MB), que dice qué especies cabe esperar en un sitio y una
semana— y un CSV con las etiquetas en el orden de salida del modelo. Sin conversión: los mismos
bytes que publica BirdNET, comprobados contra las huellas que se fijan aquí.

El formato del `.modelo` es el de `empaquetar.py` (`CDCMODEL`, longitud, cabecera JSON, partes).
Partes: `modelo.onnx`, `geomodelo.onnx` y `labels.json`, la lista de etiquetas `Científico_Común`
en el orden de `ix`, la misma que escribe `emparejar.py` en `V3.0/etiquetas.tsv`.

A diferencia de V2.4, **los pesos de V3.0 van bajo Apache 2.0**: el paquete puede servirse con
la aplicación. El workflow de Pages lo genera en cada despliegue y lo deja en
`modelos/birdnet-3.0.modelo`, fuera de la precarga del trabajador de servicio; el teléfono lo
trae una vez desde la hoja de modelos. Sigue sin versionarse en Git: son 75 MB que se rehacen
desde Zenodo con este comando.

    python datos/birdnet/empaquetar_v3.py --descargar
    python datos/birdnet/empaquetar_v3.py --origen RUTA/BirdNET+_V3.0_Global_10K_BNL.zip --salida dist/modelos/birdnet-3.0.modelo

Solo biblioteca estándar: corre en el ordenador de casa y en el runner de GitHub sin entorno.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import struct
import sys
import urllib.request
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MAGIA = b"CDCMODEL"
FORMATO = 1

ZENODO = "https://zenodo.org/records/24362980/files/BirdNET+_V3.0_Global_10K_BNL.zip?download=1"
ZIP_SHA256 = "240911847d73d9ed36697779077f4520f6c69e9a37869f3771b5f5cfa342c560"
CARPETA = "BirdNET+_V3.0_Global_10K_BNL/"
AUDIO = "BirdNET+_V3.0_Global_10K_FP16_BNL.onnx"
GEO = "BirdNET+_Geomodel_V3.0.5_Global_10K_FP16_BNL.onnx"
ETIQUETAS = "BirdNET+_V3.0_Global_10K_Labels.csv"
# De SHA256SUMS del propio paquete: si Zenodo sirviera otros bytes, no se empaqueta nada.
HUELLAS = {
    AUDIO: "fa5611f56f8f84c0f36d6a40aed1e21e3abcf67340779dca084f4cccab8d1231",
    GEO: "86a074fe542207e10a01bc073265dbf6338c8da04d31682c7821874430e0678e",
    ETIQUETAS: "ea7bda5fc9c0cba7c2869b27317b77bca1e43d480c9e4e8cc0b94705d4001c98",
}

PESOS = "V3.0"
CLASES = 10064
LICENCIA = "Apache-2.0"
ATRIBUCION = (
    "BirdNET+ V3.0 (Zenodo 24362980, v3.0.1), K. Lisa Yang Center for Conservation Bioacoustics, "
    "Cornell Lab of Ornithology / Chemnitz University of Technology"
)
CITA = (
    "Kahl, S., Börner, A., Mauermann, M., et al. (2026). BirdNET+ V3.0 model files, "
    "version 3.0.1. Zenodo. https://doi.org/10.5281/zenodo.24362980"
)


def descargar(destino: Path) -> Path:
    """Trae el zip de Zenodo si no está ya, y lo comprueba entero."""
    if destino.exists() and _sha256(destino.read_bytes()) == ZIP_SHA256:
        return destino
    destino.parent.mkdir(parents=True, exist_ok=True)
    provisional = destino.with_suffix(".parcial")
    with urllib.request.urlopen(ZENODO, timeout=120) as r, provisional.open("wb") as f:
        while trozo := r.read(1 << 20):
            f.write(trozo)
    if _sha256(provisional.read_bytes()) != ZIP_SHA256:
        raise SystemExit("el zip de Zenodo no tiene la huella esperada; no se empaqueta")
    provisional.replace(destino)
    return destino


def _sha256(datos: bytes) -> str:
    return hashlib.sha256(datos).hexdigest()


def leer_zip(origen: Path) -> dict[str, bytes]:
    with zipfile.ZipFile(origen) as z:
        ficheros = {nombre: z.read(CARPETA + nombre) for nombre in HUELLAS}
    for nombre, datos in ficheros.items():
        if _sha256(datos) != HUELLAS[nombre]:
            raise SystemExit(f"{nombre} no tiene la huella de SHA256SUMS; no se empaqueta")
    return ficheros


def etiquetas_de(csv_bytes: bytes) -> list[str]:
    filas = list(csv.DictReader(io.StringIO(csv_bytes.decode("utf-8"))))
    if [int(f["ix"]) for f in filas] != list(range(len(filas))):
        raise SystemExit("el CSV de etiquetas no viene en el orden de salida del modelo")
    etiquetas = [f"{f['scientific_name']}_{f['common_name']}" for f in filas]
    if len(etiquetas) != CLASES:
        raise SystemExit(f"se esperaban {CLASES} etiquetas y hay {len(etiquetas)}")
    # El geomodelo se indexa con `geo_ix`, que en este paquete coincide con `ix` para cada
    # especie; el cliente cuenta con ello. Si una versión futura lo cambia, que falle aquí.
    for f in filas:
        if f["geo_ix"] and int(f["geo_ix"]) != int(f["ix"]):
            raise SystemExit(f"geo_ix distinto de ix en {f['scientific_name']}")
    return etiquetas


def empaquetar(origen: Path, salida: Path) -> dict:
    ficheros = leer_zip(origen)
    etiquetas = etiquetas_de(ficheros[ETIQUETAS])
    labels = json.dumps(etiquetas, ensure_ascii=False).encode("utf-8")
    partes = [("modelo.onnx", ficheros[AUDIO]), ("geomodelo.onnx", ficheros[GEO]), ("labels.json", labels)]

    indice = []
    desplazamiento = 0
    for nombre, datos in partes:
        indice.append({"nombre": nombre, "desplazamiento": desplazamiento, "bytes": len(datos)})
        desplazamiento += len(datos)

    cabecera = {
        "formato": FORMATO,
        "modelo": "birdnet",
        "pesos": PESOS,
        "etiquetas": len(etiquetas),
        "conMetadatos": True,
        "licencia": LICENCIA,
        "atribucion": ATRIBUCION,
        "titulo": "BirdNET+ V3.0",
        "cita": CITA,
        "ejecutor": "onnx",
        "arquitectura": "EfficientNetV2-S, espectrograma en el grafo (BirdNET Live, BNL)",
        "cuantizacion": "fp16",
        "audio": {"hz": 32000, "segundosVentana": 3},
        "geomodelo": "BirdNET+ Geomodel V3.0.5",
        "partes": indice,
    }
    cabecera_bytes = json.dumps(cabecera, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

    salida.parent.mkdir(parents=True, exist_ok=True)
    resumen = hashlib.sha256()
    provisional = salida.with_suffix(salida.suffix + ".parcial")
    with provisional.open("wb") as f:
        f.write(MAGIA)
        f.write(struct.pack("<I", len(cabecera_bytes)))
        f.write(cabecera_bytes)
        for _, datos in partes:
            f.write(datos)
            resumen.update(datos)
    provisional.replace(salida)
    return {"salida": str(salida), "bytes": salida.stat().st_size, "sha256": resumen.hexdigest(), **cabecera}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--origen", type=Path, default=None, help="el zip BirdNET+_V3.0_Global_10K_BNL.zip")
    p.add_argument("--descargar", action="store_true", help="traerlo de Zenodo (se guarda junto a la salida)")
    p.add_argument("--salida", type=Path, default=RAIZ / "datos" / "birdnet" / "V3.0" / "birdnet-3.0.modelo")
    args = p.parse_args(argv)

    origen = args.origen
    if args.descargar:
        origen = descargar(origen or (RAIZ / "datos" / "birdnet" / "V3.0" / "BirdNET+_V3.0_Global_10K_BNL.zip"))
    if origen is None:
        print("pasa --origen con el zip de BirdNET Live o --descargar", file=sys.stderr)
        return 2
    informe = empaquetar(origen, args.salida)
    partes = informe.pop("partes")
    print(json.dumps(informe, ensure_ascii=False, indent=2))
    print(f"{len(partes)} partes, {informe['bytes'] / 1e6:.1f} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""BioCLIP 2 local. Véase trabajadores/bioclip2.md."""
import argparse
import hashlib
import math
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from trabajadores.plantnet.trabajo import sucesos_del_dispositivo

from nucleo.registro.almacen import Almacen
from nucleo.registro.copia import a_jsonl, leer_copia, restaurar
from trabajadores.plantnet.politica import HONGO, INSECTO, techo

AUTOR = "BioCLIP 2"
VERSION = "imageomics/bioclip-2 / TreeOfLife-200M / pybioclip 2.1.6"


def clasificador():
    from importlib.metadata import version

    if version("pybioclip") != "2.1.6":
        raise RuntimeError("Instala pybioclip==2.1.6")
    from bioclip import Rank
    from bioclip.predict import TreeOfLifeClassifier
    from PIL import Image, ImageOps

    modelo = TreeOfLifeClassifier(device="cpu")
    if modelo.model_str.split(":")[-1] != "imageomics/bioclip-2":
        raise RuntimeError(f"Modelo inesperado: {modelo.model_str}")

    def predecir(ruta):
        with Image.open(ruta) as original:
            foto = ImageOps.exif_transpose(original).convert("RGB")
            foto.info.clear()
            return modelo.predict([foto], Rank.SPECIES, k=5)

    return predecir


def candidato(fila):
    reino, clase = fila.get("kingdom"), fila.get("class")
    valor = float(fila["score"])
    if not math.isfinite(valor) or not 0 <= valor <= 1:
        return None
    if reino == "Fungi":
        rango = techo(HONGO, valor)
    elif reino == "Animalia" and clase == "Insecta":
        rango = techo(INSECTO, valor)
    elif reino == "Plantae" or (reino == "Animalia" and clase == "Aves"):
        rango = "species"
    else:
        return None
    nombre = (fila.get(rango) or "").strip()
    if not nombre or nombre.lower() in {"unknown", "unclassified", "nan"}:
        return None
    return nombre, rango, valor


def analizar(almacen, medios, cuaderno, dispositivo, predecir=None, listar=False):
    ids = {o["dwc:occurrenceID"] for o in almacen.filas("proy_ocurrencia")
           if o.get("cdc:cuadernoID") == cuaderno and not o.get("cdc:retractada")}
    vistas = set()
    for i in almacen.filas("proy_identificacion"):
        if i.get("dwc:identificationVerificationStatus") == "accepted":
            ids.discard(i["dwc:occurrenceID"])
        if i.get("dwc:identifiedBy") == AUTOR:
            vistas.add(i.get("cdc:medioID"))

    escritor = almacen.escritor(cuaderno, dispositivo)
    lote = []
    for m in almacen.filas("proy_medio"):
        medio = m["cdc:medioID"]
        if (m.get("dc:type") != "StillImage" or m.get("cdc:desadjuntado")
                or m.get("dwc:occurrenceID") not in ids or medio in vistas):
            continue
        ruta = medios / m["cdc:hashSha256"]
        if not ruta.is_file():
            print(medio, "sin fichero")
            continue
        if listar:
            print(medio, "pendiente")
            continue
        if predecir is None:
            predecir = clasificador()
        try:
            filas = predecir(ruta)
        except OSError as error:
            print(medio, "no se pudo leer", error)
            continue
        # No promover el segundo si el primero queda fuera del ámbito.
        mejor = candidato(filas[0]) if filas else None
        if not mejor:
            print(medio, "sin propuesta")
            continue
        nombre, rango, valor = mejor
        top = {}
        for fila in filas[:5]:
            c = candidato(fila)
            if c:
                top.setdefault(c[0], round(c[2], 4))
        print(medio, nombre, rango, valor)
        lote.append(escritor.escribir("identificacion.propuesta", escritor.nuevo_id(), {
            "dwc:occurrenceID": m["dwc:occurrenceID"],
            "cdc:medioID": medio,
            "dwc:verbatimIdentification": nombre,
            "dwc:identifiedBy": AUTOR,
            "cdc:modeloVersion": VERSION,
            "cdc:confianza": round(valor, 4),
            "cdc:topK": [{"etiqueta": n, "confianza": v} for n, v in top.items()],
            "dwc:dateIdentified": datetime.now().astimezone().isoformat(timespec="seconds"),
            "dwc:identificationRemarks": (
                f"Rango propuesto: {rango}. Puntuación de la especie original: {valor}. "
                "Sin calibrar ni sumar por género o familia. Revisar antes de aceptar."
            ),
        }))
    if lote:
        almacen.anadir(lote)
    return lote


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("orden", choices=["pendientes", "identificar"])
    p.add_argument("copia", type=Path)
    p.add_argument("--estado", type=Path, default=Path.home() / ".cuaderno-bioclip2")
    args = p.parse_args(argv)
    with leer_copia(args.copia) as copia, TemporaryDirectory() as tmp:
        if not copia.manifiesto or not copia.manifiesto.cuaderno_id:
            p.error("Se necesita un ZIP de un solo cuaderno")
        cid = copia.manifiesto.cuaderno_id
        base = args.estado / hashlib.sha256(cid.encode()).hexdigest()
        base.mkdir(parents=True, exist_ok=True)
        identidad = base / "dispositivo.txt"
        if not identidad.exists():
            identidad.write_text("bioclip2-" + uuid4().hex, encoding="ascii")
        dispositivo = identidad.read_text(encoding="ascii").strip()
        a = Almacen.abrir(base / "registro.sqlite")
        try:
            restaurar(copia, a, Path(tmp))
            analizar(a, Path(tmp), cid, dispositivo, listar=args.orden == "pendientes")
            if args.orden == "identificar":
                salida = base / "bioclip2.jsonl"
                propios = sucesos_del_dispositivo(a, dispositivo)
                temporal = salida.with_suffix(".tmp")
                temporal.write_text(a_jsonl(propios), encoding="utf-8", newline="\n")
                temporal.replace(salida)
                print(len(propios), "propuestas acumuladas en", salida)
        finally:
            a.cerrar()


if __name__ == "__main__":
    main()

"""Ensayo local con CSV propio o imágenes públicas de referencia."""
import argparse
import csv
import hashlib
import re
import sys
import time
from html import unescape
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import quote, unquote
from urllib.request import Request, urlopen

from trabajadores.bioclip2 import candidato, clasificador

# Artículo de Wikipedia, grupo, especie y familia (para el techo de insectos).
EJEMPLOS = [
    ("European_robin", "aves", "Erithacus rubecula", "Muscicapidae"),
    ("Common_blackbird", "aves", "Turdus merula", "Turdidae"),
    ("Bellis_perennis", "plantas", "Bellis perennis", "Asteraceae"),
    ("Digitalis_purpurea", "plantas", "Digitalis purpurea", "Plantaginaceae"),
    ("Amanita_muscaria", "hongos", "Amanita muscaria", "Amanitaceae"),
    ("Boletus_edulis", "hongos", "Boletus edulis", "Boletaceae"),
    ("Aglais_io", "insectos", "Aglais io", "Nymphalidae"),
    ("Coccinella_septempunctata", "insectos", "Coccinella septempunctata", "Coccinellidae"),
    ("Eiffel_Tower", "control", "", ""),
]


def descargar(url):
    peticion = Request(url, headers={
        "User-Agent": "CuadernoCampo/1.0 (https://github.com/Asensio94/cuaderno-campo)"
    })
    with urlopen(peticion, timeout=30) as respuesta:
        return respuesta.read(12_000_000)


def ejemplos(base):
    for pagina, grupo, especie, familia in EJEMPLOS:
        try:
            html = descargar("https://en.wikipedia.org/wiki/" + pagina).decode()
            enlaces = re.findall(r'href="(?:/wiki/|\./)File:([^"#?]+\.(?:jpe?g|png))"', html, re.I)
            for enlace in enlaces:
                nombre = unquote(unescape(enlace)).replace(" ", "_")
                if re.search(r'(?:icon|logo|flag_of|\.svg|_map\.|_range\.)', nombre, re.I):
                    continue
                clave = hashlib.md5(nombre.encode(), usedforsecurity=False).hexdigest()
                url = ("https://upload.wikimedia.org/wikipedia/commons/"
                       f"{clave[0]}/{clave[:2]}/{quote(nombre)}")
                print(pagina, url, file=sys.stderr)
                ruta = base / pagina
                ruta.write_bytes(descargar(url))
                yield ruta, grupo, especie, familia, url
                break
            else:
                raise ValueError("sin fotografía")
        except (OSError, ValueError) as error:
            print(pagina, error, file=sys.stderr)
        time.sleep(1)


def evaluar(filas, grupo, especie, familia):
    mejor = candidato(filas[0]) if filas else None
    if grupo == "control":
        return ("falso positivo" if mejor else "abstención correcta", "", "")
    if not mejor:
        return "omisión", "", ""
    nombre, rango, _ = mejor
    esperado = {"species": especie, "genus": especie.split()[0], "family": familia}[rango]
    if not esperado:
        raise ValueError("Falta la etiqueta de referencia")
    top = [candidato(f) for f in filas[:5]]
    resultado = ("acierto" if nombre == esperado else
                 "alternativa" if any(c and c[:2] == (esperado, rango) for c in top)
                 else "error")
    return resultado, rango, esperado


def propias(csv_path):
    with csv_path.open(encoding="utf-8-sig", newline="") as archivo:
        for fila in csv.DictReader(archivo):
            yield (csv_path.parent / fila["foto"], fila["grupo"], fila["especie"],
                   fila["familia"], fila["foto"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    opciones = parser.add_mutually_exclusive_group(required=True)
    opciones.add_argument("--ejemplos", action="store_true")
    opciones.add_argument("--csv", type=Path)
    args = parser.parse_args()
    with TemporaryDirectory() as tmp:
        casos = list(ejemplos(Path(tmp)) if args.ejemplos else propias(args.csv))
        if not casos:
            raise SystemExit("Sin imágenes disponibles")
        inicio = time.perf_counter()
        predecir = clasificador()
        print("Carga (s)", round(time.perf_counter() - inicio, 2), file=sys.stderr)
        salida = csv.writer(sys.stdout)
        salida.writerow(["grupo", "especie", "rango", "esperado", "propuesta", "score",
                         "resultado", "segundos", "sha256", "fuente"])
        validos = 0
        for ruta, grupo, especie, familia, fuente in casos:
            inicio = time.perf_counter()
            try:
                filas = predecir(ruta)
            except OSError as error:
                print(fuente, error, file=sys.stderr)
                continue
            segundos = round(time.perf_counter() - inicio, 3)
            resultado, rango, esperado = evaluar(filas, grupo, especie, familia)
            c = candidato(filas[0]) if filas else None
            salida.writerow([grupo, especie, rango, esperado, c[0] if c else "",
                             c[2] if c else "", resultado, segundos,
                             hashlib.sha256(ruta.read_bytes()).hexdigest(), fuente])
            validos += 1
        if validos != (len(EJEMPLOS) if args.ejemplos else len(casos)):
            raise SystemExit(f"Ensayo incompleto: {validos} imágenes procesadas")


if __name__ == "__main__":
    main()

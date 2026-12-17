from nucleo.registro.copia import escribir_copia, de_jsonl
from pruebas.test_plantnet import cuaderno
from trabajadores import bioclip2 as b


def test_rangos():
    animal = dict(kingdom="Animalia", species="Turdus merula", score=0.8)
    assert b.candidato({**animal, "class": "Aves"})[0] == "Turdus merula"
    assert b.candidato(animal) is None
    assert b.candidato(dict(kingdom="Plantae", species="Quercus robur", score=.6))[1] == "species"
    insecto = {"class": "Insecta", "kingdom": "Animalia", "genus": "Apis", "family": "Apidae"}
    assert b.candidato(dict(insecto, score=.4))[0] == "Apidae"
    assert b.candidato(dict(insecto, score=.5))[0] == "Apis"
    assert b.candidato(dict(kingdom="Fungi", score=.8)) is None


def test_ida_y_vuelta(cuaderno, tmp_path, monkeypatch):
    a = cuaderno["almacen"]
    zip_ = tmp_path / "copia.zip"
    escribir_copia(zip_, a.todos(), cuaderno_id="cuaderno-pablo", dispositivo_id="movil-pablo",
                   medio=lambda h: (cuaderno["medios"] / h).read_bytes()
                   if (cuaderno["medios"] / h).exists() else None)
    llamadas = []

    def simular(ruta):
        llamadas.append(ruta.name)
        return [dict(kingdom="Fungi", genus="Amanita", species="Amanita muscaria", score=.7)]

    monkeypatch.setattr(b, "clasificador", lambda: simular)
    args = [str(zip_), "--estado", str(tmp_path / "estado")]
    b.main(["pendientes", *args])
    assert not llamadas
    b.main(["identificar", *args])
    b.main(["identificar", *args])
    assert len(llamadas) == 2
    texto = next(tmp_path.rglob("bioclip2.jsonl")).read_text(encoding="utf-8")
    assert "Amanita" in texto and "muscaria" not in texto
    lote = de_jsonl(texto)
    assert len(lote) == 2
    a.anadir(lote)
    a.anadir(lote)
    assert {i["cdc:medioID"] for i in a.filas("proy_identificacion")
            if i.get("dwc:identifiedBy") == b.AUTOR} == {cuaderno["foto"], cuaderno["retenida"]}

from trabajadores.ensayo_bioclip2 import evaluar, propias


def test_control_y_omision():
    ave = {"class": "Aves", "kingdom": "Animalia", "species": "Turdus merula", "score": .6}
    assert evaluar([ave], "control", "", "")[0] == "falso positivo"
    assert evaluar([], "control", "", "")[0] == "abstención correcta"
    assert evaluar([dict(ave, kingdom="Otro"), ave], "aves", "Turdus merula", "")[0] == "omisión"


def test_alternativas_y_techos():
    ave = {"class": "Aves", "kingdom": "Animalia", "species": "Turdus merula", "score": .6}
    filas = [ave, dict(ave, species="Erithacus rubecula", score=.2)]
    assert evaluar(filas, "aves", "Erithacus rubecula", "")[0] == "alternativa"
    assert evaluar(filas, "aves", "Turdus iliacus", "")[0] == "error"
    insecto = {"class": "Insecta", "kingdom": "Animalia", "genus": "Apis",
               "family": "Apidae", "score": .2}
    assert evaluar([insecto], "insectos", "Bombus terrestris", "Apidae") == (
        "acierto", "family", "Apidae")
    assert evaluar([dict(insecto, score=.8)], "insectos", "Bombus terrestris", "Apidae") == (
        "error", "genus", "Bombus")


def test_csv_local(tmp_path):
    ruta = tmp_path / "muestra.csv"
    ruta.write_text("foto,grupo,especie,familia\n1.jpg,hongos,Boletus edulis,Boletaceae\n")
    assert list(propias(ruta)) == [(tmp_path / "1.jpg", "hongos", "Boletus edulis",
                                    "Boletaceae", "1.jpg")]

import json
import shutil
import pathlib
import numpy as np
from huggingface_hub import hf_hub_download
import onnxruntime as ort
from PIL import Image, ImageOps
from urllib.request import urlopen, Request
from io import BytesIO

out = pathlib.Path("assets")
out.mkdir()
model = hf_hub_download("chichama/bioclip-2-onnx-int8", "bioclip2-image-int8.onnx",
                        revision="aedd6fb54160bdca757abb027993744604f55323")
shutil.copyfile(model, out / "bio.onnx")


def datos(ext):
    return hf_hub_download("imageomics/TreeOfLife-200M", "embeddings/txt_emb_species." + ext,
                           revision="5f2dc493b3dc0e544438a04038ab15faa646b749", repo_type="dataset")


x = np.load(datos("npy"), mmap_mode="r").T
assert x.shape == (867455, 768)
invalidos = []
with open(out / "vectores", "wb") as f:
    for start in range(0, len(x), 4096):
        bloque = x[start:start+4096].astype(np.float32)
        escala = abs(bloque).max(axis=1, keepdims=True)
        malos = (~np.isfinite(escala) | (escala == 0)).ravel()
        invalidos.extend((np.flatnonzero(malos) + start).tolist())
        bloque[malos] = 0
        escala[malos] = 1
        np.rint(bloque * (127 / escala)).clip(-127, 127).astype(np.int8).tofile(f)

print("Vectores omitidos:", len(invalidos))
assert len(invalidos) == 15487  # Revisión fija de TreeOfLife-200M
print("Ejemplos de columnas excluidas", invalidos[:5])
with open(datos("json")) as f:
    names = json.load(f)
assert len(names) == len(x)
with open(out / "nombres", "wb") as f, open(out / "indice", "wb") as idx:
    for tax, _ in names:
        reino, _, clase, _, familia, genero, especie = tax
        if reino == "Fungi":
            label = genero
        elif clase == "Insecta":
            label = familia
        elif reino == "Plantae" or clase == "Aves":
            label = (genero + " " + especie).strip() if genero else ""
        else:
            label = ""
        idx.write(f.tell().to_bytes(4, "big"))
        f.write(label.encode("utf8"))
    idx.write(f.tell().to_bytes(4, "big"))

session = ort.InferenceSession(model, providers=["CPUExecutionProvider"])
url = "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f3/Erithacus_rubecula_with_cocked_head.jpg/1280px-Erithacus_rubecula_with_cocked_head.jpg"
foto = Image.open(BytesIO(urlopen(Request(url, headers={"User-Agent": "CuadernoCampo/1.0 (github.com/Asensio94/cuaderno-campo)"}), timeout=30).read()))
a = np.asarray(ImageOps.fit(foto.convert("RGB"), (224, 224))) / 255.
a = (a - [.48145466,.4578275,.40821073]) / [.26862954,.26130258,.27577711]
v = session.run(None, {session.get_inputs()[0].name: a.transpose(2,0,1)[None].astype("f")})[0].reshape(768)
v.astype(">f4").tofile("prueba.bin")
print("Entrada", session.get_inputs()[0].name, "norma", np.linalg.norm(v))

"""Refaz esperados.json montando a coleção inventada dos testes com o montador Python do ro-sprites.

Uso: python -I -B painel/tests/gerar_esperados.py <pasta do ro-sprites>
Precisa de Node e Pillow. Os valores vêm só da regra em Python, nunca do montador do painel.
"""
import hashlib
import io
import json
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

from PIL import Image

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(Path(sys.argv[1]) / "tools" / "biblioteca"))
import composicao  # noqa: E402
import formato  # noqa: E402
import imf  # noqa: E402


def abrir(pacote, id_peca):
    p = json.loads(pacote.read(f"pecas/{id_peca}/peca.json"))
    imagens = [Image.open(io.BytesIO(pacote.read(i["arquivo"]))).convert("RGBA") for i in p["imagens"]]
    acoes = []
    for acao in p["acoes"]:
        quadros = []
        for mov in acao["movimentos"]:
            q = formato.Quadro(dict(c, rgba=tuple(c["rgba"])) for c in mov["clipes"])
            q.encaixes = tuple(formato.Encaixe(bytes.fromhex(e["prefixo"]), e["x"], e["y"], e["atributo"]) for e in mov["encaixes"])
            quadros.append(q)
        acoes.append((quadros, formato.TEMPO_PADRAO if acao["tempo"] is None else acao["tempo"]))
    ordem = None
    if p["imf"]:
        camadas = [[[imf.Quadro(*q) for q in a] for a in c] for c in p["imf"]["camadas"]]
        ordem = imf.IMF(1.01, 0, len(camadas) - 1, camadas)
    return (imagens, p["indexadas"], acoes), ordem


def main():
    with tempfile.TemporaryDirectory() as pasta:
        arquivo = Path(pasta) / "colecao.zip"
        saida = subprocess.run(["node", str(AQUI / "apoio" / "colecao.mjs"), str(arquivo)], check=True, capture_output=True)
        plano = json.loads(saida.stdout)
        casos = {}
        with zipfile.ZipFile(arquivo) as pacote:
            for nome, caso in plano["casos"].items():
                base, ordem = abrir(pacote, caso["base"])
                cabeca = abrir(pacote, caso["cabeca"])[0] if caso["cabeca"] else None
                chapeus = {next(v for v in composicao.VAGAS if v in ocupacao.split("+")): abrir(pacote, i)[0]
                           for i, ocupacao in caso["chapeus"]}
                linhas = casos[nome] = []
                for acao in plano["acoes"]:
                    for k, (im, origem, ms, m) in enumerate(composicao.montar(base, cabeca, chapeus, acao, ordem)):
                        desenho = [*origem, *im.size, hashlib.sha256(im.tobytes()).hexdigest()] if im else None
                        linhas.append([acao, k, m, ms, desenho])
    texto = ",\n".join(json.dumps(nome, ensure_ascii=False) + ": [\n" + ",\n".join(json.dumps(linha) for linha in linhas) + "\n]"
                       for nome, linhas in casos.items())
    (AQUI / "esperados.json").write_text('{"assinatura": "%s", "casos": {\n%s\n}}\n' % (plano["assinatura"], texto),
                                         encoding="utf-8", newline="\n")
    print({nome: len(linhas) for nome, linhas in casos.items()})


if __name__ == "__main__":
    main()

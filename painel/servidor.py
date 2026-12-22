"""Serve o painel só para este computador, em http://127.0.0.1:8766/, e abre o navegador.

A porta é fixa porque o navegador guarda os personagens salvos por endereço.
Entrega apenas os arquivos da página e nada recebe. Só usa a biblioteca padrão do Python.
"""
import http.client
import re
import socket
import subprocess
import sys
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORTA = 8766
ENDERECO = f"127.0.0.1:{PORTA}"
MARCA = "X-Painel-Musegotchi"
PUBLICOS = re.compile(r"/(?:index\.html|estilo\.css|pagina\.js|modulos/[a-z]+\.js)?")


class Pedido(SimpleHTTPRequestHandler):
    # O Windows pode trocar o tipo de .js pelo registro, e o navegador recusaria os módulos.
    extensions_map = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
                      ".js": "text/javascript; charset=utf-8", "": "application/octet-stream"}

    def send_head(self):
        # O filtro e a abertura do arquivo usam o mesmo texto, sem interpretar o pedido de duas formas.
        caminho = self.path.split("?", 1)[0]
        destino = self.headers.get("Host")
        if destino == f"localhost:{PORTA}":
            # Em outro nome o navegador mostraria uma lista vazia de personagens.
            self.send_response(302)
            self.send_header("Location", f"http://{ENDERECO}/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        if destino != ENDERECO or not PUBLICOS.fullmatch(caminho):
            self.send_error(404)
            return None
        self.path = "/index.html" if caminho == "/" else caminho
        return super().send_head()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(MARCA, "1")
        super().end_headers()

    def log_message(self, *_):
        pass


class Servidor(ThreadingHTTPServer):
    # A página pede todos os módulos de uma vez. Com a fila padrão, de 5, o Windows recusa parte deles.
    request_queue_size = 128
    # cuidado: no Windows a reutilização de endereço deixaria dois programas na mesma porta.
    allow_reuse_address = sys.platform != "win32"

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def painel_ja_aberto():
    conexao = http.client.HTTPConnection("127.0.0.1", PORTA, timeout=3)
    try:
        conexao.request("HEAD", "/")
        return conexao.getresponse().getheader(MARCA) == "1"
    except (OSError, http.client.HTTPException):
        return False
    finally:
        conexao.close()


def navegador_preferido():
    """Caminho do Chrome ou, na falta, do Edge, pelo registro do Windows. None em outros casos.

    Os personagens ficam em cada navegador, então o painel abre sempre no mesmo. Só estes dois
    lembram o último pacote.
    """
    if sys.platform != "win32":
        return None
    import winreg
    for programa in ("chrome.exe", "msedge.exe"):
        for raiz in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                caminho = winreg.QueryValue(raiz, rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{programa}")
            except OSError:
                continue
            if Path(caminho.strip('"')).is_file():
                return caminho.strip('"')
    return None


def abrir_pagina():
    endereco, navegador = f"http://{ENDERECO}/", navegador_preferido()
    if navegador:
        try:
            subprocess.Popen([navegador, endereco])
            return
        except OSError:
            pass
    print("Não encontrei o Chrome nem o Edge. Vou usar o navegador padrão, que pode não lembrar o último pacote.")
    webbrowser.open(endereco)


def main():
    abrir = "--sem-navegador" not in sys.argv[1:]
    try:
        servidor = Servidor(("127.0.0.1", PORTA), lambda *a: Pedido(*a, directory=Path(__file__).resolve().parent))
    except OSError:
        if painel_ja_aberto():
            print("O painel já está aberto em outra janela. Vou só mostrar a página de novo.")
            if abrir:
                abrir_pagina()
            return 0
        print(f"A porta {PORTA} está ocupada por outro programa, e o painel precisa dela.\n"
              "Feche o outro programa, ou reinicie o computador, e abra o painel de novo.\n"
              "Não mude a porta: os personagens salvos dependem deste endereço.")
        return 2
    with servidor:
        print(f"Painel do Musegotchi em http://{ENDERECO}/\n\nDeixe esta janela aberta enquanto usa o painel. "
              "Para encerrar, feche a janela.", flush=True)
        if abrir:
            abrir_pagina()
        try:
            servidor.serve_forever()
        except KeyboardInterrupt:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())

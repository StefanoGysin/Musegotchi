"""Serve o painel só para este computador, em http://127.0.0.1:8766/, e abre o navegador.

A porta é fixa porque o navegador guarda os personagens salvos por endereço.
Entrega apenas os arquivos da página e nada recebe. Só usa a biblioteca padrão do Python.
"""
import http.client
import re
import socket
import sys
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

PORTA = 8766
ENDERECO = f"127.0.0.1:{PORTA}"
MARCA = "X-Painel-Musegotchi"
PUBLICOS = re.compile(r"/(?:index\.html|estilo\.css|pagina\.js|modulos/[a-z]+\.js)?")


class Pedido(SimpleHTTPRequestHandler):
    # O Windows pode trocar o tipo de .js pelo registro, e o navegador recusaria os módulos.
    extensions_map = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
                      ".js": "text/javascript; charset=utf-8", "": "application/octet-stream"}

    def send_head(self):
        caminho = urlsplit(self.path).path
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
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(MARCA, "1")
        super().end_headers()

    def log_message(self, *_):
        pass


class Servidor(ThreadingHTTPServer):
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


def main():
    abrir = "--sem-navegador" not in sys.argv[1:]
    try:
        servidor = Servidor(("127.0.0.1", PORTA), lambda *a: Pedido(*a, directory=Path(__file__).resolve().parent))
    except OSError:
        if painel_ja_aberto():
            print("O painel já está aberto em outra janela. Vou só mostrar a página de novo.")
            if abrir:
                webbrowser.open(f"http://{ENDERECO}/")
            return 0
        print(f"A porta {PORTA} está ocupada por outro programa, e o painel precisa dela.\n"
              "Feche o outro programa, ou reinicie o computador, e abra o painel de novo.\n"
              "Não mude a porta: os personagens salvos dependem deste endereço.")
        return 2
    with servidor:
        print(f"Painel do Musegotchi em http://{ENDERECO}/\n\nDeixe esta janela aberta enquanto usa o painel. "
              "Para encerrar, feche a janela.", flush=True)
        if abrir:
            webbrowser.open(f"http://{ENDERECO}/")
        try:
            servidor.serve_forever()
        except KeyboardInterrupt:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())

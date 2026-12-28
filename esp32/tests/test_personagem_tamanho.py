"""O tamanho do personagem na tela da placa, contra a conta do painel, e um pedaço redesenhado contra a imagem inteira.

A lista de vectors/personagem é refeita com painel/tests/apoio/amostra.mjs.
"""
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from host_sanitizers import sanitizer_flags  # noqa: E402

TESTES = Path(__file__).resolve().parent
COMPONENTE = TESTES.parent / 'components/personagem'
CC = shlex.split(os.environ.get('CC', 'cc'))


class PersonagemTamanhoTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which(CC[0]), 'sem compilador C')
    def test_a_placa_e_o_painel_fazem_a_mesma_conta(self):
        with tempfile.TemporaryDirectory() as pasta:
            programa = Path(pasta) / 'personagem_tamanho'
            subprocess.run([*CC, '-std=c11', '-O1', '-g', '-Wall', '-Wextra', '-Werror', *sanitizer_flags('-fno-sanitize-recover=all'),
                            f'-I{COMPONENTE}', str(TESTES / 'personagem_tamanho_harness.c'), str(COMPONENTE / 'personagem_tamanho.c'),
                            str(COMPONENTE / 'personagem_formato.c'), '-o', str(programa)], check=True)
            saida = subprocess.run([str(programa), str(TESTES / 'vectors/personagem/tamanhos.txt')], capture_output=True, text=True,
                                   encoding='utf-8')
            self.assertEqual(saida.returncode, 0, saida.stdout + saida.stderr)
            self.assertIn('PASSOU', saida.stdout)


if __name__ == '__main__':
    unittest.main()

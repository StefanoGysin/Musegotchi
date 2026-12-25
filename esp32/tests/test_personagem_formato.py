"""O leitor do arquivo de personagem da placa, contra a amostra que o painel gera: inteira, cortada e trocada.

Os arquivos de vectors/personagem são de um personagem inventado, refeitos com painel/tests/apoio/amostra.mjs.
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
AMOSTRA = TESTES / 'vectors/personagem'
CC = shlex.split(os.environ.get('CC', 'cc'))


class PersonagemFormatoTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which(CC[0]), 'sem compilador C')
    def test_leitor_confere_tudo_antes_de_usar(self):
        with tempfile.TemporaryDirectory() as pasta:
            programa = Path(pasta) / 'personagem_formato'
            subprocess.run([*CC, '-std=c11', '-O1', '-g', '-Wall', '-Wextra', '-Werror', *sanitizer_flags('-fno-sanitize-recover=all'),
                            f'-I{COMPONENTE}', str(TESTES / 'personagem_formato_harness.c'), str(COMPONENTE / 'personagem_formato.c'),
                            '-o', str(programa)], check=True)
            saida = subprocess.run([str(programa), str(AMOSTRA / 'inventado.mgp'), str(AMOSTRA / 'inventado.txt')],
                                   capture_output=True, text=True, encoding='utf-8')
            self.assertEqual(saida.returncode, 0, saida.stdout + saida.stderr)
            self.assertIn('PASSOU', saida.stdout)


if __name__ == '__main__':
    unittest.main()

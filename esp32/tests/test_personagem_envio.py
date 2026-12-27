"""O envio de um personagem pelo cabo, contra uma flash de mentira: a ordem dos pedaços, a queda no meio e o lugar de cada um."""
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


class PersonagemEnvioTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which(CC[0]), 'sem compilador C')
    def test_envio_so_mexe_no_proprio_lugar(self):
        with tempfile.TemporaryDirectory() as pasta:
            programa = Path(pasta) / 'personagem_envio'
            subprocess.run([*CC, '-std=c11', '-O1', '-g', '-Wall', '-Wextra', '-Werror', *sanitizer_flags('-fno-sanitize-recover=all'),
                            f'-I{COMPONENTE}', str(TESTES / 'personagem_envio_harness.c'), str(COMPONENTE / 'personagem_envio.c'),
                            str(COMPONENTE / 'personagem_formato.c'), '-o', str(programa)], check=True)
            saida = subprocess.run([str(programa)], capture_output=True, text=True, encoding='utf-8')
            self.assertEqual(saida.returncode, 0, saida.stdout + saida.stderr)
            self.assertIn('PASSOU', saida.stdout)

    def test_os_comandos_so_existem_no_cabo(self):
        chamadas = [f.relative_to(TESTES.parent).as_posix() for pasta in ('components', 'main') for f in (TESTES.parent / pasta).rglob('*.c*')
                    if 'personagem_cabo(' in f.read_text(encoding='utf-8', errors='replace')]
        self.assertEqual(sorted(chamadas), ['components/muse/muse_input.c', 'components/personagem/personagem_cabo.c'])
        entrada = (TESTES.parent / 'components/muse/muse_input.c').read_text(encoding='utf-8')
        leitor = entrada[entrada.index('static void serial_task(void *arg)'):entrada.index('static bool safe_console_line(')]
        self.assertEqual(entrada.count('personagem_cabo('), 1)
        self.assertIn('personagem_cabo(line)', leitor)


if __name__ == '__main__':
    unittest.main()

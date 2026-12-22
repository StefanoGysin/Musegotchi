// O servidor local, numa porta livre do sistema para não disputar a do painel aberto. Precisa de Python.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import net from 'node:net';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const pasta = fileURLToPath(new URL('../', import.meta.url));
const python = [['py', '-3'], ['python3'], ['python']].find(([cmd, ...args]) =>
    spawnSync(cmd, [...args, '-c', 'import sys; sys.exit(sys.version_info < (3, 8))']).status === 0);
const opcoes = {skip: python ? false : 'Python 3.8 ou mais novo não encontrado'};

async function comServidor(usar) {
    const programa = `import sys; sys.path.insert(0, sys.argv[1]); import servidor
s = servidor.Servidor(("127.0.0.1", 0), lambda *a: servidor.Pedido(*a, directory=sys.argv[1]))
print(s.server_port, flush=True); s.serve_forever()`;
    const [cmd, ...args] = python;
    const p = spawn(cmd, [...args, '-B', '-c', programa, pasta], {stdio: ['ignore', 'pipe', 'inherit']});
    try {
        await usar(Number(await new Promise(r => p.stdout.once('data', r))));
    } finally {
        p.kill();
    }
}

const pedir = (porta, caminho, host = '127.0.0.1:8766') => new Promise(resolver => {
    const s = net.connect(porta, '127.0.0.1', () => s.write(`GET ${caminho} HTTP/1.0\r\nHost: ${host}\r\n\r\n`));
    let texto = '';
    s.on('data', d => { texto += d; });
    s.on('error', erro => resolver({codigo: erro.code}));
    s.on('close', () => resolver({codigo: Number(texto.split(' ')[1]), texto}));
});

test('atende várias abas abrindo ao mesmo tempo sem recusar conexão', opcoes, () => comServidor(async porta => {
    for (let volta = 0; volta < 5; volta++) {
        const codigos = (await Promise.all(Array.from({length: 60}, () => pedir(porta, '/modulos/palco.js')))).map(r => r.codigo);
        assert.deepEqual([...new Set(codigos)], [200]);
    }
}));

test('entrega só a página, só para o endereço do painel', opcoes, () => comServidor(async porta => {
    const pagina = await pedir(porta, '/');
    assert.equal(pagina.codigo, 200);
    assert.match(pagina.texto, /Content-Type: text\/html/i);
    assert.match((await pedir(porta, '/pagina.js')).texto, /Content-Type: text\/javascript/i);
    for (const caminho of ['/servidor.py', '/.gitignore', '/tests/esperados.json', '/modulos/', '/modulos/..%2fservidor.py', '/../CLAUDE.md'])
        assert.equal((await pedir(porta, caminho)).codigo, 404, caminho);
    assert.equal((await pedir(porta, '/', 'outro.exemplo')).codigo, 404);
    assert.match((await pedir(porta, '/', 'localhost:8766')).texto, /^HTTP\/1\.0 302 [\s\S]*Location: http:\/\/127\.0\.0\.1:8766\//);
}));

test('nenhum pedido lista pasta, nem com o endereço escrito de outro jeito', opcoes, () => comServidor(async porta => {
    const {readdir} = await import('node:fs/promises');
    const nomes = [...await readdir(new URL('.', import.meta.url)), 'colecao.mjs', 'conferir_referencias.mjs', 'montador.js'];
    for (const caminho of ['x://tests/', 'x://modulos/', 'x://ferramentas/', 'x://tests/apoio/', '//tests/', 'http://127.0.0.1:8766/tests/', '/?/tests/', '/#/tests/', '/modulos', '/tests']) {
        const {codigo, texto} = await pedir(porta, caminho);
        assert.deepEqual(nomes.filter(n => texto.includes(n)), [], caminho);
        assert.ok(codigo === 404 || (caminho === '/?/tests/' && codigo === 200), `${caminho} deu ${codigo}`);
    }
}));

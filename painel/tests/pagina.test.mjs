// Conferências estáticas da página: tudo local, tudo que o servidor entrega e todo elemento que o código procura.
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import test from 'node:test';
import {abrirAba} from './apoio/aba.mjs';

const pasta = new URL('../', import.meta.url);
const ler = nome => readFile(new URL(nome, pasta), 'utf8');
const modulos = (await readdir(new URL('modulos/', pasta))).map(n => 'modulos/' + n);

test('todo elemento procurado por id existe na página', async () => {
    const html = await ler('index.html'), js = await ler('pagina.js');
    const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
    const usados = [...js.matchAll(/\bel\('([^']+)'\)/g)].map(m => m[1]);
    assert.ok(usados.length > 20);
    assert.deepEqual(usados.filter(id => !ids.has(id)), []);
});

test('nenhum arquivo da página busca algo na internet', async () => {
    for (const nome of ['index.html', 'estilo.css', 'pagina.js', ...modulos])
        assert.doesNotMatch(await ler(nome), /https?:\/\/|\bimport\s*\(|innerHTML/, nome);
});

test('o servidor entrega todos os módulos', async () => {
    const [, regra] = /re\.compile\(r"(.+)"\)/.exec(await ler('servidor.py'));
    const publico = new RegExp(`^(?:${regra})$`);
    for (const nome of ['', 'index.html', 'estilo.css', 'pagina.js', ...modulos])
        assert.match('/' + nome, publico);
    for (const nome of ['servidor.py', '.gitignore', 'tests/pagina.test.mjs', 'modulos/../servidor.py'])
        assert.doesNotMatch('/' + nome, publico);
});

test('a coluna do palco nunca fica mais estreita que o menor chão', async () => {
    const a = await abrirAba(), chao = a.$('#chao');
    a.$('#moldura').clientWidth = 1;
    a.medir();
    const [, minima] = /main \{[^}]*grid-template-columns:\s*minmax\([^)]*\)\s*minmax\((\S+), 1fr\)/.exec(await ler('estilo.css'));
    // A seção tem 1.25rem de margem interna de cada lado e o lugar reservado da rolagem, de até 17 pixels.
    const cabe = parseFloat(minima) * 16 - 40 - 17;
    assert.ok(cabe >= parseFloat(chao.style.width), `cabem ${cabe} pixels, e o chão pede ${chao.style.width}`);
});

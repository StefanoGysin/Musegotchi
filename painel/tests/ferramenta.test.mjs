// A conferência das referências, com arquivos montados aqui: só vale como verificação com os dois personagens inteiros.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {abrirPacote} from '../modulos/pacote.js';
import {montar} from '../modulos/montador.js';
import {linhaAntiga} from '../ferramentas/regra_antiga.mjs';
import {criarPacote} from './apoio/colecao.mjs';
import {sha} from './apoio/arquivos.mjs';

const ferramenta = fileURLToPath(new URL('../ferramentas/conferir_referencias.mjs', import.meta.url));

async function comReferencias(casos, usar) {
    const pasta = await mkdtemp(join(tmpdir(), 'painel-'));
    try {
        const blob = criarPacote(), pacote = await abrirPacote(blob);
        await writeFile(join(pasta, 'p.zip'), Buffer.from(await blob.arrayBuffer()));
        const personagem = {base: await pacote.peca('9001'), cabeca: await pacote.peca('9002'), chapeus: {alto: await pacote.peca('9003')}};
        const linhas = personagem.base.acoes.flatMap((_, j) => [...montar(personagem, j, null, 25, linhaAntiga)].map((q, k) =>
            [j, j >> 3, j % 8, k, q.movimento, q.duracao, ...q.origem, q.imagem.w, q.imagem.h, Number(q.invertido), sha(q.imagem.px)].join()));
        for (const [caso, mudar = l => l] of casos) {
            await writeFile(join(pasta, `${caso}-pecas.csv`), 'caso,id\n' + ['9001', '9002', '9003'].map(i => `${caso},${i}`).join('\n'));
            await writeFile(join(pasta, `${caso}-montagem.csv`), ['act,grupo,direcao,quadro,movimento,ms,x,y,w,h,invertido,sha256_rgba', ...mudar(linhas)].join('\n'));
        }
        await usar((...extras) => {
            const r = spawnSync(process.execPath, [ferramenta, ...extras, join(pasta, 'p.zip'), pasta], {encoding: 'utf8'});
            return {saida: r.status, texto: r.stdout + r.stderr};
        });
    } finally {
        await rm(pasta, {recursive: true, force: true});
    }
}

test('sem um dos dois personagens, a verificação do projeto falha e diz qual falta', () => comReferencias([['simples']], rodar => {
    const {saida, texto} = rodar();
    assert.notEqual(saida, 0, texto);
    assert.match(texto, /dificil/);
}));

test('com os dois nomes, mas outra quantidade de quadros, a verificação falha', () => comReferencias([['simples'], ['dificil']], rodar => {
    const {saida, texto} = rodar();
    assert.notEqual(saida, 0, texto);
    assert.match(texto, /456/);
    assert.match(texto, /848/);
}));

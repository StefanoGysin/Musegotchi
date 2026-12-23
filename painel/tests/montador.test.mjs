// Contas do montador. Os quadros esperados vêm da regra em Python (gerar_esperados.py) e as contas curtas, da mão.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {abrirPacote} from '../modulos/pacote.js';
import {aparece, montar} from '../modulos/montador.js';
import {arredondar, compor, transformar} from '../modulos/pixels.js';
import {POSES} from '../modulos/ragnarok.js';
import {intervalos} from '../modulos/relogio.js';
import {vagaDeDesenho} from '../modulos/roupas.js';
import {ACOES_CONFERIDAS, CASOS, assinatura, criarPacote} from './apoio/colecao.mjs';
import {sha} from './apoio/arquivos.mjs';

const esperados = JSON.parse(await readFile(new URL('esperados.json', import.meta.url), 'utf8'));
const pacote = await abrirPacote(criarPacote());

async function vestir({base, cabeca, chapeus}) {
    const vestidos = {};
    for (const [id, ocupacao] of chapeus)
        vestidos[vagaDeDesenho(ocupacao)] = await pacote.peca(id);
    return {base: await pacote.peca(base), cabeca: cabeca && await pacote.peca(cabeca), chapeus: vestidos};
}

test('esperados.json foi gerado da coleção atual', () => {
    assert.equal(esperados.assinatura, assinatura(), 'rode gerar_esperados.py');
    assert.deepEqual(Object.keys(esperados.casos), Object.keys(CASOS));
});

for (const [nome, caso] of Object.entries(CASOS))
    test(`igual ao montador em Python: ${nome}`, async () => {
        const personagem = await vestir(caso), linhas = [];
        for (const acao of ACOES_CONFERIDAS) {
            let k = 0;
            for (const {imagem: im, origem, duracao, movimento} of montar(personagem, acao, pacote.unidadeMs))
                linhas.push([acao, k++, movimento, duracao, im && [...origem, im.w, im.h, sha(im.px)]]);
        }
        assert.ok(linhas.length);
        assert.deepEqual(linhas, esperados.casos[nome]);
    });

test('gesto que a base não tem é erro, não personagem vazio', async () => {
    const personagem = await vestir(CASOS['sem cabeça']);
    assert.throws(() => [...montar(personagem, 104, 25)], /não tem este gesto/);
});

test('o empate no arredondamento vai para o par', () => {
    assert.deepEqual([.5, 1.5, 2.5, 3.5, 2.4, 2.6, 10.5].map(arredondar), [0, 2, 2, 4, 2, 3, 10]);
});

const cor = (...px) => Uint8Array.from(px);
const A = [10, 0, 0, 255], B = [20, 0, 0, 255], C = [30, 0, 0, 255], D = [40, 0, 0, 255];
const neutro = {espelho: 0, sx: 1, sy: 1, rot: 0, rgba: [255, 255, 255, 255]};
const vermelhos = im => Array.from({length: im.w * im.h}, (_, i) => im.px[i * 4]);

test('espelho, escala negativa e giro reto, conferidos à mão', () => {
    // A B
    // C D
    const im = {w: 2, h: 2, px: cor(...A, ...B, ...C, ...D)};
    const ver = c => vermelhos(transformar(im, {...neutro, ...c}));
    assert.deepEqual(ver({espelho: 1}), [20, 10, 40, 30]);
    assert.deepEqual(ver({sx: -1}), [20, 10, 40, 30]);
    assert.deepEqual(ver({espelho: 1, sx: -1}), [10, 20, 30, 40], 'os dois se anulam');
    assert.deepEqual(ver({sy: -1}), [30, 40, 10, 20]);
    assert.deepEqual(ver({rot: 90}), [30, 10, 40, 20], 'sentido horário');
    assert.deepEqual(ver({rot: -90}), [20, 40, 10, 30]);
    assert.deepEqual(ver({rot: 180}), [40, 30, 20, 10]);
    assert.deepEqual(ver({sx: 2}), [10, 10, 20, 20, 30, 30, 40, 40]);
    assert.equal(transformar(im, {...neutro, sx: 1.25}).w, 2, '2,5 pixels viram 2');
    assert.equal(transformar(im, {...neutro, sx: .01}).w, 1, 'nunca menos de um pixel');
});

test('cor multiplicada descarta a fração', () => {
    const im = {w: 1, h: 1, px: cor(200, 100, 3, 255)};
    // 200×128/255 = 100,39. 100×254/255 = 99,6. 3×200/255 = 2,35. 255×100/255 = 100.
    assert.deepEqual([...transformar(im, {...neutro, rgba: [128, 254, 200, 100]}).px], [100, 99, 2, 100]);
});

test('mistura de alfa, origem e recorte conferidos à mão', () => {
    const azul = {w: 1, h: 1, px: cor(0, 0, 255, 255)}, veu = {w: 1, h: 1, px: cor(255, 0, 0, 128)};
    const nada = {w: 3, h: 3, px: new Uint8Array(36)};
    // Véu a 128/255 sobre azul opaco: vermelho 128, azul 127, alfa 255.
    const {imagem, origem} = compor([{imagem: nada, x: -9, y: -9}, {imagem: azul, x: 4, y: -6}, {imagem: veu, x: 4, y: -6}]);
    assert.deepEqual([...imagem.px], [128, 0, 127, 255]);
    assert.deepEqual([imagem.w, imagem.h, ...origem], [1, 1, -4, 6]);
    assert.deepEqual(compor([{imagem: nada, x: 0, y: 0}]), {imagem: null, origem: null});
    assert.deepEqual(compor([]), {imagem: null, origem: null});
});

const acao = (n, tempo) => ({tempo, movimentos: Array(n).fill(null)});
const resumo = lista => lista.map(({ms, chapeus}) => [ms, Object.fromEntries(chapeus)]);

test('relógio: razões 2 e 3 cortam em 1/3, 1/2 e 2/3 do tempo da cabeça', () => {
    // Cabeça com 2 movimentos de 6 × 25 = 150 ms. No movimento 1, o de razão 2 mostra 2 e 3, e o de razão 3, de 3 a 5.
    const quadros = intervalos({base: acao(2, 99), cabeca: acao(2, 6), chapeus: new Map([['alto', acao(4, 1)], ['meio', acao(6, 1)], ['baixo', acao(3, 1)]])}, 1, 25);
    assert.deepEqual(resumo(quadros), [
        [50, {alto: 2, meio: 3, baixo: 1}], [25, {alto: 2, meio: 4, baixo: 1}],
        [25, {alto: 3, meio: 4, baixo: 1}], [50, {alto: 3, meio: 5, baixo: 1}]]);
});

test('relógio: sem subdivisão vale a base, e o tempo ausente ou zero tem regra própria', () => {
    const so = tempo => intervalos({base: acao(1, tempo), chapeus: new Map([['alto', acao(5, 1)]])}, 0, 25);
    assert.deepEqual(resumo(so(3)), [[75, {alto: 0}]], 'sem cabeça o chapéu não subdivide');
    assert.equal(so(null)[0].ms, 100);
    assert.equal(so(0)[0].ms, 1);
    assert.equal(so(-2)[0].ms, 1);
    assert.equal(so(.5)[0].ms, 12.5, 'a fração de milissegundo se conserva');
});

test('relógio: as partes somam o tempo e nenhum subquadro se perde, mesmo com razão alta', () => {
    for (const razao of [2, 3, 7, 49, 53]) {
        const quadros = intervalos({base: acao(1, 4), cabeca: acao(1, 4), chapeus: new Map([['alto', acao(razao, 1)]])}, 0, 25);
        assert.deepEqual(quadros.map(q => q.chapeus.get('alto')), Array.from({length: razao}, (_, i) => i));
        assert.ok(Math.abs(quadros.reduce((s, q) => s + q.ms, 0) - 100) < 1e-9);
    }
});

test('aparece: basta uma pose com um pixel à vista, e só conta o que o palco mostra', async () => {
    // 9001 tem 13 gestos com imagem. mudar recebe cada clipe, a ação e o movimento.
    const com = async mudar => {
        const {acoes, ...resto} = structuredClone(await pacote.peca('9001'));
        acoes.forEach((a, j) => a.movimentos.forEach((m, q) => m.clipes.forEach(c => mudar(c, j, q))));
        return aparece({base: {...resto, acoes}, cabeca: null, chapeus: {}}, POSES, 520, 25);
    };
    assert.equal(POSES.length, 104);
    assert.equal(await com(() => {}), true);
    assert.equal(await com(c => { c.idx = -1; }), false, 'sem clipe');
    assert.equal(await com(c => { c.rgba[3] = 0; }), false, 'transparente pela cor');
    assert.equal(await com(c => { c.x = 5000; }), false, 'longe do pé');
    assert.equal(await com((c, j) => { c.sx = j === 90 ? 1 : 100_000; }), true, 'gestos impossíveis não impedem o que sobra');
    assert.equal(await com(c => { c.sx = 100_000; }), false, 'só gestos impossíveis');
    // Imóvel 1 (56 a 63) mostra só o primeiro movimento. Andar mostra todos.
    const longa = structuredClone(await pacote.peca('9001')), so = (acao, quantos) => {
        const acoes = longa.acoes.map((a, j) => ({...a, movimentos: Array.from({length: quantos}, (_, q) =>
            ({...a.movimentos[0], clipes: j === acao && q === quantos - 1 ? longa.acoes[0].movimentos[0].clipes : []}))}));
        return aparece({base: {...longa, acoes}, cabeca: null, chapeus: {}}, POSES, 520, 25);
    };
    assert.deepEqual([so(56, 2), so(0, 4), so(0, 3), so(8, 9)], [false, false, true, true]);
});

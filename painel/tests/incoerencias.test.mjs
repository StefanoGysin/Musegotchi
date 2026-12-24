// Pacotes incoerentes ou desproporcionais, com todos os hashes refeitos: o que só uma conferência a mais pega.
import assert from 'node:assert/strict';
import test from 'node:test';
import {deflateRawSync} from 'node:zlib';
import {ErroDoPacote, abrirPacote} from '../modulos/pacote.js';
import {desenharClipes, montar} from '../modulos/montador.js';
import {criarPacote, rgb} from './apoio/colecao.mjs';
import {blocosDoPng, juntarBlocos, png, sha} from './apoio/arquivos.mjs';

const recusa = (promessa, texto) => assert.rejects(promessa, erro => {
    assert.ok(erro instanceof ErroDoPacote, String(erro.stack));
    assert.match(erro.message, texto);
    return true;
});
const mudarFicha = (id, mudar) => ({ajustarFicha: f => { if (f.id === id) mudar(f); }});
const comAvisos = (id, avisos) => ({mudar: (_, m) => { m.pecas.find(p => p.id === id).avisos = avisos; }});
const abrirPeca = async (opcoes, id = '9001') => (await abrirPacote(criarPacote(opcoes))).peca(id);

test('cada item de um aviso conhecido é conferido', async () => {
    for (const avisos of [{acao_vazia: [{toString: 1}]}, {acoes_ausentes: ['1']}, {rle: [[1, 2]]}, {referencia_de_imagem: [[0, 0, '0']]}, {vaga_manual: [1]}])
        await recusa(abrirPacote(criarPacote(comAvisos('9008', avisos))), /Peça 9008.*“avisos”/);
    await abrirPacote(criarPacote(comAvisos('9008', {aviso_do_futuro: [{qualquer: 1}]})));
});

// Na 9005 há uma imagem indexada e duas de cor direta. Tipo 0 com índice 1 cairia na primeira de cor direta.
const trocarGrupo = f => { Object.assign(f.acoes[0].movimentos[0].clipes[0], {tipo: 0, idx: 1}); };
const outros = {acoes_ausentes: [20], acao_curta: [0, 1]};

test('uma referência ruim só passa com o aviso exato dela', async () => {
    const abrir = referencia_de_imagem => abrirPeca({...mudarFicha('9005', trocarGrupo), ...comAvisos('9005', {...outros, referencia_de_imagem})}, '9005');
    await recusa(abrir([[1, 0, 0]]), /Peça 9005: a ação 0, movimento 0, clipe 0/);
    await recusa(abrir([[0, 0, 0], [1, 0, 0]]), /Peça 9005: o aviso .* 1, 0, 0 não corresponde/);
    assert.equal((await abrir([[0, 0, 0]])).id, '9005');
});

test('a referência ruim declarada não desenha outra imagem no lugar', async () => {
    const peca = await abrirPeca({...mudarFicha('9005', trocarGrupo), ...comAvisos('9005', {...outros, referencia_de_imagem: [[0, 0, 0]]})}, '9005');
    const [clipe] = peca.acoes[0].movimentos[0].clipes;
    assert.deepEqual(desenharClipes(peca, [clipe]), {imagem: null, origem: null});
});

// Estraga a primeira imagem indexada de cada peça. O SHA-256 é refeito pela coleção.
const comPng = estragar => ({pngDe: (d, paleta) => paleta ? estragar(png(d, paleta)) : png(d, null)});
const mexer = (tipo, mudar) => bytes => juntarBlocos(blocosDoPng(bytes).map(b => b.tipo === tipo ? {...b, dados: mudar(Buffer.from(b.dados))} : b));
const byte = (n, valor) => dados => { dados[n] = valor; return dados; };

test('PNG com CRC interno errado é recusado', async () => {
    const crcRuim = bytes => { const b = Buffer.from(bytes); b[8 + 8 + 13] ^= 1; return b; };
    await recusa(abrirPeca(comPng(crcRuim)), /Peça 9001: imagem \d: PNG danificado: o CRC do bloco "IHDR"/);
});

test('PNG que declara outro método é recusado', async () => {
    for (const n of [10, 11, 12])
        await recusa(abrirPeca(comPng(mexer('IHDR', byte(n, 1)))), /Peça 9001: imagem \d: o PNG declara um método/);
});

test('PNG com blocos repetidos, fora de ordem ou estranhos é recusado em português', async () => {
    const reordenar = f => bytes => juntarBlocos(f(Object.fromEntries(blocosDoPng(bytes).map(b => [b.tipo, b]))));
    const casos = [
        [({IHDR, PLTE, tRNS, IDAT, IEND}) => [IHDR, IHDR, PLTE, tRNS, IDAT, IEND], /estrutura errada no bloco IHDR/],
        [({IHDR, PLTE, tRNS, IDAT, IEND}) => [IHDR, tRNS, PLTE, IDAT, IEND], /estrutura errada no bloco PLTE/],
        [({IHDR, PLTE, tRNS, IDAT, IEND}) => [IHDR, PLTE, IDAT, tRNS, IEND], /estrutura errada no bloco tRNS/],
        [({IHDR, PLTE, tRNS, IDAT, IEND}) => [IHDR, PLTE, tRNS, {...IDAT, dados: IDAT.dados.subarray(0, 9)}, {tipo: 'teXt', dados: Buffer.from('a')}, {...IDAT, dados: IDAT.dados.subarray(9)}, IEND], /estrutura errada no bloco IDAT/],
        [({IHDR, PLTE, tRNS, IEND}) => [IHDR, PLTE, tRNS, IEND], /estrutura errada no bloco IEND/],
        [({IHDR, PLTE, tRNS, IDAT, IEND}) => [IHDR, PLTE, tRNS, IDAT, {tipo: 'IDXT', dados: Buffer.alloc(0)}, IEND], /não conhece: "IDXT"/],
        [({IHDR, PLTE, tRNS, IDAT, IEND}) => [IHDR, PLTE, tRNS, IDAT, IEND, IEND], /sobrando no fim/]
    ];
    for (const [f, texto] of casos)
        await recusa(abrirPeca(comPng(reordenar(f))), texto);
});

test('um bloco com nome da lista interna não derruba a leitura', async () => {
    // "idat" minúsculo é um bloco opcional desconhecido. O PNG continua bom.
    const intruso = bytes => { const b = blocosDoPng(bytes); b.splice(1, 0, {tipo: 'idat', dados: Buffer.from('x')}); return juntarBlocos(b); };
    assert.equal((await abrirPeca(comPng(intruso))).id, '9001');
});

test('peça com pixels somados demais é recusada antes de ler qualquer imagem', async () => {
    const lado = 1024, vazia = png({w: lado, h: lado, px: new Uint8Array(lado * lado)}, rgb);
    const inteiro = criarPacote({
        ajustarFicha: f => {
            if (f.id === '9001')
                f.imagens = Array.from({length: f.indexadas = 20}, (_, k) => ({arquivo: `pecas/9001/${k}.png`, largura: lado, altura: lado, sha256: sha(vazia)}));
        },
        mudar: a => { for (let k = 0; k < 20; k++) a.set(`pecas/9001/${k}.png`, vazia); }
    });
    let lidos = 0;
    const pacote = await abrirPacote({size: inteiro.size, slice(a, b) { lidos += b - a; return inteiro.slice(a, b); }});
    await pacote.ficha('9002');
    const antes = lidos;
    await recusa(pacote.peca('9001'), /Peça 9001: a peça tem pixels demais/);
    assert.ok(lidos - antes < 20_000, `leu ${lidos - antes} bytes`);
});

test('ação com trabalho demais é recusada com o número da peça', async () => {
    const peca = await abrirPeca(mudarFicha('9001', f => {
        const [movimento] = f.acoes[0].movimentos;
        movimento.clipes[0].sx = 80;
        movimento.clipes[0].sy = 50;
        f.acoes[0].movimentos = Array(80).fill(movimento);
    }));
    assert.throws(() => [...montar({base: peca, cabeca: null, chapeus: {}}, 0, 'olhar', 25)], /Peça 9001: este gesto pede pixels demais/);
    assert.ok([...montar({base: peca, cabeca: null, chapeus: {}}, 1, 'repetir', 25)].length, 'os outros gestos continuam');
});

test('chapéu com subquadros demais é recusado com o número dele', async () => {
    const pacote = await abrirPacote(criarPacote(mudarFicha('9003', f => { f.acoes[56].movimentos = Array(599).fill(f.acoes[56].movimentos[0]); })));
    const personagem = {base: await pacote.peca('9001'), cabeca: await pacote.peca('9002'), chapeus: {alto: await pacote.peca('9003')}};
    assert.throws(() => [...montar(personagem, 56, 'pose', 25)], /Peça 9003: este gesto pede quadros demais/);
});

test('cada teto de tamanho recusa a peça com o número dela', async () => {
    const clipe = f => f.acoes[0].movimentos[0].clipes[0];
    const casos = [
        [f => { f.acoes = Array(1001).fill({tempo: 1, movimentos: []}); }, /ações demais/],
        [f => { f.acoes[0].movimentos = Array(601).fill(f.acoes[0].movimentos[0]); }, /movimentos numa ação demais/],
        [f => { f.acoes = Array(104).fill({tempo: 1, movimentos: Array(200).fill(f.acoes[0].movimentos[0])}); }, /tem movimentos demais/],
        [f => { f.acoes[0].movimentos[0].clipes = Array(101).fill(clipe(f)); }, /clipes num movimento demais/],
        [f => { f.imf.camadas[0] = Array(300).fill(Array(100).fill([0, 0, 0])); }, /prioridades demais/],
        [f => { f.imagens = Array(1001).fill(f.imagens[0]); }, /imagens demais/],
        [f => { f.acoes[0].tempo = 1e9; }, /acoes\[0\]/]
    ];
    for (const [mudar, texto] of casos)
        await recusa(abrirPeca(mudarFicha('9001', mudar)), new RegExp('^Peça 9001: .*' + texto.source));
    const comNome = nome => ({...mudarFicha('9001', f => { f.nome = nome; }), mudar: (_, m) => { m.pecas[0].nome = nome; }});
    assert.equal((await abrirPeca(comNome('n'.repeat(200)))).nome.length, 200);
    await recusa(abrirPacote(criarPacote(comNome('n'.repeat(201)))), /Peça 9001.*“nome”/);
});

// Blocos vazios de Deflate na frente: o conteúdo continua certo, e só o tamanho comprimido cresce.
const inchar = (bytes, extra) => Buffer.concat([Buffer.alloc(extra - extra % 5, Buffer.from([0, 0, 0, 255, 255])), deflateRawSync(bytes)]);
async function lendo(opcoes) {
    const inteiro = criarPacote(opcoes), leitura = {maior: 0, total: 0};
    return {leitura, arquivo: {size: inteiro.size, slice(a, b) {
        leitura.maior = Math.max(leitura.maior, b - a);
        leitura.total += b - a;
        return inteiro.slice(a, b);
    }}};
}

test('um arquivo pequeno que ocupa bytes demais no ZIP é recusado antes de ser lido', async () => {
    const pouco = await lendo({comprimir: (c, b) => c === 'pecas/9001/peca.json' ? inchar(b, 100_000) : undefined});
    assert.equal((await (await abrirPacote(pouco.arquivo)).peca('9001')).id, '9001', 'um pouco maior ainda abre');
    for (const [caminho, texto] of [['pecas/9001/peca.json', /Peça 9001: pecas\/9001\/peca\.json é grande demais/], ['manifesto.json', /manifesto\.json é grande demais/]]) {
        const {arquivo, leitura} = await lendo({comprimir: (c, b) => c === caminho ? inchar(b, 3 * 2 ** 20) : undefined});
        await recusa(abrirPacote(arquivo).then(p => p.peca('9001')), texto);
        assert.ok(leitura.maior < 200_000, `${caminho}: leu ${leitura.maior} bytes de uma vez`);
    }
});

test('um lote de imagens que ocupa bytes demais no ZIP é recusado antes de ser lido', async () => {
    const {arquivo, leitura} = await lendo({comprimir: (c, b) => /^pecas\/9001\/\d\.png$/.test(c) ? inchar(b, 900_000) : undefined});
    await recusa((await abrirPacote(arquivo)).peca('9001'), /Peça 9001: .*imagens.* bytes demais/);
    assert.ok(leitura.total < 300_000, `leu ${leitura.total} bytes`);
});

test('a transparência não pode ter mais entradas que a paleta', async () => {
    const trns = quantas => [0, ...Array(quantas - 1).fill(255)];
    assert.equal((await abrirPeca({pngDe: (d, paleta) => png(d, paleta, trns(256))})).id, '9001');
    await recusa(abrirPeca({pngDe: (d, paleta) => png(d, paleta, trns(257))}), /Peça 9001: imagem 0: o PNG tem mais transparências que cores/);
});

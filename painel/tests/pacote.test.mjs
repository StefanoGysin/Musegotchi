// Leitura e recusa de pacotes. Cada defeito é injetado na coleção inventada, com os hashes refeitos quando a
// intenção é passar pelo SHA-256 e parar na conferência seguinte.
import assert from 'node:assert/strict';
import test from 'node:test';
import {ErroDoPacote, abrirPacote} from '../modulos/pacote.js';
import {criarPacote} from './apoio/colecao.mjs';
import {png, sha, zip} from './apoio/arquivos.mjs';

const recusa = (promessa, texto) => assert.rejects(promessa, erro => {
    assert.ok(erro instanceof ErroDoPacote, String(erro.stack));
    assert.match(erro.message, texto);
    return true;
});
const abrirPeca = async (opcoes, id = '9001') => (await abrirPacote(criarPacote(opcoes))).peca(id);

test('abre a coleção e todas as peças, inclusive as de cor direta', async () => {
    const pacote = await abrirPacote(criarPacote());
    assert.equal(pacote.pecas.length, 11);
    for (const {id} of pacote.pecas)
        assert.equal((await pacote.peca(id)).id, id);
    const nuvem = await pacote.peca('9005');
    assert.deepEqual(nuvem.imagens.map(i => [i.w, i.h]), [[4, 4], [12, 9], [5, 6]]);
    // Primeiros pixels da fórmula de cor direta: canais (i × 13 + 11) mod 256 e alfa em ciclo 0, 60, 128, 200, 255.
    assert.deepEqual([...nuvem.imagens[1].px.subarray(0, 8)], [11, 24, 37, 0, 63, 76, 89, 60]);
});

test('a cor 0 é transparente e outra cor com o mesmo RGB é opaca', async () => {
    const {imagens} = await abrirPeca();
    const alfas = new Set();
    for (const {px} of imagens)
        for (let i = 3; i < px.length; i += 4)
            alfas.add(px[i]);
    assert.deepEqual([...alfas].sort(), [0, 255]);
});

test('lê só o índice e a peça escolhida', async () => {
    const inteiro = criarPacote({mudar: a => a.set('enchimento.bin', Buffer.alloc(3 * 2 ** 20, 7))});
    let lidos = 0;
    const arquivo = {size: inteiro.size, slice(a, b) { lidos += b - a; return inteiro.slice(a, b); }};
    const pacote = await abrirPacote(arquivo);
    await pacote.peca('9007');
    assert.ok(lidos < 300_000, `leu ${lidos} de ${inteiro.size} bytes`);
    const antes = lidos;
    await pacote.peca('9007');
    assert.equal(lidos, antes, 'a segunda vez vem da memória');
});

test('recusa arquivo cortado, vazio ou que não é ZIP', async () => {
    const inteiro = criarPacote();
    for (const tamanho of [0, 10, inteiro.size >> 1, inteiro.size - 1])
        await recusa(abrirPacote(inteiro.slice(0, tamanho)), /cortado ou não é um ZIP/);
    await recusa(abrirPacote(inteiro.slice(500)), /cortado ou incompleto/);
    await recusa(abrirPacote(new Blob(['x'.repeat(5000)])), /não é um ZIP/);
});

test('recusa ZIP64 com mensagem própria', async () => {
    const bytes = Buffer.from(await criarPacote().arrayBuffer());
    bytes.writeUInt16LE(0xFFFF, bytes.length - 12);
    await recusa(abrirPacote(new Blob([bytes])), /ZIP64/);
});

test('recusa outro ZIP, outra versão e índice incoerente', async () => {
    await recusa(abrirPacote(new Blob([zip([['a.txt', Buffer.from('oi')]])])), /falta o manifesto/);
    const comIndice = mudar => abrirPacote(criarPacote({mudar: (_, m) => mudar(m)}));
    await recusa(comIndice(m => { m.formato = 'outro'; }), /não é um pacote de peças/);
    await recusa(comIndice(m => { m.versao = 2; }), /versão 2/);
    await recusa(comIndice(m => { m.unidade_ms = 10; }), /unidade de tempo/);
    await recusa(comIndice(m => { m.pecas = []; }), /vazio/);
    await recusa(comIndice(m => { delete m.excluidas; }), /incompleto/);
    await recusa(comIndice(m => { m.pecas[1].id = '9001'; }), /repete a peça 9001/);
    await recusa(comIndice(m => { m.pecas[1].arquivo = '../fora.json'; }), /Peça 9002.*“arquivo”/);
    await recusa(comIndice(m => { m.pecas[2].ocupacoes = 'alto'; }), /Peça 9003.*“ocupacoes”/);
    await recusa(abrirPacote(criarPacote({mudar: a => a.delete('pecas/9004/peca.json')})), /Peça 9004: falta o arquivo/);
});

test('aceita campos novos que não mudam os conhecidos', async () => {
    const pacote = await abrirPacote(criarPacote({mudar: (_, m) => { m.novidade = 1; m.pecas[0].novidade = 1; }}));
    assert.equal((await pacote.peca('9001')).nome, 'bloco_azul');
});

test('imagem ausente é erro da peça, e as outras continuam abrindo', async () => {
    const pacote = await abrirPacote(criarPacote({mudar: a => a.delete('pecas/9001/1.png')}));
    await recusa(pacote.peca('9001'), /^Peça 9001: falta o arquivo pecas\/9001\/1\.png/);
    assert.equal((await pacote.peca('9002')).id, '9002');
});

test('ficha e imagem alteradas não passam pelo SHA-256', async () => {
    const trocarByte = caminho => a => {
        const b = Buffer.from(a.get(caminho));
        b[b.length >> 1] ^= 1;
        a.set(caminho, b);
    };
    await recusa(abrirPeca({mudar: trocarByte('pecas/9001/peca.json')}), /Peça 9001: a ficha não bate com o índice/);
    await recusa(abrirPeca({mudar: trocarByte('pecas/9001/2.png')}), /Peça 9001: imagem 2: os bytes não batem/);
});

test('byte danificado dentro do ZIP é pego pelo CRC', async () => {
    const bytes = Buffer.from(await criarPacote().arrayBuffer());
    const alvo = bytes.indexOf('pecas/9001/0.png') + 60;
    bytes[alvo] ^= 255;
    await recusa((await abrirPacote(new Blob([bytes]))).peca('9001'), /Peça 9001: .*CRC/);
});

test('paleta trocada e transparência removida são recusadas mesmo com os hashes refeitos', async () => {
    const trocada = (d, paleta) => {
        const outra = paleta && Uint8Array.from(paleta);
        if (outra)
            [outra[3], outra[6]] = [outra[6], outra[3]];
        return png(d, outra);
    };
    await recusa(abrirPeca({pngDe: trocada}), /Peça 9001: imagem 0: a cor 1 da paleta/);
    await recusa(abrirPeca({pngDe: (d, p) => png(d, p, null)}), /transparência do PNG está errada/);
    await recusa(abrirPeca({pngDe: (d, p) => png(d, p, [255])}), /transparência/);
    await recusa(abrirPeca({pngDe: (d, p) => png(d, p, [0, 255, 0])}), /transparência/);
});

test('ficha incoerente com o índice ou com as imagens é recusada', async () => {
    const comFicha = mudar => abrirPeca({ajustarFicha: f => { if (f.id === '9001') mudar(f); }});
    await recusa(comFicha(f => { f.sexo = 'feminino'; }), /“sexo” da ficha não bate/);
    await recusa(comFicha(f => { f.imagens[0].largura++; }), /imagem 0: o PNG mede 9×14, mas a ficha diz 10×14/);
    await recusa(comFicha(f => { f.imagens[0].arquivo = 'pecas/9002/0.png'; }), /imagens\[0\]/);
    await recusa(comFicha(f => { f.paleta = f.paleta.slice(2); }), /“paleta”/);
    await recusa(comFicha(f => { f.acoes[3].movimentos[0].clipes[0].sx = null; }), /acoes\[3\]/);
    await recusa(comFicha(f => { f.imf.camadas[0][0][0] = [1]; }), /“imf”/);
    await recusa(comFicha(f => { f.acoes[2].movimentos[1].clipes[0].idx = 3; }), /ação 2, movimento 1, clipe 0/);
});

test('referência de imagem ruim passa quando o pacote avisa', async () => {
    const pacote = await abrirPacote(criarPacote({
        ajustarFicha: f => { if (f.id === '9001') f.acoes[2].movimentos[1].clipes[0].idx = 3; },
        mudar: (_, m) => { m.pecas[0].avisos = {referencia_de_imagem: [[2, 1, 0]]}; }
    }));
    assert.equal((await pacote.peca('9001')).id, '9001');
});

test('PNG de outro tipo e dados comprimidos cortados são recusados', async () => {
    await recusa(abrirPeca({pngDe: (d, p) => p ? png({...d, px: new Uint8Array(d.w * d.h * 4)}, null) : png(d, p)}), /deveria ser indexado/);
    const cortado = (d, p) => { const b = png(d, p); return b.subarray(0, b.length - 20); };
    await recusa(abrirPeca({pngDe: cortado}), /PNG cortado/);
});

test('arquivo que muda no disco vira mensagem clara', async () => {
    const inteiro = criarPacote();
    let sumiu = false;
    const pacote = await abrirPacote({size: inteiro.size, slice: (a, b) => sumiu ?
        {arrayBuffer: () => Promise.reject(new DOMException('x', 'NotReadableError'))} : inteiro.slice(a, b)});
    sumiu = true;
    await recusa(pacote.peca('9001'), /pode ter mudado, saído do lugar/);
    sumiu = false;
    assert.equal((await pacote.peca('9001')).id, '9001', 'a falha não fica guardada');
});

test('o apoio calcula o SHA-256 conhecido', () => {
    assert.equal(sha('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

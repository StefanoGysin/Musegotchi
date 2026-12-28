// A prévia da tela da placa: o personagem no lugar que o arquivo manda, e os avisos de corte e de texto coberto.
import assert from 'node:assert/strict';
import test from 'node:test';
import {montar} from '../modulos/montador.js';
import {abrirPacote} from '../modulos/pacote.js';
import {gerarArquivo, lerArquivo, medirPersonagem, remontar} from '../modulos/placa.js';
import {TEXTOS, conferirTela, pintarTela, silhueta} from '../modulos/previa.js';
import {GESTOS_DA_PLACA, momentosDaPlaca} from '../modulos/ragnarok.js';
import {LADO_DA_TELA, comecoDe, lugarNaTela, origemDe} from '../modulos/tamanho.js';
import {criarPacote} from './apoio/colecao.mjs';

const pacote = await abrirPacote(criarPacote()), [base, cabeca, alto, meio, baixo] = await Promise.all(['9001', '9002', '9003', '9004', '9005'].map(id => pacote.peca(id)));
const personagem = {base, cabeca, chapeus: {alto, meio, baixo}}, dados = {personagem, unidadeMs: 25, gestos: GESTOS_DA_PLACA};
const cheia = (w, h) => ({imagem: {w, h, px: new Uint8Array(w * h * 4).fill(255)}});
// Um personagem quadrado de lado n, com o pé no meio.
const quadrado = n => { const m = {...cheia(n, n), x: -(n >> 1), y: -(n >> 1)}; return [[m.x, m.y, m.x + n, m.y + n], {parado: silhueta([[m]])}]; };

test('a caixa da prévia é a que vai no arquivo, com qualquer gesto escolhido', () => {
    for (const trocados of [{}, {toque: 'andar', pensando: 'sentar', erro: 'parado'}, {descanso: 'morrer', desligando: 'andar'}]) {
        const momentos = momentosDaPlaca(trocados), {caixa} = medirPersonagem({...dados, momentos});
        assert.deepEqual(caixa, lerArquivo(gerarArquivo({nome: 'x', ...dados, momentos}).bytes).caixa);
    }
});

test('a tela pintada é o quadro do arquivo ampliado no lugar da placa', () => {
    const momentos = momentosDaPlaca(), arquivo = lerArquivo(gerarArquivo({nome: 'x', ...dados, momentos}).bytes), {caixa} = arquivo, g = arquivo.gestos[arquivo.momentos.respondendo.gesto];
    const [quadro] = montar(personagem, 8, 'repetir', 25), doArquivo = remontar(arquivo, arquivo.quadros[g.quadro]);
    assert.deepEqual(quadro.origem, doArquivo.origem);
    for (const [decimos, desvioX, desvioY] of [[10, 0, 0], [15, 0, 0], [20, 0, 0], [23, 0, 0], [40, 0, 0], [20, 60, -44], [23, -200, 200]]) {
        const onde = {decimos, x: desvioX, y: desvioY}, tela = pintarTela(caixa, quadro, onde), {janela, x, y, w, h} = lugarNaTela(caixa, onde);
        assert.equal(tela.length, LADO_DA_TELA ** 2 * 4);
        let vistos = 0;
        for (let ty = 0; ty < LADO_DA_TELA; ty++)
            for (let tx = 0; tx < LADO_DA_TELA; tx++) {
                const dentro = tx >= x && tx < x + w && ty >= y && ty < y + h, {imagem, origem} = quadro;
                const sx = janela[0] + origemDe(tx - x, decimos) + origem[0], sy = janela[1] + origemDe(ty - y, decimos) + origem[1];
                const cheio = dentro && sx >= 0 && sy >= 0 && sx < imagem.w && sy < imagem.h && imagem.px[(sy * imagem.w + sx) * 4 + 3] === 255;
                const de = cheio ? (sy * imagem.w + sx) * 4 : 0, para = (ty * LADO_DA_TELA + tx) * 4;
                if (cheio && ++vistos)
                    assert.deepEqual([...tela.subarray(para, para + 4)], [...imagem.px.subarray(de, de + 3), 255]);
                else if (!dentro)
                    assert.deepEqual([...tela.subarray(para, para + 4)], [0, 0, 0, 255]);
            }
        assert.ok(vistos > 50 * decimos / 10, `${decimos} ${desvioX} ${desvioY}`);
    }
    assert.ok(pintarTela(caixa, {imagem: null, origem: null}, {decimos: 20}).every((v, i) => v === (i % 4 === 3 ? 255 : 0)), 'o quadro sem imagem deixa a tela preta');
});

test('avisa do corte quando sai da tela redonda, e não antes', () => {
    // Um quadrado de lado L cabe no círculo de 466 enquanto a diagonal não passa dele: L até 329.
    for (const [lado, decimos, cortado] of [[100, 32, false], [100, 34, true], [164, 20, false], [168, 20, true], [320, 10, false], [500, 10, true]]) {
        const [caixa, silhuetas] = quadrado(lado);
        assert.equal(conferirTela(caixa, silhuetas, {decimos}).cortado.length > 0, cortado, `${lado} em ${decimos}`);
    }
});

test('avisa quando encosta nos textos, pelo que cada momento mostra e não pela caixa', () => {
    const [caixa] = quadrado(230), [, topo, , fundo] = caixa, ponto = (x, y) => silhueta([[{...cheia(2, 2), x, y}]]);
    const altura = v => Math.floor((v - lugarNaTela(caixa, {decimos: 20}).y) / 2) + topo;
    const silhuetas = {parado: ponto(0, 0), ouvindo: ponto(0, altura(TEXTOS.alto[1][1] + 4)), erro: ponto(0, altura(TEXTOS.legenda[0][1] + 4)), toque: ponto(-110, altura(TEXTOS.alto[1][1] + 4))};
    assert.ok(fundo > altura(TEXTOS.legenda[0][1] + 4));
    const achados = conferirTela(caixa, silhuetas, {decimos: 20});
    assert.deepEqual([achados.alto, achados.legenda], [['ouvindo'], ['erro']]);
});

test('um pedaço jogado para longe do corpo não puxa o centro nem conta nos avisos, e o personagem continua à vista', async () => {
    // Como o cachecol vermelho do guarda-roupa: num dos quadros, um segundo clipe a centenas de pixels do pé.
    const longe = dy => abrirPacote(criarPacote({ajustarFicha: f => { if (f.id === '9004') f.acoes.forEach(a => a.movimentos[1]?.clipes.push({...a.movimentos[0].clipes[0], x: 4, y: dy})); }}));
    const medir = async dy => { const p = await longe(dy), pecas = {base: await p.peca('9001'), cabeca: await p.peca('9002'), chapeus: {meio: await p.peca('9004')}};
        const d = {...dados, personagem: pecas, momentos: momentosDaPlaca()}; return {...medirPersonagem(d), pecas, arquivo: lerArquivo(gerarArquivo({nome: 'x', ...d}).bytes)}; };
    const normal = await medir(-19), solto = await medir(400), perto = await medir(60);
    assert.deepEqual(solto.caixa, normal.caixa);
    assert.deepEqual(solto.arquivo.caixa, solto.caixa);
    assert.ok(perto.caixa[3] > normal.caixa[3], 'o que está perto do corpo continua contando');
    const [quadro] = montar(solto.pecas, 0, 'olhar', 25), visiveis = pintarTela(solto.caixa, quadro, {decimos: 20}).filter((v, i) => i % 4 < 3 && v).length;
    assert.ok(visiveis > 300);
    assert.deepEqual(conferirTela(solto.caixa, Object.fromEntries(Object.entries(solto.momentos).map(([m, q]) => [m, silhueta(q)])), {decimos: 20}), {cortado: [], alto: [], legenda: []});
});

test('a silhueta junta todos os quadros do momento, sem os outros movimentos do olhar', () => {
    const momentos = momentosDaPlaca(), {momentos: medidos} = medirPersonagem({...dados, momentos}), arquivo = lerArquivo(gerarArquivo({nome: 'x', ...dados, momentos}).bytes);
    for (const [m, {gesto}] of Object.entries(arquivo.momentos)) {
        const g = arquivo.gestos[gesto], esperado = new Set();
        for (const q of arquivo.quadros.slice(g.quadro, g.quadro + (g.modo === 'repetir' ? g.ciclo : g.n))) {
            const {imagem, origem} = remontar(arquivo, q);
            for (let i = 0; imagem && i < imagem.w * imagem.h; i++)
                if (imagem.px[i * 4 + 3])
                    esperado.add(`${i % imagem.w - origem[0]} ${Math.floor(i / imagem.w) - origem[1]}`);
        }
        const s = silhueta(medidos[m]), veio = new Set([...s.cheio.keys()].filter(i => s.cheio[i]).map(i => `${s.x + i % s.w} ${s.y + Math.floor(i / s.w)}`));
        assert.deepEqual([veio.size, [...esperado].every(p => veio.has(p))], [esperado.size, true], m);
    }
});

test('a conta do lugar: centrado, em posição par e dentro da tela em todos os tamanhos', () => {
    for (let decimos = 10; decimos <= 40; decimos++) {
        const {janela: [a, b, c, d], x, y, w, h} = lugarNaTela([-73, -160, 73, 24], {decimos});
        assert.ok(x % 2 === 0 && y % 2 === 0 && x >= 0 && y >= 0 && x + w <= 466 && y + h <= 466);
        assert.ok(Math.abs(x + w / 2 - 233) <= 1.5 && Math.abs(y + h / 2 - 233) <= 1.5);
        assert.deepEqual([w, h], [comecoDe(c - a, decimos), comecoDe(d - b, decimos)]);
    }
});

test('mover leva o personagem para o lado pedido, mostra o que o corte escondia e muda os avisos', () => {
    // Cabe na tela: anda exatamente o pedido.
    const pequena = [-20, -40, 20, 0], centro = lugarNaTela(pequena, {decimos: 20}), movido = lugarNaTela(pequena, {decimos: 20, x: 60, y: -44});
    assert.deepEqual([movido.x - centro.x, movido.y - centro.y, movido.janela], [60, -44, centro.janela]);
    // Não cabe: descer mostra a cabeça, que estava cortada, e esconde o pé.
    const alta = [-40, -300, 40, 0], [, topo, , pe] = lugarNaTela(alta, {decimos: 20}).janela, abaixo = lugarNaTela(alta, {decimos: 20, y: 60}).janela;
    assert.ok(abaixo[1] === topo - 30 && abaixo[3] === pe - 30, `${topo} ${pe} ${abaixo}`);
    // Um personagem que não encostava em nada passa a ser cortado na borda redonda.
    const [caixa, silhuetas] = quadrado(60);
    assert.deepEqual(conferirTela(caixa, silhuetas, {decimos: 20}).cortado, []);
    assert.deepEqual(conferirTela(caixa, silhuetas, {decimos: 20, x: 180}).cortado, ['parado']);
    assert.deepEqual(conferirTela(caixa, silhuetas, {decimos: 20, y: 140}).legenda, ['parado']);
});

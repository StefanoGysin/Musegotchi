// Lógica da cena, sem página: modos dos gestos, direção, caminhada e respostas atrasadas.
import assert from 'node:assert/strict';
import test from 'node:test';
import {criarCena} from '../modulos/palco.js';
import {GESTOS, MODOS_DO_PALCO, direcaoMaisProxima} from '../modulos/ragnarok.js';

const area = {esquerda: 0, direita: 100, topo: 0, fundo: 100}, regras = {modos: MODOS_DO_PALCO, direcaoMaisProxima};
const esperar = () => new Promise(r => setImmediate(r));
// Três movimentos de 100 ms. A imagem diz de onde veio.
const fonte = async (acao, direcao) => [0, 1, 2].map(movimento => ({imagem: `${acao}${direcao}.${movimento}`, origem: [0, 0], duracao: 100, movimento}));

async function cenaPronta(f = fonte, inicial) {
    const cena = criarCena(f, area, regras, inicial);
    cena.atualizar(0, 100);
    await esperar();
    cena.atualizar(0, 100);
    return cena;
}
async function em(cena, inicio, ...instantes) {
    cena.atualizar(inicio, 100);
    await esperar();
    return instantes.map(t => { cena.atualizar(inicio + t, 100); return cena.estado.quadro.imagem; });
}

test('cada um dos 13 gestos toca no seu modo e na direção pedida', async () => {
    const espera = {
        olhar: g => [g + '3.0', g + '3.0', g + '3.0'], repetir: g => [g + '3.0', g + '3.1', g + '3.0'],
        umaVez: g => [g + '3.0', g + '3.1', 'parado3.0'], pose: g => [g + '3.0', g + '3.0', g + '3.0'], ultimo: g => [g + '3.0', g + '3.1', g + '3.2']
    };
    for (const {chave, modo} of GESTOS) {
        const cena = await cenaPronta();
        cena.virar(3);
        await em(cena, 10, 0);
        cena.tocar(chave);
        assert.deepEqual(await em(cena, 1000, 0, 150, 300), espera[modo](chave), chave);
    }
});

test('um gesto novo interrompe o que ainda toca, e repetir o mesmo recomeça', async () => {
    const cena = await cenaPronta();
    cena.tocar('ataque1');
    assert.deepEqual(await em(cena, 100, 0, 150), ['ataque10.0', 'ataque10.1']);
    cena.tocar('dano');
    assert.deepEqual(await em(cena, 300, 0), ['dano0.0']);
    cena.tocar('dano');
    assert.deepEqual(await em(cena, 450, 0, 150), ['dano0.0', 'dano0.1']);
});

test('virar mantém o gesto e recomeça na nova direção', async () => {
    const cena = await cenaPronta();
    cena.tocar('preparar');
    assert.deepEqual(await em(cena, 100, 0, 250), ['preparar0.0', 'preparar0.2']);
    cena.virar(6);
    assert.deepEqual(await em(cena, 400, 0, 120), ['preparar6.0', 'preparar6.1']);
});

test('o olhar escolhe a pose e volta para a frente', async () => {
    const cena = await cenaPronta();
    cena.olhar(2);
    assert.deepEqual(await em(cena, 10, 0), ['parado0.2']);
    cena.olhar(2);
    assert.deepEqual(await em(cena, 20, 0), ['parado0.0']);
});

test('anda até o ponto, vira para ele e para', async () => {
    const cena = await cenaPronta();
    cena.ir({x: 90, y: 50});
    await em(cena, 0, 0);
    cena.atualizar(200, 100);
    assert.deepEqual([cena.estado.x, cena.estado.direcao, cena.estado.acao], [70, 6, 'andar']);
    cena.atualizar(1000, 100);
    assert.deepEqual([cena.estado.x, cena.estado.acao], [90, 'parado']);
});

test('a cena nova retoma posição, gesto e direção, sem trazer a imagem antiga', async () => {
    const cena = criarCena(fonte, area, regras, {x: 500, y: 20, acao: 'sentar', direcao: 4, olhar: 1});
    assert.equal(cena.estado.quadro, null);
    assert.deepEqual([cena.estado.x, cena.estado.y], [100, 20], 'dentro do chão atual');
    assert.deepEqual(await em(cena, 0, 0), ['sentar4.1']);
});

test('gesto indisponível avisa e volta para parado', async () => {
    const cena = await cenaPronta(async (a, d) => { if (a === 'dano') throw Error('x'); return fonte(a, d); });
    cena.tocar('dano');
    cena.atualizar(10, 100);
    await esperar();
    cena.atualizar(20, 100);
    assert.equal(cena.estado.acao, 'parado');
    assert.match(cena.estado.aviso, /indisponível/);
});

test('as sequências guardadas respeitam o teto e a atual nunca sai', async () => {
    let pedidas = 0;
    const pesada = async (acao, direcao) => { pedidas++; return (await fonte(acao, direcao)).map(q => ({...q, imagem: {width: 10, height: 10}})); };
    const cena = criarCena(pesada, area, {...regras, maxPixels: 700}, {});
    const ver = async d => { cena.virar(d); cena.atualizar(0, 100); await esperar(); cena.atualizar(0, 100); };
    for (const d of [0, 1, 0, 1])
        await ver(d);
    assert.equal(pedidas, 2, 'duas sequências de 300 cabem');
    await ver(2);
    await ver(2);
    assert.equal(pedidas, 3);
    await ver(0);
    assert.equal(pedidas, 4, 'a mais antiga saiu');
});

test('um momento da placa toca de frente, no modo dele, e o curto dá lugar ao gesto de parado dela', async () => {
    const cena = await cenaPronta();
    cena.virar(5);
    cena.olhar(2);
    await em(cena, 10, 0);
    // Um gesto contínuo num momento curto dá uma volta, e o parado da placa, aqui Andar, fica marchando no lugar.
    cena.demonstrar('preparar:umaVez', 'andar:repetir');
    assert.deepEqual(await em(cena, 1000, 0, 250), ['preparar:umaVez0.0', 'preparar:umaVez0.2']);
    cena.atualizar(1300, 100);
    await esperar();
    const antes = cena.estado.x;
    assert.deepEqual(await em(cena, 1400, 0, 350), ['andar:repetir0.0', 'andar:repetir0.0']);
    assert.equal(cena.estado.x, antes, 'marcha sem sair do lugar');
    // Um gesto curto num momento longo se repete.
    cena.demonstrar('pegar:repetir', 'andar:repetir');
    assert.deepEqual(await em(cena, 3000, 0, 350), ['pegar:repetir0.0', 'pegar:repetir0.0']);
    // Qualquer comando do palco volta ao normal, sem o parado da placa.
    cena.demonstrar('dano:umaVez', 'andar:repetir');
    cena.tocar('dano');
    assert.deepEqual(await em(cena, 5000, 0), ['dano0.0']);
    cena.atualizar(5300, 100);
    assert.equal(cena.estado.acao, 'parado');
});

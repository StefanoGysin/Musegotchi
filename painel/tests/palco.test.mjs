// Lógica da cena, sem página: modos dos gestos, direção, caminhada e respostas atrasadas.
import assert from 'node:assert/strict';
import test from 'node:test';
import {criarCena} from '../modulos/palco.js';
import {criarExibidor} from '../modulos/exibidor.js';
import {GESTOS, MODOS, direcaoMaisProxima} from '../modulos/ragnarok.js';

const area = {esquerda: 0, direita: 100, topo: 0, fundo: 100}, regras = {modos: MODOS, direcaoMaisProxima};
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

function exibidorDeTeste() {
    const feitos = [], pedidos = new Map();
    const abrir = id => new Promise((sim, nao) => pedidos.set(id, {sim: () => sim({id}), nao}));
    const exibir = criarExibidor({limpar: () => feitos.push('limpo'), mostrar: p => feitos.push(p), falhar: e => feitos.push(e.message)});
    return {feitos, pedidos, exibir: s => exibir({cabeca: null, chapeus: [], ...s}, abrir)};
}

test('a resposta atrasada de uma escolha antiga nunca aparece', async () => {
    const {feitos, pedidos, exibir} = exibidorDeTeste();
    const antigo = exibir({base: 'a'}), novo = exibir({base: 'b'});
    pedidos.get('b').sim();
    await novo;
    pedidos.get('a').sim();
    await antigo;
    assert.deepEqual(feitos.map(f => f.base?.id ?? f), ['limpo', 'limpo', 'b']);
});

test('a falha de uma escolha antiga não atrapalha a atual, e tirar a base cancela o pedido', async () => {
    const {feitos, pedidos, exibir} = exibidorDeTeste();
    const antigo = exibir({base: 'a'});
    await exibir({base: null});
    pedidos.get('a').nao(Error('velha'));
    await antigo;
    assert.deepEqual(feitos, ['limpo', 'limpo']);
});

test('uma peça com defeito impede o personagem inteiro', async () => {
    const {feitos, pedidos, exibir} = exibidorDeTeste();
    const pedido = exibir({base: 'a', chapeus: [{id: 'h', ocupacao: 'alto+meio'}]});
    pedidos.get('a').sim();
    pedidos.get('h').nao(Error('defeito em h'));
    await pedido;
    assert.deepEqual(feitos, ['limpo', 'defeito em h']);
});

test('o chapéu chega ao montador na vaga de desenho', async () => {
    const {feitos, pedidos, exibir} = exibidorDeTeste();
    const pedido = exibir({base: 'a', chapeus: [{id: 'h', ocupacao: 'meio+baixo'}]});
    pedidos.get('a').sim();
    pedidos.get('h').sim();
    await pedido;
    assert.deepEqual(feitos[1], {base: {id: 'a'}, cabeca: null, chapeus: {meio: {id: 'h'}}});
});

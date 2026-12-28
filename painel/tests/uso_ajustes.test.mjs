// A área “Na placa” na página inteira: tamanho, gestos e descanso do personagem em cena, do clique até o arquivo enviado.
import assert from 'node:assert/strict';
import test from 'node:test';
import {lerArquivo} from '../modulos/placa.js';
import {GESTOS, MOMENTOS} from '../modulos/ragnarok.js';
import {abrirAba, criarNavegador, esperar} from './apoio/aba.mjs';
import {criarPacote} from './apoio/colecao.mjs';
import {criarNavigatorSerial, criarPlaca} from './apoio/serial.mjs';

const pacote = criarPacote();
async function comPersonagem(id = '9001', navegador = criarNavegador(), opcoes = {}) {
    const a = await abrirAba(navegador, opcoes);
    await a.abrirPacote(pacote);
    if (id)
        await a.pegar(id);
    return a;
}
const mudar = (a, id, valor, evento = 'change') => { a.$(id).value = String(valor); a.$(id).disparar(evento); };
const tamanho = (a, decimos) => mudar(a, '#tamanho', decimos, 'input');
const gesto = (a, momento) => a.$('#gesto-' + momento);
const escolhido = a => [a.$('#valorDoTamanho').textContent, a.$('#valorDaPosicao').textContent, a.$('#descanso').value, ...MOMENTOS.map(m => gesto(a, m.chave).value)].join(' ');
const ver = (a, momento) => a.$(`.momento[data-momento="${momento}"] > button`);
const avisos = a => a.$('#avisosDaPrevia').children.map(l => l.textContent);
const PADRAO = '2,0× no centro 15 parado sentar preparar conjurar andar dano morrer pegar ataque1', MUDADO = '2,3× 8 para a direita, 4 para cima 0 parado sentar preparar conjurar andar dano morrer andar ataque1';
const mover = (a, para) => a.$('#mover').children.find(b => b.textContent === para).click();
const mudarTudo = a => { tamanho(a, 23); mover(a, '→'); mover(a, '→'); mover(a, '↑'); mudar(a, '#gesto-toque', 'andar'); mudar(a, '#descanso', 0); };

test('a área só aparece com um personagem em cena, com os nove momentos, e volta ao padrão', async () => {
    const a = await comPersonagem(null);
    assert.equal(a.$('#ajustes').hidden, true);
    await a.pegar('9001');
    assert.equal(a.$('#ajustes').hidden, false);
    assert.equal(escolhido(a), PADRAO);
    assert.deepEqual(a.$$('.momento').map(i => i.querySelector('label').textContent), MOMENTOS.map(m => m.nome));
    assert.deepEqual(gesto(a, 'toque').options.map(o => o.value), GESTOS.map(g => g.chave));
    assert.deepEqual([a.$('#tamanho').min, a.$('#tamanho').max, a.$('#marcasDoTamanho').children.length], [10, 40, 4]);
    assert.equal(a.$('#voltarAoPadrao').disabled, true);
    mudarTudo(a);
    assert.equal(escolhido(a), MUDADO);
    assert.equal(a.$('#tamanho').getAttribute('aria-valuetext'), '2,3×');
    a.$('#voltarAoPadrao').click();
    assert.deepEqual([escolhido(a), a.$('#voltarAoPadrao').disabled], [PADRAO, true]);
});

test('as escolhas sobrevivem a salvar, recarregar, exportar, importar e abrir uma montagem antiga', async () => {
    const navegador = criarNavegador(), a = await comPersonagem('9001', navegador);
    await a.salvar('Antiga');
    mudarTudo(a);
    // Recarregar sem salvar.
    const b = await abrirAba(navegador, {sessao: a.sessao});
    await b.abrirPacote(pacote);
    await b.pronta();
    assert.equal(escolhido(b), MUDADO);
    await b.salvar('Nova');
    b.noSalvo('Nova', 'Exportar');
    await b.sossego();
    const exportado = await b.global.exportado.text();
    b.noSalvo('Antiga', 'Abrir');
    await b.pronta();
    await esperar(() => escolhido(b) === PADRAO, 'a montagem antiga');
    await b.salvar('Antiga');
    assert.equal(b.pergunta(), null, 'a antiga não pede para salvar de novo');
    // Outro navegador recebe só o arquivo.
    const c = await comPersonagem('9008');
    c.entregar('#arquivoDaMontagem', new File([exportado], 'nova.json'));
    await esperar(() => c.nome() === 'Nova', 'importar');
    await c.pronta();
    assert.deepEqual([escolhido(c), c.lugares()], [MUDADO, '9001 - - - -']);
});

test('o arquivo enviado leva as escolhas, mudar não envia nada, e a página lembra de enviar de novo', async () => {
    const navegador = criarNavegador(), placa = criarPlaca();
    const a = await comPersonagem('9001', navegador, {janela: {navigator: {locks: navegador.locks, storage: {persist: async () => true}, serial: criarNavigatorSerial(placa)}}});
    const lembrete = () => a.$('#lembrete').hidden ? '' : a.$('#lembrete').textContent;
    a.digitar('Ana');
    mudarTudo(a);
    assert.equal(lembrete(), '', 'sem placa não há o que lembrar');
    a.$('#conectar').click();
    await esperar(() => a.$('#estadoDaPlaca').textContent.startsWith('Conectada'), 'conectar');
    assert.equal(lembrete(), '', 'a placa ainda não tem este');
    a.$('#enviar').click();
    await esperar(() => /está na placa/.test(a.mensagem()), 'enviar');
    const x = lerArquivo(placa.itens[0].corpo), toque = x.gestos[x.momentos.toque.gesto];
    assert.deepEqual([x.decimos, x.x, x.y, x.descansoS, toque.nome, toque.modo], [23, 8, -4, 0, 'andar', 'umaVez']);
    await a.sossego();
    assert.equal(lembrete(), '');
    const pedidos = placa.pedidos.length;
    tamanho(a, 30);
    assert.match(lembrete(), /^“Ana” já está na placa.*envie de novo/);
    a.digitar('Outra');
    assert.equal(lembrete(), '');
    a.digitar('Ana');
    await a.sossego();
    assert.equal(placa.pedidos.length, pedidos, 'nada foi para a placa');
    a.$('#enviar').click();
    await a.responder(true);
    await esperar(() => !lembrete() && placa.itens.length === 1 && lerArquivo(placa.itens[0].corpo).decimos === 30, 'enviar de novo');
});

test('os avisos mudam com o tamanho e não impedem salvar', async () => {
    const a = await comPersonagem();
    tamanho(a, 10);
    assert.deepEqual(avisos(a), []);
    // Uma peça que não cabe na tela nem em 1×.
    const largo = criarPacote({ajustarFicha: f => { if (f.id === '9001') f.acoes.forEach(x => x.movimentos.forEach(m => m.clipes.forEach(c => { c.sx = 30; c.sy = 10; }))); }});
    await a.abrirPacote(largo, 'largo.zip');
    await a.pronta();
    tamanho(a, 40);
    assert.match(avisos(a)[0], /^Vai ser cortado em todos os momentos\.$/);
    assert.equal(a.podeSalvar(), true);
});

test('gesto sem imagem aparece marcado, e o que já estava escolhido volta ao padrão com aviso', async () => {
    const a = await comPersonagem();
    mudar(a, '#gesto-toque', 'dano');
    assert.equal(gesto(a, 'toque').value, 'dano');
    // A base 9008, sozinha, não tem imagem em Dano.
    await a.pegar('9008');
    assert.equal(gesto(a, 'toque').value, 'pegar');
    assert.match(a.mensagem(), /não tem imagem em Dano: Toque voltou para Pegar\./);
    const opcao = gesto(a, 'toque').options.find(o => o.value === 'dano');
    assert.deepEqual([opcao.disabled, opcao.textContent], [true, 'Dano (sem imagem)']);
    // O padrão do momento de erro também é Dano: a placa usa o de parado, e a página diz.
    assert.deepEqual([gesto(a, 'erro').value, ver(a, 'erro').disabled, a.$('.momento[data-momento="erro"] > small').hidden], ['dano', true, false]);
});

test('um personagem que some só na primeira pose não quebra a área', async () => {
    const a = await abrirAba();
    // Parado e Sentar sem imagem no primeiro movimento, que é o que a placa mostra.
    await a.abrirPacote(criarPacote({ajustarFicha: f => { if (f.id === '9001') f.acoes.forEach((x, j) => { if (j < 8 || j >> 3 === 2) x.movimentos[0].clipes = []; }); }}));
    await a.pegar('9001');
    assert.equal(a.$('#ajustes').hidden, false);
    assert.equal(a.$('.momento[data-momento="parado"] > small').hidden, false);
    mudar(a, '#gesto-parado', 'andar');
    assert.equal(a.$('.momento[data-momento="parado"] > small').hidden, true);
});

test('a posição muda arrastando, pelas setas do teclado e pelos botões', async () => {
    const a = await comPersonagem(), previa = a.$('#previa'), onde = () => a.$('#valorDaPosicao').textContent, tecla = (key, resto) => previa.disparar('keydown', {key, ...resto});
    // A prévia tem metade do tamanho da tela da placa: 10 pixels de arrasto são 20 lá.
    previa.disparar('pointermove', {clientX: 50, clientY: 50});
    assert.equal(onde(), 'no centro', 'passar o mouse sem apertar não move');
    previa.disparar('pointerdown', {button: 0, pointerId: 1, clientX: 100, clientY: 100});
    previa.disparar('pointermove', {clientX: 90, clientY: 125});
    previa.disparar('pointermove', {clientX: 110, clientY: 115});
    previa.disparar('pointerup');
    previa.disparar('pointermove', {clientX: 0, clientY: 0});
    assert.equal(onde(), '20 para a direita, 30 para baixo');
    tecla('ArrowLeft');
    tecla('ArrowUp', {shiftKey: true});
    assert.equal(onde(), '18 para a direita, 10 para baixo');
    tecla('Tab');
    mover(a, 'Centralizar');
    assert.deepEqual([onde(), a.$('#voltarAoPadrao').disabled], ['no centro', true]);
    for (let i = 0; i < 12; i++)
        tecla('ArrowRight', {shiftKey: true});
    assert.equal(onde(), '200 para a direita');
    assert.deepEqual(avisos(a), []);
    for (let i = 0; i < 12; i++)
        tecla('ArrowDown', {shiftKey: true});
    assert.match(avisos(a).join(), /Vai ser cortado/);
});

test('Ver mostra o momento no palco como a placa toca, e trocar o gesto já mostra', async () => {
    const a = await comPersonagem(), pedidos = [], cena = a.cenas.at(-1);
    cena.demonstrar = (...x) => pedidos.push(x);
    ver(a, 'toque').click();
    mudar(a, '#gesto-parado', 'andar');
    ver(a, 'erro').click();
    ver(a, 'pensando').click();
    mudar(a, '#gesto-toqueDuplo', 'imovel1');
    assert.deepEqual(pedidos, [['pegar:umaVez', 'parado:olhar'], ['andar:repetir', 'andar:repetir'], ['dano:umaVez', 'andar:repetir'], ['conjurar:repetir', 'andar:repetir'], ['imovel1:posar', 'andar:repetir']]);
    assert.equal((await cena.fonte('imovel1:posar', 0)).reduce((s, q) => s + q.duracao, 0), 1000);
    // A linha embaixo do palco diz que momento é.
    cena.opcoes.informar({...cena.estado, acao: 'imovel1:posar', quadro: null});
    assert.match(a.$('#postura').textContent, /^Na placa, Toque duplo · Imóvel 1/);
    cena.opcoes.informar({...cena.estado, acao: 'andar:repetir', quadro: null});
    assert.match(a.$('#postura').textContent, /^Na placa, Parado · Andar/);
});

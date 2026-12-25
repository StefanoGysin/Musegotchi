// A área “Placa” na página inteira: do palco até a placa simulada, e a página sem Web Serial.
import assert from 'node:assert/strict';
import test from 'node:test';
import {lerArquivo} from '../modulos/placa.js';
import {abrirAba, criarNavegador, esperar} from './apoio/aba.mjs';
import {criarPacote} from './apoio/colecao.mjs';
import {criarNavigatorSerial, criarPlaca} from './apoio/serial.mjs';

const pacote = criarPacote();
async function comPlaca(opcoes, {permitida = false, ligar = true} = {}) {
    const navegador = criarNavegador(), placa = criarPlaca(opcoes), serial = criarNavigatorSerial(placa, {permitida});
    const a = await abrirAba(navegador, {janela: {navigator: {locks: navegador.locks, storage: {persist: async () => true}, serial}}});
    const estado = () => a.$('#estadoDaPlaca').textContent, naPlaca = () => a.$$('.naPlaca').map(i => i.querySelector('strong').textContent);
    const clicar = (nome, texto) => a.$$('.naPlaca').find(i => i.querySelector('strong').textContent === nome).querySelectorAll('button').find(b => b.textContent === texto).click();
    if (ligar) {
        a.$('#conectar').click();
        await esperar(() => estado().startsWith('Conectada'), 'conectar');
    }
    return {a, placa, serial, estado, naPlaca, clicar};
}
const montar = async a => { await a.abrirPacote(pacote); await a.pegar('9001'); };

test('montar, enviar, substituir, mostrar e apagar, só pela página', async () => {
    const {a, placa, naPlaca, clicar, estado} = await comPlaca({personagens: [{nome: 'Ana'}]});
    assert.match(estado(), /^Conectada\. Livres: 960 KB de 1,0 MB\.$/);
    assert.equal(a.$('#enviar').disabled, true);
    await montar(a);
    assert.equal(a.$('#enviar').disabled, false);
    // Sem nome, a página pergunta.
    a.$('#enviar').click();
    await a.responder(true, 'Bia <b>');
    await esperar(() => /está na placa/.test(a.mensagem()), 'enviar');
    assert.deepEqual(naPlaca(), ['Ana', 'Bia <b>']);
    assert.equal(a.nome(), 'Bia <b>');
    assert.equal(lerArquivo(placa.itens[1].corpo).nome, 'Bia <b>');
    assert.equal(a.$('#envio').hidden, true);
    assert.deepEqual(a.$$('.naPlaca').map(i => 'naTela' in i.dataset), [false, true]);

    a.$('#enviar').click();
    await esperar(a.pergunta, 'a pergunta');
    assert.match(a.pergunta(), /^“Bia <b>” já está na placa\. Substituir/);
    await a.responder(true);
    await esperar(() => /está na placa/.test(a.mensagem()), 'substituir');
    assert.equal(placa.itens.length, 2);

    clicar('Ana', 'Mostrar na tela');
    await esperar(() => placa.tela === placa.itens.find(p => p.nome === 'Ana').onde && !a.$('#conectar').disabled, 'mostrar');
    clicar('Ana', 'Apagar');
    await a.responder(true);
    await esperar(() => naPlaca().join() === 'Bia <b>', 'apagar');
});

test('durante o envio a página mostra quanto falta e deixa cancelar', async () => {
    const {a, placa} = await comPlaca();
    await montar(a);
    a.digitar('Bia');
    const vistos = [];
    placa.aoPedir = comando => {
        if (comando !== 'pedaco')
            return;
        vistos.push(a.$('#textoDoEnvio').textContent);
        if (vistos.length === 5)
            a.$('#cancelarEnvio').click();
    };
    a.$('#enviar').click();
    await esperar(() => /^Cancelei o envio de “Bia”/.test(a.mensagem()), 'cancelar');
    assert.match(vistos[4], /^Enviando “Bia”: \d+%/);
    assert.equal(placa.itens.length, 0);
    assert.equal(a.$('#envio').hidden, true);
    assert.equal(a.$('#enviar').disabled, false);
});

test('com a permissão dada antes, a página reconecta ao abrir, sem perguntar', async () => {
    const {estado, serial, naPlaca} = await comPlaca({personagens: [{nome: 'Ana'}]}, {permitida: true, ligar: false});
    await esperar(() => estado().startsWith('Conectada'), 'reconectar');
    assert.equal(serial.pedidos, 0);
    assert.deepEqual(naPlaca(), ['Ana']);
});

test('sem Web Serial, a área explica e o resto do painel funciona', async () => {
    const a = await abrirAba();
    assert.match(a.$('#estadoDaPlaca').textContent, /Chrome ou no Edge/);
    assert.equal(a.$('#conectar').hidden, true);
    assert.equal(a.$('#enviar').hidden, true);
    await montar(a);
    await a.salvar('Ana');
    assert.deepEqual(a.salvos(), ['Ana #9001']);
});

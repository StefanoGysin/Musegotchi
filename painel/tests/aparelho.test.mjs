// A área “Placa” com uma placa simulada: o que chega nela, o que a pessoa lê e o que fica depois de cada falha.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {criarAparelho} from '../modulos/aparelho.js';
import {criarPorta} from '../modulos/porta.js';
import {crc32} from '../modulos/zip.js';
import {criarNavigatorSerial, criarPlaca, criarRelogio} from './apoio/serial.mjs';

const amostra = new Uint8Array(await readFile(new URL('../../esp32/tests/vectors/personagem/inventado.mgp', import.meta.url)));
// O mesmo arquivo com outro nome e, se pedido, maior. O corpo a mais só importa para a contagem.
function arquivo(nome, bytes = amostra.length) {
    const b = new Uint8Array(bytes), v = new DataView(b.buffer);
    b.set(amostra);
    for (let i = amostra.length; i < bytes; i++)
        b[i] = i * 7;
    b.fill(0, 16, 64);
    b.set(new TextEncoder().encode(nome), 16);
    v.setUint32(8, bytes, true);
    v.setUint32(252, crc32(b.subarray(0, 252)), true);
    return b;
}

async function ligada(opcoes, {responder = () => true} = {}) {
    const placa = criarPlaca(opcoes), relogio = criarRelogio(), estados = [], ditos = [], perguntas = [], serial = criarNavigatorSerial(placa);
    const aparelho = criarAparelho({serial, relogio, abrirPorta: (s, o) => criarPorta(s, {...o, relogio}), tela: {
        mostrar: e => estados.push(e), dizer: t => t && ditos.push(t), erro: t => ditos.push('ERRO: ' + t),
        perguntar: async (t, b) => { perguntas.push([t, b]); return responder(t); }
    }});
    const conectou = await aparelho.conectar();
    return {placa, aparelho, estados, ditos, perguntas, serial, conectou, relogio, estado: () => aparelho.estado(), nomes: () => aparelho.estado().personagens.map(p => p.nome)};
}
const iguais = (a, b) => assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0);

test('conectar mostra o que está na placa e solta os sinais que a reiniciariam', async () => {
    const t = await ligada({personagens: [{nome: 'Ana'}, {nome: 'Zé “2” <b>'}, {nome: 'Ruim', serve: false}]});
    assert.equal(t.conectou, true);
    assert.deepEqual(t.nomes(), ['Ana', 'Zé “2” <b>', 'Ruim']);
    assert.equal(t.estado().personagens[2].serve, false);
    assert.equal(t.estado().tela, t.estado().personagens[0].onde);
    assert.deepEqual([t.estado().livre, t.estado().total], [13 * 65536, 16 * 65536]);
    assert.deepEqual(t.placa.serial.sinais.at(-1), {dataTerminalReady: false, requestToSend: false});
});

test('envio normal: chega igual, aparece na tela e nenhuma linha passa do que o console lê', async () => {
    const t = await ligada({personagens: [{nome: 'Ana'}]}), b = arquivo('Bia', 90000);
    assert.equal(await t.aparelho.enviar(b), true);
    iguais(t.placa.itens.find(p => p.nome === 'Bia').corpo, b);
    assert.deepEqual(t.nomes(), ['Ana', 'Bia']);
    assert.equal(t.estado().tela, t.estado().personagens[1].onde);
    assert.deepEqual(t.ditos, ['“Bia” está na placa e na tela dela.']);
    assert.equal(t.estado().envio, null);
    const feitos = t.estados.filter(e => e.envio).map(e => e.envio.feito);
    assert.ok(feitos.length > 100 && feitos.every((f, i) => !i || f >= feitos[i - 1]) && feitos.at(-1) === b.length);
    for (const l of t.placa.escritas.flatMap(e => e.split('\n')))
        assert.ok(l.length <= 1022, String(l.length));
});

test('se o começo da linha se perder, o resto não aperta nenhuma tecla do console', async () => {
    const t = await ligada();
    await t.aparelho.enviar(arquivo('Bia', 60000));
    const dados = t.placa.escritas.filter(e => /pedaco|comecar/.test(e)).map(e => e.trim().split(' ').at(-1));
    assert.ok(dados.length > 50);
    assert.doesNotMatch(dados.join(''), /[admpsuwz>]/);
});

test('pedaço perdido, estragado, repetido e resposta que não volta', async () => {
    const t = await ligada(), b = arquivo('Bia', 60000), {placa} = t;
    placa.aoPedir = (comando, n, linha) => {
        if (n === 10) return 'perder';
        if (n === 20) return 'calar';
        if (n === 30) placa.dizer(`\n@pers ${/pers (\d+)/.exec(linha)[1] - 1} {"recebido":99999}\n`);   // a de um pedido antigo
        if (n === 40) placa.dizer(`\n@pers ${/pers (\d+)/.exec(linha)[1]} {"erro":"pedaco","recebido":${placa.envio.recebido}}\n`);
        if (n === 50) placa.dizer(`\n@pers ${/pers (\d+)/.exec(linha)[1]} {"receb\n`);
    };
    assert.equal(await t.aparelho.enviar(b), true);
    iguais(placa.itens[0].corpo, b);
});

test('o log no meio, mesmo partido em qualquer byte, não atrapalha nem aparece', async () => {
    const t = await ligada({personagens: [{nome: 'Ação'}]}), b = arquivo('Bia', 30000), dizer = t.placa.dizer;
    t.placa.dizer = texto => dizer('I (1) wifi: senha-da-rede' + texto + '\x1b[0mW (2) outra coisa\n', 7);
    assert.equal(await t.aparelho.enviar(b), true);
    iguais(t.placa.itens[1].corpo, b);
    assert.deepEqual(t.nomes(), ['Ação', 'Bia']);
    assert.doesNotMatch(JSON.stringify([t.estados, t.ditos]), /senha-da-rede/);
});

test('com o Muse conversando o envio pausa e depois continua sozinho', async () => {
    const t = await ligada(), b = arquivo('Bia', 60000);
    t.placa.aoPedir = (_, n) => { if (n === 20) t.placa.repouso = false; if (n === 60) t.placa.repouso = true; };
    assert.equal(await t.aparelho.enviar(b), true);
    iguais(t.placa.itens[0].corpo, b);
    const pausas = t.estados.filter(e => e.envio).map(e => e.envio.pausa);
    assert.ok(pausas.includes(true) && pausas.at(-1) === false);
    assert.equal(new Set(t.estados.filter(e => e.envio?.pausa).map(e => e.envio.feito)).size, 1);
});

test('dá para cancelar no meio e também durante a pausa', async () => {
    for (const pausar of [false, true]) {
        const t = await ligada({personagens: [{nome: 'Ana'}]});
        t.placa.aoPedir = (_, n) => { if (n === 20) { t.placa.repouso = !pausar; t.aparelho.cancelar(); } };
        assert.equal(await t.aparelho.enviar(arquivo('Bia', 60000)), false);
        assert.equal(t.placa.envio, null);
        assert.deepEqual(t.nomes(), ['Ana']);
        assert.match(t.ditos.at(-1), /^Cancelei o envio de “Bia”/);
        assert.equal(t.estado().ocupada, false);
    }
});

test('cabo solto no meio: explica, os outros ficam, e com o cabo de volta dá para enviar de novo', async () => {
    const t = await ligada({personagens: [{nome: 'Ana'}]}), b = arquivo('Bia', 60000);
    t.placa.aoPedir = (_, n) => { if (n === 20) t.placa.soltarCabo(); };
    assert.equal(await t.aparelho.enviar(b), false);
    assert.match(t.ditos.at(-1), /^ERRO: O cabo soltou no meio do envio de “Bia”\. Os outros personagens continuam/);
    assert.equal(t.estado().situacao, 'desligada');
    assert.equal(t.estado().envio, null);
    t.placa.aoPedir = () => {};
    await t.aparelho.cabo();
    assert.equal(t.estado().situacao, 'ligada');
    assert.deepEqual(t.nomes(), ['Ana']);
    assert.equal(await t.aparelho.enviar(b), true);
    iguais(t.placa.itens[1].corpo, b);
});

test('quem desconectou de propósito não é reconectado quando o cabo volta', async () => {
    const t = await ligada();
    await t.aparelho.desconectar();
    await t.aparelho.cabo();
    assert.equal(t.estado().situacao, 'desligada');
    assert.equal(t.placa.serial.abertura, 1);
});

test('a placa que reiniciou no meio pede para enviar de novo, e a que emudeceu é solta', async () => {
    const t = await ligada();
    t.placa.aoPedir = (_, n) => { if (n === 20) t.placa.reiniciar(); };
    assert.equal(await t.aparelho.enviar(arquivo('Bia', 60000)), false);
    assert.match(t.ditos.at(-1), /reiniciou ou desistiu/);
    assert.equal(t.estado().situacao, 'ligada');
    t.placa.aoPedir = (_, n) => n > 40 ? 'perder' : undefined;
    assert.equal(await t.aparelho.enviar(arquivo('Bia', 60000)), false);
    assert.match(t.ditos.at(-1), /parou de responder/);
    assert.equal(t.estado().situacao, 'desligada');
});

test('porta ocupada, placa muda, outro firmware e outra versão têm cada um a sua explicação', async () => {
    for (const [opcoes, frase] of [[{ocupada: true}, /Feche outra aba do painel ou outro programa/], [{muda: true}, /não respondeu/],
        [{firmware: false}, /não recebe personagens pelo painel/], [{protocolo: 2}, /versões diferentes/]]) {
        const t = await ligada(opcoes);
        assert.equal(t.conectou, false);
        assert.equal(t.estado().situacao, 'desligada');
        assert.match(t.estado().aviso, frase);
        assert.doesNotMatch(JSON.stringify(t.estados), /segredo/);
    }
});

test('sem espaço: diz quanto falta e não manda nada, nem quando o livre está dividido', async () => {
    const t = await ligada({blocos: 4, personagens: [{nome: 'A'}, {nome: 'B'}, {nome: 'C'}]});
    assert.equal(await t.aparelho.enviar(arquivo('Bia', 100000)), false);
    assert.match(t.ditos.at(-1), /Não cabe: este personagem ocupa 128 KB e só há 64 KB livres\. Apague/);
    assert.equal(await t.aparelho.apagar(t.estado().personagens[1].onde), true);
    assert.equal(await t.aparelho.enviar(arquivo('Bia', 100000)), false);
    assert.match(t.ditos.at(-1), /dividido/);
    assert.ok(!t.placa.pedidos.includes('comecar'));
});

test('substituir pede confirmação, e o antigo só sai com o novo inteiro', async () => {
    let sim = false;
    const t = await ligada({personagens: [{nome: 'Bia'}]}, {responder: () => sim}), antigo = t.placa.itens[0], b = arquivo('Bia', 60000);
    assert.equal(await t.aparelho.enviar(b), false);
    assert.deepEqual(t.perguntas[0], ['“Bia” já está na placa. Substituir pelo que está no palco?', 'Substituir']);
    assert.ok(!t.placa.pedidos.includes('comecar'));
    sim = true;
    t.placa.aoPedir = comando => { if (comando !== 'lista') assert.ok(t.placa.itens.includes(antigo)); };
    assert.equal(await t.aparelho.enviar(b), true);
    assert.deepEqual(t.nomes(), ['Bia']);
    iguais(t.placa.itens[0].corpo, b);
});

test('o arquivo recusado mostra o motivo da placa', async () => {
    const t = await ligada({personagens: [{nome: 'Ana'}]});
    t.placa.recusar = 'conteúdo danificado (CRC)';
    assert.equal(await t.aparelho.enviar(arquivo('Bia')), false);
    assert.equal(t.ditos.at(-1), 'ERRO: A placa recusou o personagem: conteúdo danificado (CRC).');
    assert.deepEqual(t.nomes(), ['Ana']);
});

test('apagar confirma com o nome, e uma resposta perdida não vira erro', async () => {
    let sim = false;
    const t = await ligada({personagens: [{nome: 'Ana'}, {nome: 'Bia'}]}, {responder: () => sim}), [ana, bia] = t.estado().personagens;
    assert.equal(await t.aparelho.apagar(ana.onde), false);
    assert.deepEqual(t.perguntas[0], ['Apagar “Ana” da placa? Não dá para desfazer.', 'Apagar']);
    assert.equal(t.placa.itens.length, 2);
    sim = true;
    let calou = false;
    t.placa.aoPedir = comando => { if (comando === 'apagar' && !calou) { calou = true; return 'calar'; } };
    assert.equal(await t.aparelho.apagar(ana.onde), true);
    assert.deepEqual(t.nomes(), ['Bia']);
    assert.equal(t.ditos.at(-1), 'Apaguei “Ana” da placa.');
    t.placa.itens.length = 0;
    assert.equal(await t.aparelho.apagar(bia.onde), false);
    assert.match(t.ditos.at(-1), /não está mais na placa/);
});

test('mostrar na tela troca o personagem, e só uma ação corre por vez', async () => {
    const t = await ligada({personagens: [{nome: 'Ana'}, {nome: 'Bia'}]}), [ana, bia] = t.estado().personagens;
    const primeira = t.aparelho.mostrar(bia.onde), segunda = t.aparelho.mostrar(ana.onde);
    assert.deepEqual([await primeira, await segunda], [true, false]);
    assert.equal(t.estado().tela, bia.onde);
});

// As escolhas para a placa: o que entra na montagem, o que volta dela e o que acontece com o que o painel não reconhece.
import assert from 'node:assert/strict';
import test from 'node:test';
import {PADRAO, comGesto, comPosicao, ehPadrao, gestoDe, lerEscolhas, paraMontagem} from '../modulos/escolhas.js';
import {abrirMontagem, criarArmario, criarMontagem, lerMontagem, textoDeExportacao} from '../modulos/personagens.js';
import {criarRascunho} from '../modulos/rascunho.js';
import {criarArmazem} from './apoio/aba.mjs';

const entradas = new Map([['1', {id: '1', tipo: 'corpos', nome: 'n1', sexo: 'masculino', ocupacoes: [], sha256: 'a'}]]);
const selecao = {base: '1', cabeca: null, chapeus: []};
const TODAS = {decimos: 23, x: 12, y: -30, momentos: {pensando: 'andar', toque: 'ataque2'}, descansoS: 0};

test('só o que é diferente do padrão entra na montagem', () => {
    assert.equal(paraMontagem(PADRAO), undefined);
    assert.deepEqual(paraMontagem(TODAS), {tamanho: 2.3, posicao: [12, -30], momentos: {pensando: 'andar', toque: 'ataque2'}, descanso: 0});
    assert.deepEqual(paraMontagem({...PADRAO, decimos: 30}), {tamanho: 3});
    // Ir e voltar ao padrão não deixa rastro, e a ordem dos cliques não muda o texto.
    const trocada = comGesto(comGesto(PADRAO, 'toque', 'ataque2'), 'pensando', 'andar');
    assert.equal(JSON.stringify(trocada.momentos), JSON.stringify(TODAS.momentos));
    assert.ok(ehPadrao(comGesto(comGesto(PADRAO, 'toque', 'ataque2'), 'toque', 'pegar')));
    assert.deepEqual([gestoDe(trocada, 'toque'), gestoDe(trocada, 'erro')], ['ataque2', 'dano']);
});

test('a posição anda em pixels pares, para no limite e volta ao centro sem deixar rastro', () => {
    const em = (x, y) => { const e = comPosicao(PADRAO, x, y); return [e.x, e.y]; };
    assert.deepEqual([em(12, -30), em(3.2, -6.9), em(999, -999), em(0.4, -0.4)], [[12, -30], [4, -6], [200, -200], [0, 0]]);
    assert.ok(ehPadrao(comPosicao(comPosicao(PADRAO, 12, -30), 0, 0)));
    assert.deepEqual(paraMontagem(comPosicao(PADRAO, 0, -200)), {posicao: [0, -200]});
});

test('todo tamanho da barra vai e volta igual', () => {
    for (let decimos = 10; decimos <= 40; decimos++)
        assert.deepEqual(lerEscolhas(JSON.parse(JSON.stringify(paraMontagem({...PADRAO, decimos}) ?? null)) ?? undefined), {escolhas: {...PADRAO, decimos}, aviso: ''});
});

test('a montagem antiga abre com o padrão e continua com o mesmo texto', () => {
    const antiga = '{"formato":"musegotchi-montagem","versao":1,"nome":"Ana","base":{"id":"1","tipo":"corpos","nome":"n1","sexo":"masculino","sha256":"a"},"cabeca":null,"chapeus":[]}';
    const {montagem, escolhas, aviso} = abrirMontagem(antiga);
    assert.deepEqual([escolhas, aviso], [PADRAO, '']);
    assert.equal(JSON.stringify(montagem), antiga);
    assert.equal(JSON.stringify(criarMontagem('Ana', selecao, entradas)), antiga, 'salvar de novo sem mudar nada não muda o salvo');
});

test('as escolhas passam por salvar, renomear, exportar, importar e pelo rascunho', async () => {
    const armario = criarArmario(criarArmazem()), montagem = criarMontagem('Ana', selecao, entradas, TODAS);
    const salvo = await armario.criar(montagem), renomeado = await armario.renomear(salvo, 'Bia');
    const importado = await armario.importar(lerMontagem(textoDeExportacao(renomeado.montagem)));
    for (const r of [salvo, renomeado, importado, armario.ler(importado.chave)])
        assert.deepEqual([r.escolhas, r.aviso], [TODAS, '']);
    const aba = criarArmazem(), geral = criarArmazem();
    criarRascunho({aba, geral}).anotar({nome: 'Ana', aberto: null, pecas: montagem, escolhas: TODAS});
    assert.deepEqual(criarRascunho({aba, geral}).ler().escolhas, TODAS);
});

test('o que não é reconhecido vira o padrão com aviso, e o resto vale', () => {
    const casos = [
        [{tamanho: 9, descanso: 30}, {...PADRAO, descansoS: 30}, /o tamanho/], [{tamanho: 2.34}, PADRAO, /o tamanho/], [{tamanho: '3'}, PADRAO, /o tamanho/],
        [{tamanho: null}, PADRAO, /o tamanho/], [{descanso: 7}, PADRAO, /o descanso/], [{descanso: '15'}, PADRAO, /o descanso/],
        [{posicao: [500, 0]}, PADRAO, /a posição/], [{posicao: [3, 0]}, PADRAO, /a posição/], [{posicao: 12, tamanho: 3}, {...PADRAO, decimos: 30}, /a posição/], [{posicao: ['2', 0]}, PADRAO, /a posição/], [{posicao: [2]}, PADRAO, /a posição/],
        [{momentos: {toque: 'voar', erro: 'andar'}}, {...PADRAO, momentos: {erro: 'andar'}}, /o gesto de Toque/], [{momentos: {toque: ['andar']}}, PADRAO, /o gesto de Toque/],
        [{momentos: {dancando: 'andar'}}, PADRAO, /um momento/], [{momentos: 'andar'}, PADRAO, /os gestos/], [{momentos: {constructor: 'andar', toque: 'constructor'}}, PADRAO, /um momento e o gesto de Toque/],
        [{cor: 'azul', tamanho: 3}, {...PADRAO, decimos: 30}, /uma escolha/], ['grande', PADRAO, /as escolhas/], [[], PADRAO, /as escolhas/], [null, PADRAO, /as escolhas/]
    ];
    for (const [placa, escolhas, aviso] of casos) {
        const lido = lerEscolhas(placa);
        assert.deepEqual(lido.escolhas, escolhas, JSON.stringify(placa));
        assert.match(lido.aviso, aviso);
        assert.match(lido.aviso, /usei o padrão\.$/);
    }
});

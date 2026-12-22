// A montagem da tela depois de recarregar: volta inteira, por aba, e sem encostar nos personagens salvos.
import assert from 'node:assert/strict';
import test from 'node:test';
import {ErroDeMontagem, criarArmario, criarMontagem, marcarPecas, resolver} from '../modulos/personagens.js';
import {criarRascunho} from '../modulos/rascunho.js';

const peca = (id, tipo, ...ocupacoes) => [id, {id, tipo, sexo: 'masculino', nome: 'n' + id, ocupacoes, sha256: id.repeat(4)}];
const entradas = new Map([peca('1', 'corpos'), peca('3', 'cabecas'), peca('15', 'chapeus')]);
const selecao = {base: '1', cabeca: '3', chapeus: [{id: '15', ocupacao: 'baixo'}]};

function armazemFalso() {
    const m = new Map();
    return {get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.get(k) ?? null,
        setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); }};
}
const estado = (s, nome = '', aberto = null) => ({nome, aberto, pecas: marcarPecas(s, entradas)});

test('a montagem não salva volta inteira depois de recarregar', () => {
    const aba = armazemFalso(), geral = armazemFalso();
    criarRascunho({aba, geral}).anotar(estado(selecao, 'Zé', 'k1'));
    const lido = criarRascunho({aba, geral}).ler();
    assert.deepEqual([lido.nome, lido.aberto], ['Zé', 'k1']);
    assert.deepEqual(resolver(lido.pecas, entradas), {selecao, mudadas: []});
});

test('volta também sem base ou vazia, como estava', () => {
    for (const s of [{base: null, cabeca: '3', chapeus: []}, {base: null, cabeca: null, chapeus: []}]) {
        const aba = armazemFalso();
        criarRascunho({aba, geral: armazemFalso()}).anotar(estado(s));
        assert.deepEqual(resolver(criarRascunho({aba, geral: armazemFalso()}).ler().pecas, entradas).selecao, s);
    }
    assert.equal(criarRascunho({aba: armazemFalso(), geral: armazemFalso()}).ler(), null);
});

test('cada aba volta com a sua, e a aba nova traz a última', () => {
    const a = armazemFalso(), b = armazemFalso(), geral = armazemFalso();
    criarRascunho({aba: a, geral}).anotar(estado(selecao, 'A'));
    criarRascunho({aba: b, geral}).anotar(estado(selecao, 'B'));
    assert.equal(criarRascunho({aba: a, geral}).ler().nome, 'A');
    assert.equal(criarRascunho({aba: armazemFalso(), geral}).ler().nome, 'B');
});

test('o rascunho não altera nem aparece entre os personagens salvos', async () => {
    const geral = armazemFalso(), armario = criarArmario(geral);
    const {chave} = await armario.criar(criarMontagem('Ana', selecao, entradas)), antes = JSON.stringify(armario.listar());
    criarRascunho({aba: armazemFalso(), geral}).anotar(estado({...selecao, cabeca: null, chapeus: []}, 'Ana', chave));
    assert.equal(JSON.stringify(armario.listar()), antes);
});

test('rascunho ilegível avisa em vez de voltar vazio em silêncio', () => {
    for (const texto of ['{', 'null', '{"versao":2}', '{"versao":1,"nome":"a","aberto":null,"pecas":{"base":{"id":"1"},"cabeca":null,"chapeus":[]}}']) {
        const aba = armazemFalso();
        aba.setItem('musegotchi.rascunho', texto);
        assert.throws(() => criarRascunho({aba, geral: armazemFalso()}).ler(), ErroDeMontagem);
    }
});

test('sem espaço para guardar, a montagem segue valendo na tela e nenhuma antiga volta no lugar', () => {
    const aba = armazemFalso(), rascunho = criarRascunho({aba, geral: armazemFalso()});
    rascunho.anotar(estado(selecao, 'velha'));
    aba.setItem = () => { throw new DOMException('cheio', 'QuotaExceededError'); };
    rascunho.anotar(estado(selecao, 'nova'));
    assert.equal(rascunho.ler().nome, 'nova');
    assert.equal(criarRascunho({aba, geral: armazemFalso()}).ler(), null);
});

test('a aba nova adota uma cópia, e outra aba não a troca depois', () => {
    const geral = armazemFalso(), nova = armazemFalso();
    criarRascunho({aba: armazemFalso(), geral}).anotar(estado(selecao, 'A', 'k1'));
    const rascunho = criarRascunho({aba: nova, geral});
    assert.equal(rascunho.ler().nome, 'A');
    criarRascunho({aba: armazemFalso(), geral}).anotar(estado({...selecao, cabeca: null}, 'B', 'k2'));
    for (const r of [rascunho, criarRascunho({aba: nova, geral})])
        assert.deepEqual([r.ler().nome, r.ler().aberto, r.ler().pecas.cabeca.id], ['A', 'k1', '3']);
});

test('um rascunho que não daria para ler não substitui o anterior', () => {
    const aba = armazemFalso(), rascunho = criarRascunho({aba, geral: armazemFalso()});
    rascunho.anotar(estado(selecao, 'boa'));
    assert.throws(() => rascunho.anotar({nome: 'ruim', aberto: null, pecas: {base: {id: 'x'}, cabeca: null, chapeus: []}}), ErroDeMontagem);
    assert.equal(rascunho.ler().nome, 'boa');
    assert.equal(criarRascunho({aba, geral: armazemFalso()}).ler().nome, 'boa');
});

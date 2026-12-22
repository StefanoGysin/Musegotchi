// Vagas, conflitos, sexo e procura, com as regras do montador do ro-sprites.
import assert from 'node:assert/strict';
import test from 'node:test';
import {VAZIA, bloqueio, despir, indisponivel, ocupacoesPossiveis, problemas, procurar, vagaDeDesenho, vestir} from '../modulos/roupas.js';
import {frasesDeAviso, direcaoMaisProxima, indiceDaAcao} from '../modulos/ragnarok.js';

const peca = (id, tipo, sexo, ...ocupacoes) => [id, {id, tipo, sexo, nome: 'n' + id, ocupacoes, avisos: {}}];
const entradas = new Map([
    peca('1', 'corpos', 'masculino'), peca('2', 'corpos', 'feminino'), peca('3', 'cabecas', 'masculino'), peca('4', 'montarias', 'masculino'),
    peca('10', 'chapeus', '', 'alto'), peca('11', 'chapeus', '', 'meio'), peca('12', 'chapeus', 'masculino', 'baixo'),
    peca('13', 'chapeus', '', 'alto+meio'), peca('14', 'chapeus', '', 'alto', 'alto+meio'), peca('15', 'chapeus', ''),
    peca('16', 'chapeus', '', 'alto'), peca('17', 'chapeus', '', 'alto+meio+baixo'), peca('20', 'capas', '')
]);
const montar = (...passos) => passos.reduce((s, [id, ocupacao]) => vestir(s, entradas.get(id), entradas, ocupacao).selecao, VAZIA);

test('chapéu de uma vaga troca com outro da mesma vaga', () => {
    const {selecao, tirados} = vestir(montar(['1'], ['10', 'alto']), entradas.get('16'), entradas, 'alto');
    assert.deepEqual(selecao.chapeus, [{id: '16', ocupacao: 'alto'}]);
    assert.deepEqual(tirados, []);
});

test('chapéu combinado reserva as vagas, e o conflito é recusado', () => {
    const s = montar(['1'], ['13', 'alto+meio']);
    assert.throws(() => vestir(s, entradas.get('11'), entradas, 'meio'), /ocupada por #13 · n13/);
    assert.equal(bloqueio(s, '12', 'baixo'), null);
    const dois = montar(['1'], ['10', 'alto'], ['11', 'meio']);
    assert.throws(() => vestir(dois, entradas.get('13'), entradas, 'alto+meio'), /ocupada/);
    const {selecao, tirados} = vestir(montar(['1'], ['11', 'meio']), entradas.get('13'), entradas, 'alto+meio');
    assert.deepEqual(selecao.chapeus.map(c => c.id), ['13']);
    assert.deepEqual(tirados, ['11'], 'quem saiu é informado');
});

test('o desenho fica na primeira vaga ocupada: alto, meio, baixo', () => {
    assert.deepEqual(['alto+meio', 'meio+baixo', 'baixo', 'alto+meio+baixo'].map(vagaDeDesenho), ['alto', 'meio', 'baixo', 'alto']);
});

test('chapéu sem vaga conhecida aceita qualquer uma, e mudar de vaga não duplica', () => {
    assert.deepEqual(ocupacoesPossiveis(entradas.get('15')), ['alto', 'meio', 'baixo']);
    const s = montar(['1'], ['15', 'alto'], ['15', 'baixo']);
    assert.deepEqual(s.chapeus, [{id: '15', ocupacao: 'baixo'}]);
    assert.throws(() => vestir(VAZIA, entradas.get('15'), entradas, 'alto+meio'), /Escolha uma vaga/);
    assert.throws(() => vestir(VAZIA, entradas.get('14'), entradas, undefined), /Escolha uma vaga/);
});

test('a base manda no sexo', () => {
    const s = montar(['1'], ['3'], ['12', 'baixo'], ['10', 'alto']);
    const {selecao, tirados} = vestir(s, entradas.get('2'), entradas);
    assert.deepEqual(selecao, {base: '2', cabeca: null, chapeus: [{id: '10', ocupacao: 'alto'}]});
    assert.deepEqual(tirados, ['3', '12']);
    assert.throws(() => vestir(selecao, entradas.get('3'), entradas), /sexo masculino, e o personagem é feminino/);
    assert.equal(vestir(s, entradas.get('4'), entradas).selecao.base, '4', 'montaria ocupa o lugar do corpo');
});

test('tirar uma peça preserva as outras', () => {
    const s = montar(['1'], ['3'], ['10', 'alto']);
    assert.deepEqual(despir(s, '3'), {base: '1', cabeca: null, chapeus: [{id: '10', ocupacao: 'alto'}]});
});

test('tipo, vaga ou sexo desconhecido torna só a peça indisponível', () => {
    assert.match(indisponivel(entradas.get('20')), /não conhece o tipo “capas”/);
    assert.match(indisponivel({tipo: 'chapeus', sexo: '', ocupacoes: ['alto+capa']}), /vaga/);
    assert.match(indisponivel({tipo: 'corpos', sexo: 'x', ocupacoes: []}), /sexo/);
    assert.equal(indisponivel({tipo: 'constructor', sexo: '', ocupacoes: []}) === null, false);
    assert.equal(indisponivel(entradas.get('1')), null);
});

test('seleção vinda de fora: cada incoerência aparece', () => {
    const ver = (base, cabeca, ...chapeus) => problemas({base, cabeca, chapeus: chapeus.map(([id, ocupacao]) => ({id, ocupacao}))}, entradas).join('|');
    assert.equal(ver('1', '3', ['10', 'alto'], ['15', 'meio']), '');
    assert.match(ver('99', null), /#99: não existe/);
    assert.match(ver('3', null), /#3: é de outro tipo/);
    assert.match(ver('2', '3'), /#3: o sexo não combina/);
    assert.match(ver('1', null, ['10', 'meio']), /#10: não pode ocupar/);
    assert.match(ver('1', null, ['13', 'alto+meio'], ['11', 'meio']), /#11: a vaga “meio” já está ocupada/);
    assert.match(ver('1', null, ['15', 'alto'], ['15', 'meio']), /#15: o chapéu está repetido/);
});

test('procura por nome, número, tipo e sexo', () => {
    const achar = f => procurar([...entradas.values()], f).map(p => p.id);
    assert.deepEqual(achar({termo: '#13'}), ['13']);
    assert.deepEqual(achar({termo: ' N17 '}), ['17']);
    assert.deepEqual(achar({tipo: 'corpos', sexo: 'feminino'}), ['2']);
    assert.ok(achar({tipo: 'chapeus', sexo: 'feminino'}).includes('10'), 'chapéu sem sexo serve para os dois');
    assert.ok(!achar({tipo: 'chapeus', sexo: 'feminino'}).includes('12'));
});

test('direções e índice da ação seguem a ordem do ACT', () => {
    assert.deepEqual([[0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1]].map(v => direcaoMaisProxima(...v)), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.equal(indiceDaAcao('pegar', 4), 28);
    assert.equal(indiceDaAcao('conjurar', 7), 103);
});

test('avisos do pacote viram frases, e o desconhecido não some', () => {
    const frases = frasesDeAviso({acoes_ausentes: [48, 49, 80], vaga_manual: ['x'], rle: [], constructor: [1]});
    assert.match(frases[0], /Dano, Ataque 2/);
    assert.match(frases[1], /não conhece: constructor/);
    assert.equal(frases.length, 2);
});

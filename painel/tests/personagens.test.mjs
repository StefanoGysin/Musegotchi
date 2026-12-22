// Personagens salvos e montagens em arquivo: o que entra, o que é recusado e o que nunca se perde.
import assert from 'node:assert/strict';
import test from 'node:test';
import {ErroDeMontagem, criarArmario, criarMontagem, lerMontagem, resolver} from '../modulos/personagens.js';

const peca = (id, tipo, sexo, ...ocupacoes) => [id, {id, tipo, sexo, nome: 'n' + id, ocupacoes, sha256: id.repeat(4)}];
const entradas = new Map([peca('1', 'corpos', 'masculino'), peca('3', 'cabecas', 'masculino'), peca('10', 'chapeus', '', 'alto'), peca('15', 'chapeus', '')]);
const selecao = {base: '1', cabeca: '3', chapeus: [{id: '15', ocupacao: 'baixo'}, {id: '10', ocupacao: 'alto'}]};

function armazemFalso() {
    const m = new Map();
    return {m, get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.get(k) ?? null,
        setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); }};
}
const recusa = (f, texto) => assert.throws(f, erro => erro instanceof ErroDeMontagem && texto.test(erro.message) || assert.fail(erro));

test('salvar, exportar e importar devolvem a mesma seleção', () => {
    const lida = lerMontagem(JSON.stringify(criarMontagem('  Zé   do\tMato ', selecao, entradas)));
    assert.equal(lida.nome, 'Zé do Mato');
    assert.deepEqual(resolver(lida, entradas), {selecao, mudadas: []});
});

test('montagem inválida é recusada com o motivo', () => {
    const boa = criarMontagem('a', selecao, entradas);
    const com = mudar => { const m = structuredClone(boa); mudar(m); return () => lerMontagem(JSON.stringify(m)); };
    recusa(() => lerMontagem('{"formato":'), /não consegui ler/);
    recusa(() => lerMontagem('[]'), /não é uma montagem do painel/);
    recusa(() => lerMontagem('null'), /não é uma montagem do painel/);
    recusa(() => lerMontagem(' '.repeat(70000)), /grande demais/);
    recusa(com(m => { m.versao = 2; }), /versão 2/);
    recusa(com(m => { m.nome = '  '; }), /nome/);
    recusa(com(m => { m.nome = 'x'.repeat(61); }), /60 letras/);
    recusa(com(m => { m.base = null; }), /base inválida/);
    recusa(com(m => { m.base.id = 1; }), /base inválida/);
    recusa(com(m => { delete m.cabeca; }), /incompleta/);
    recusa(com(m => { m.chapeus = {}; }), /incompleta/);
    recusa(com(m => { delete m.chapeus[1].ocupacao; }), /chapéu 2 sem vaga/);
    recusa(() => criarMontagem('a', {base: null, cabeca: '3', chapeus: []}, entradas), /Escolha um corpo/);
});

test('peça ausente, número de outra peça e vaga impossível impedem abrir', () => {
    const montagem = criarMontagem('a', selecao, entradas);
    const sem = new Map(entradas);
    sem.delete('3');
    sem.delete('10');
    recusa(() => resolver(montagem, sem), /não tem as peças #3 · n3, #10 · n10/);
    const trocado = new Map(entradas).set('1', {...entradas.get('1'), nome: 'outro'});
    recusa(() => resolver(montagem, trocado), /#1 era n1 e agora é outro/);
    recusa(() => resolver({...montagem, chapeus: [{...montagem.chapeus[1], ocupacao: 'meio'}]}, entradas), /#10: não pode ocupar/);
    const refeito = new Map(entradas).set('10', {...entradas.get('10'), sha256: 'z'});
    assert.deepEqual(resolver(montagem, refeito).mudadas, ['10'], 'conteúdo novo abre, com aviso');
});

test('o armário guarda vários, renomeia, apaga e não aceita nome repetido', () => {
    const armazem = armazemFalso(), armario = criarArmario(armazem);
    armazem.setItem('outra.coisa', 'x');
    const ana = armario.salvar(criarMontagem('Ana', selecao, entradas));
    const bia = armario.salvar(criarMontagem('Bia', {...selecao, cabeca: null}, entradas));
    assert.deepEqual(armario.listar().map(p => p.nome), ['Ana', 'Bia']);
    recusa(() => armario.salvar(criarMontagem('ana', selecao, entradas)), /Já existe um personagem chamado “Ana”/);
    recusa(() => armario.renomear(bia, 'Ana'), /Já existe/);
    recusa(() => armario.renomear(bia, ' '), /nome/);
    armario.renomear(bia, 'Bianca');
    assert.equal(armario.listar()[1].montagem.cabeca, null, 'renomear não mexe nas peças');
    armario.salvar(criarMontagem('Ana', {...selecao, chapeus: []}, entradas), ana);
    assert.equal(armario.listar().length, 2);
    armario.apagar(ana);
    assert.deepEqual(armario.listar().map(p => p.nome), ['Bianca']);
    assert.equal(armazem.getItem('outra.coisa'), 'x');
});

test('importar nunca substitui', () => {
    const armario = criarArmario(armazemFalso()), montagem = criarMontagem('Ana', selecao, entradas);
    assert.deepEqual([1, 2, 3].map(() => armario.importar(montagem).nome), ['Ana', 'Ana (2)', 'Ana (3)']);
    const longo = {...montagem, nome: 'x'.repeat(60)};
    armario.importar(longo);
    const {chave} = armario.importar(longo);
    assert.ok(armario.listar().find(p => p.chave === chave).montagem, 'o nome numerado continua legível');
});

test('registro ilegível aparece, continua guardado e não esconde os outros', () => {
    const armazem = armazemFalso(), armario = criarArmario(armazem);
    armario.salvar(criarMontagem('Ana', selecao, entradas));
    armazem.setItem('musegotchi.personagem.ruim', '{quebrado');
    const lista = armario.listar();
    assert.equal(lista.length, 2);
    assert.match(lista.find(p => p.chave === 'ruim').erro, /não consegui ler/);
    assert.equal(armazem.getItem('musegotchi.personagem.ruim'), '{quebrado');
    recusa(() => armario.renomear('ruim', 'x'), /não pode ser renomeado/);
});

test('falta de espaço vira mensagem e preserva o que havia', () => {
    const armazem = armazemFalso(), armario = criarArmario(armazem);
    const chave = armario.salvar(criarMontagem('Ana', selecao, entradas));
    armazem.setItem = () => { throw new DOMException('cheio', 'QuotaExceededError'); };
    recusa(() => armario.salvar(criarMontagem('Ana', {...selecao, chapeus: []}, entradas), chave), /não deixou salvar/);
    assert.equal(armario.listar()[0].montagem.chapeus.length, 2);
});

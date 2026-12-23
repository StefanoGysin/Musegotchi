// Personagens salvos e montagens em arquivo: o que entra, o que é recusado e o que nunca se perde.
import assert from 'node:assert/strict';
import test from 'node:test';
import {ErroDeMontagem, MudouEmOutraAba, criarArmario, criarMontagem, lerMontagem, resolver, textoDeExportacao} from '../modulos/personagens.js';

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

const recusaDepois = (promessa, texto) => assert.rejects(promessa, erro => erro instanceof ErroDeMontagem && texto.test(erro.message) || assert.fail(erro));
const montagem = (nome, muda = {}) => criarMontagem(nome, {...selecao, ...muda}, entradas);

test('o armário guarda vários, renomeia, apaga e não aceita nome repetido', async () => {
    const armazem = armazemFalso(), armario = criarArmario(armazem);
    armazem.setItem('outra.coisa', 'x');
    const ana = await armario.criar(montagem('Ana')), bia = await armario.criar(montagem('Bia', {cabeca: null}));
    assert.deepEqual(armario.listar().map(p => p.nome), ['Ana', 'Bia']);
    await recusaDepois(armario.criar(montagem('ana')), /Já existe um personagem chamado “Ana” \(#1 #3 #15 #10\)/);
    await recusaDepois(armario.renomear(bia, 'Ana'), /Já existe/);
    await recusaDepois(armario.renomear(bia, ' '), /nome/);
    const bianca = await armario.renomear(bia, 'Bianca');
    assert.equal(bianca.montagem.cabeca, null, 'renomear não mexe nas peças');
    await armario.trocar(ana, montagem('Ana', {chapeus: []}));
    assert.equal(armario.listar().length, 2);
    await armario.apagar(armario.comNome('Ana'));
    assert.deepEqual(armario.listar().map(p => p.nome), ['Bianca']);
    assert.equal(armazem.getItem('outra.coisa'), 'x');
});

test('trocar, renomear e apagar só valem para a versão recebida', async () => {
    const armario = criarArmario(armazemFalso()), velha = await armario.criar(montagem('Ana'));
    const nova = await armario.renomear(velha, 'Bia');
    for (const fazer of [() => armario.trocar(velha, montagem('Ana', {chapeus: []})), () => armario.renomear(velha, 'Caio'), () => armario.apagar(velha)])
        await assert.rejects(fazer(), erro => erro instanceof MudouEmOutraAba && /“Ana” mudou em outra aba.*“Bia” \(#1 #3 #15 #10\)/.test(erro.message));
    assert.deepEqual(armario.listar(), [nova]);
    await armario.apagar(nova);
    await recusaDepois(armario.apagar(nova), /“Bia” foi apagado em outra aba/);
});

test('cada escrita confere e grava dentro da mesma tranca', async () => {
    const passos = [], armazem = armazemFalso(), {getItem, setItem} = armazem;
    armazem.getItem = k => { passos.push('ler'); return getItem(k); };
    armazem.setItem = (k, v) => { passos.push('gravar'); setItem(k, v); };
    const armario = criarArmario(armazem, {trancar: async f => { passos.push('['); try { return await f(true); } finally { passos.push(']'); } }});
    const ana = await armario.criar(montagem('Ana'));
    passos.length = 0;
    await armario.trocar(ana, montagem('Ana', {chapeus: []}));
    assert.equal(passos[0], '[');
    assert.equal(passos[1], 'ler');
    assert.equal(passos.at(-1), ']');
    assert.equal(passos.filter(p => p === 'gravar').length, 1);
});

test('importar nunca substitui', async () => {
    const armario = criarArmario(armazemFalso()), nomes = [];
    for (let i = 0; i < 3; i++)
        nomes.push((await armario.importar(montagem('Ana'))).nome);
    assert.deepEqual(nomes, ['Ana', 'Ana (2)', 'Ana (3)']);
    const longo = {...montagem('Ana'), nome: 'x'.repeat(60)};
    await armario.importar(longo);
    assert.ok((await armario.importar(longo)).montagem, 'o nome numerado continua legível');
});

test('nada que a leitura recusaria é gravado, importado, renomeado ou exportado', async () => {
    const armazem = armazemFalso(), armario = criarArmario(armazem), ana = await armario.criar(montagem('Ana')), antes = [...armazem.m];
    const enorme = {...ana.montagem, base: {...ana.montagem.base, nome: 'n'.repeat(65536)}};
    await recusaDepois(armario.criar({...enorme, nome: 'Bia'}), /grande demais/);
    await recusaDepois(armario.trocar(ana, enorme), /grande demais/);
    await recusaDepois(armario.importar(enorme), /grande demais/);
    await recusaDepois(armario.renomear(ana, 'x'.repeat(61)), /60 letras/);
    recusa(() => textoDeExportacao(enorme), /grande demais/);
    assert.deepEqual([...armazem.m], antes);
    assert.deepEqual(lerMontagem(textoDeExportacao(ana.montagem)), ana.montagem);
});

test('registro ilegível aparece, continua guardado e não esconde os outros', async () => {
    const armazem = armazemFalso(), armario = criarArmario(armazem);
    await armario.criar(montagem('Ana'));
    armazem.setItem('musegotchi.personagem.ruim', '{quebrado');
    const lista = armario.listar(), ruim = lista.find(p => p.chave === 'ruim');
    assert.equal(lista.length, 2);
    assert.match(ruim.erro, /não consegui ler/);
    assert.equal(armazem.getItem('musegotchi.personagem.ruim'), '{quebrado');
    await recusaDepois(armario.renomear(ruim, 'x'), /não pode ser renomeado/);
    await armario.apagar(ruim);
    assert.equal(armario.listar().length, 1);
});

test('falta de espaço vira mensagem e preserva o que havia', async () => {
    const armazem = armazemFalso(), armario = criarArmario(armazem), ana = await armario.criar(montagem('Ana'));
    armazem.setItem = () => { throw new DOMException('cheio', 'QuotaExceededError'); };
    await recusaDepois(armario.trocar(ana, montagem('Ana', {chapeus: []})), /não deixou salvar/);
    assert.equal(armario.listar()[0].montagem.chapeus.length, 2);
});

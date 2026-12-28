// Regras da mesa, sem página: a vez de cada escolha e o estado que anda inteiro ou não anda.
import assert from 'node:assert/strict';
import test from 'node:test';
import {abrirArmazens, acertarContador, criarTranca} from '../modulos/armazens.js';
import {PADRAO} from '../modulos/escolhas.js';
import {criarMesa, podeSalvar} from '../modulos/mesa.js';
import {criarArmario, criarMontagem} from '../modulos/personagens.js';
import {criarRascunho} from '../modulos/rascunho.js';

const correr = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
function armazemFalso() {
    const m = new Map();
    return {get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.get(k) ?? null,
        setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); }};
}
const peca = (id, tipo, ...ocupacoes) => [id, {id, tipo, sexo: 'masculino', nome: 'n' + id, ocupacoes, avisos: {}, sha256: id.repeat(4)}];
const entradas = new Map([peca('1', 'corpos'), peca('2', 'corpos'), peca('3', 'cabecas'), peca('10', 'chapeus', 'alto')]);

// Pacote e peças só abrem quando o teste solta. Uma chave é o nome do arquivo ou o ID da peça.
function montar({tela = {}, solta = true, ...extras} = {}) {
    const portas = new Map(), feitos = [], telas = [];
    const porta = chave => new Promise((sim, nao) => solta ? sim() : portas.set(chave, {sim, nao}));
    const armario = criarArmario(armazemFalso()), aba = armazemFalso(), geral = armazemFalso();
    const mesa = criarMesa({armario, aparece: () => true, rascunho: criarRascunho({aba, geral}),
        abrirPacote: async arquivo => { await porta(arquivo.name); return {entradas: arquivo.entradas ?? entradas, unidadeMs: 25, peca: async id => { await porta(id); return {id}; }}; },
        tela: {
            preparar: novo => () => telas.push([novo.situacao, novo.selecao.base, novo.personagem?.base?.id ?? null, podeSalvar(novo)]),
            abrindo: n => feitos.push(n ? 'abrindo ' + n : 'parou'), salvos() {}, dizer: t => t && feitos.push(t), erro: e => feitos.push('ERRO ' + e.message),
            perguntar: async () => true, baixar: (n, t) => feitos.push(n + ' ' + t.length), ...tela
        }, ...extras});
    const soltar = async (chave, erro) => { portas.get(chave)[erro ? 'nao' : 'sim'](erro); await correr(); };
    return {mesa, armario, feitos, telas, soltar, prender: () => { solta = false; }, livrar: () => { solta = true; }, rascunho: () => criarRascunho({aba, geral}).ler(),
        async abrir(name, e) { const r = mesa.abrirArquivo({name, entradas: e}, mesa.nova()); await correr(); return r; }, base: () => mesa.estado().selecao.base};
}
const arquivoCom = (nome, base, segurar) => {
    const texto = JSON.stringify(criarMontagem(nome, {base, cabeca: null, chapeus: []}, entradas));
    return {name: nome + '.json', slice: () => ({text: async () => { await segurar; return texto; }})};
};

test('a cena passa por pendente e só fica pronta com o personagem inteiro', async () => {
    const m = montar();
    await m.abrir('a.zip');
    m.prender();
    m.mesa.vestir(entradas.get('1'));
    await correr();
    assert.deepEqual(m.telas.at(-1), ['pendente', '1', null, false]);
    assert.equal(m.rascunho(), null, 'pendente não vira rascunho');
    await m.soltar('1');
    assert.deepEqual(m.telas.at(-1), ['pronta', '1', '1', true]);
    assert.equal(m.rascunho().pecas.base.id, '1');
});

test('uma peça recusada não vira rascunho, e trocar por outra resolve', async () => {
    const m = montar();
    await m.abrir('a.zip');
    await m.mesa.vestir(entradas.get('1'));
    m.prender();
    m.mesa.vestir(entradas.get('2'));
    await correr();
    await m.soltar('2', Error('defeito em 2'));
    assert.deepEqual(m.telas.at(-1), ['recusada', '2', null, false]);
    m.mesa.digitar('nome novo');
    assert.equal(m.rascunho().pecas.base.id, '1');
    await m.mesa.salvar();
    assert.match(m.feitos.at(-1), /Só dá para salvar um personagem que está em cena/);
    assert.equal(m.armario.listar().length, 0);
    m.livrar();
    await m.mesa.vestir(entradas.get('1'));
    assert.deepEqual([m.telas.at(-1)[0], m.rascunho().nome], ['pronta', 'nome novo']);
});

test('se a tela não consegue preparar a mudança, nada muda', async () => {
    let quebrar = false;
    const m = montar({tela: {preparar(novo) { if (quebrar) throw Error('explodiu'); return () => {}; }}});
    await m.abrir('a.zip');
    await m.mesa.vestir(entradas.get('1'));
    const antes = m.mesa.estado();
    quebrar = true;
    assert.equal(await m.mesa.vestir(entradas.get('2')), false);
    assert.equal(m.mesa.estado(), antes);
    assert.match(m.feitos.at(-1), /explodiu/);
});

test('uma base que não aparece é recusada e a montagem anterior continua no rascunho', async () => {
    const m = montar({aparece: ({base}) => base.id !== '2'});
    await m.abrir('a.zip');
    await m.mesa.vestir(entradas.get('1'));
    assert.equal(await m.mesa.vestir(entradas.get('2')), false);
    assert.deepEqual([m.telas.at(-1), m.rascunho().pecas.base.id], [['recusada', '2', null, false], '1']);
});

test('peças que terminam fora de ordem: fica a última escolha', async () => {
    const m = montar();
    await m.abrir('a.zip');
    m.prender();
    m.mesa.vestir(entradas.get('1'));
    m.mesa.vestir(entradas.get('2'));
    await correr();
    await m.soltar('2');
    await m.soltar('1');
    assert.deepEqual([m.telas.at(-1), m.rascunho().pecas.base.id], [['pronta', '2', '2', true], '2']);
});

test('escolher uma peça enquanto outro pacote abre deixa o pacote de lado e avisa', async () => {
    const m = montar();
    await m.abrir('a.zip');
    m.prender();
    const abertura = m.mesa.abrirArquivo({name: 'b.zip'}, m.mesa.nova());
    m.livrar();
    await m.mesa.vestir(entradas.get('1'));
    await m.soltar('b.zip');
    assert.equal(await abertura, false);
    assert.deepEqual([m.mesa.estado().pacote.nome, m.base()], ['a.zip', '1']);
    assert.match(m.feitos.at(-1), /Deixei “b\.zip” de lado/);
});

test('entre dois pacotes, abre o último pedido, mesmo que termine antes', async () => {
    const m = montar({solta: false});
    m.mesa.abrirArquivo({name: 'a.zip'}, m.mesa.nova());
    m.mesa.abrirArquivo({name: 'b.zip'}, m.mesa.nova());
    await correr();
    await m.soltar('b.zip');
    await m.soltar('a.zip');
    assert.equal(m.mesa.estado().pacote.nome, 'b.zip');
    assert.equal(m.feitos.filter(f => f === 'parou').length, 1, 'o aviso de abertura some uma vez só');
});

test('importar durante a abertura de um pacote espera por ele e fica na tela', async () => {
    const m = montar({solta: false});
    m.mesa.abrirArquivo({name: 'a.zip'}, m.mesa.nova());
    const importacao = m.mesa.importar([arquivoCom('Bia', '2')]);
    await correr();
    m.livrar();
    await m.soltar('a.zip');
    assert.equal(await importacao, true);
    assert.deepEqual([m.mesa.estado().nome, m.base(), m.mesa.estado().situacao], ['Bia', '2', 'pronta']);
});

test('importação atrasada: qualquer continuação do trabalho fica com a tela', async () => {
    const continuar = {peca: m => m.mesa.vestir(entradas.get('1')), nome: m => m.mesa.digitar('meu'), pacote: m => m.abrir('b.zip'), tirar: m => m.mesa.tirar('1')};
    for (const [oque, fazer] of Object.entries(continuar)) {
        const m = montar();
        let soltar;
        await m.abrir('a.zip');
        const importacao = m.mesa.importar([arquivoCom('Bia', '2', new Promise(r => { soltar = r; }))]);
        await fazer(m);
        soltar();
        assert.equal(await importacao, false, oque);
        assert.notEqual(m.base(), '2', oque);
        assert.equal(m.armario.listar()[0].nome, 'Bia', oque);
        assert.match(m.feitos.at(-1), /Importei “Bia”/);
    }
});

test('duas importações: a segunda pedida fica, em qualquer ordem de término', async () => {
    for (const primeiro of [0, 1]) {
        const m = montar(), soltar = [];
        await m.abrir('a.zip');
        const feitas = [['Um', '1'], ['Dois', '2']].map(([nome, base], i) => m.mesa.importar([arquivoCom(nome, base, new Promise(r => { soltar[i] = r; }))]));
        soltar[primeiro]();
        await correr();
        soltar[1 - primeiro]();
        await Promise.all(feitas);
        assert.deepEqual([m.mesa.estado().nome, m.base()], ['Dois', '2']);
        assert.equal(m.armario.listar().length, 2);
    }
});

test('salvar grava o que a tela mostrava ao clicar, mesmo se ela mudar durante a pergunta', async () => {
    let responder;
    const m = montar({tela: {perguntar: () => new Promise(r => { responder = r; })}});
    await m.abrir('a.zip');
    await m.mesa.vestir(entradas.get('1'));
    m.mesa.digitar('Ana');
    await m.mesa.salvar();
    await m.mesa.vestir(entradas.get('3'));
    const salvar = m.mesa.salvar();
    await correr();
    await m.mesa.vestir(entradas.get('2'));
    responder(true);
    await salvar;
    const [ana] = m.armario.listar();
    assert.deepEqual([ana.montagem.base.id, ana.montagem.cabeca.id], ['1', '3']);
    assert.equal(m.base(), '2');
});

test('o rascunho que não cabe no pacote espera inteiro: renomear um salvo ou digitar não o perde', async () => {
    const m = montar();
    await m.abrir('a.zip');
    await m.mesa.vestir(entradas.get('2'));
    m.mesa.digitar('Ana');
    await m.mesa.salvar();
    const [ana] = m.armario.listar(), sem2 = new Map([...entradas].filter(([id]) => id !== '2'));
    await m.abrir('outro.zip', sem2);
    assert.deepEqual([m.mesa.estado().nome, m.base()], ['', null], 'nada de nome sem as peças');
    m.mesa.digitar('x');
    await m.mesa.apagar(ana.chave);
    await m.abrir('a.zip');
    assert.deepEqual([m.mesa.estado().nome, m.base(), m.mesa.estado().aberto], ['Ana', '2', null]);
});

test('armazenamento bloqueado vira memória, e a tranca sem travas roda direto', async () => {
    const {geral, bloqueado} = abrirArmazens({get localStorage() { throw new DOMException('x', 'SecurityError'); }, sessionStorage: armazemFalso()});
    geral.setItem('a', '1');
    assert.deepEqual([bloqueado, geral.getItem('a'), geral.length, geral.key(0)], [true, '1', 1, 'a']);
    assert.equal(abrirArmazens({localStorage: armazemFalso(), sessionStorage: armazemFalso()}).bloqueado, false);
    for (const travas of [undefined, {request: async () => { throw new DOMException('x', 'SecurityError'); }}])
        assert.equal(await criarTranca(travas)(async () => 7), 7);
    let vezes = 0;
    await assert.rejects(criarTranca({request: async (_, f) => f()})(async () => { vezes++; throw Error('da ação'); }), /da ação/);
    assert.equal(vezes, 1, 'o erro da ação não a repete');
});

test('a tranca espera este armazenamento enxergar a última escrita de outra aba', async () => {
    let banco = 0, visto = '0';
    const fila = {request: async (_, f) => f()}, contador = {lerEscritas: async () => banco, gravarEscritas: async n => { banco = n; }};
    const geral = {getItem: () => visto, setItem: (_, v) => { visto = v; }};
    const trancar = criarTranca(fila, {contador, geral});
    await trancar(async () => {});
    assert.deepEqual([banco, visto], [1, '1']);
    // Outra aba escreveu a número 2, e este processo ainda não a enxerga.
    banco = 2;
    let rodou = false;
    const espera = trancar(async () => { rodou = true; });
    await new Promise(r => setTimeout(r, 30));
    assert.equal(rodou, false);
    visto = '2';
    await espera;
    assert.deepEqual([rodou, banco, visto], [true, 3, '3']);
});

// Um salvo e uma tranca a que falta alguma coisa. visto é o que esta aba enxerga do contador.
const comTranca = async ({travas = {request: async (_, f) => f()}, contador = {}, visto = 0}) => {
    const geral = armazemFalso(), armario = criarArmario(geral, {trancar: criarTranca(travas, {geral, contador: {
        lerEscritas: async () => 0, gravarEscritas: async () => {}, ...contador}})});
    geral.setItem('musegotchi.escritas', String(visto));
    const salva = criarMontagem('Ana', {base: '1', cabeca: null, chapeus: []}, entradas), outra = {...salva, cabeca: {...salva.base, id: '3'}};
    return {geral, armario, salva, outra, ana: await armario.criar(salva)};
};

test('sem como conferir a versão, trocar, renomear e apagar são recusados e o salvo fica intacto', async () => {
    const falha = async () => { throw new DOMException('x', 'UnknownError'); };
    const casos = {
        'sem tranca': {travas: undefined}, 'tranca negada': {travas: {request: falha}}, 'sem contador': {contador: {lerEscritas: falha}},
        'contador que não grava': {contador: {gravarEscritas: falha}}, 'prazo estourado': {contador: {lerEscritas: async () => 2}, visto: 1}
    };
    await Promise.all(Object.entries(casos).map(async ([caso, opcoes]) => {
        const {geral, armario, salva, outra, ana} = await comTranca('travas' in opcoes ? {...opcoes, travas: opcoes.travas ?? null} : opcoes);
        for (const fazer of [() => armario.trocar(ana, outra), () => armario.renomear(ana, 'Bia'), () => armario.apagar(ana)])
            await assert.rejects(fazer(), /Não consegui conferir se “Ana” mudou em outra aba/, caso);
        assert.equal(geral.getItem('musegotchi.personagem.' + ana.chave), ana.texto, caso);
        assert.equal((await armario.criar({...salva, nome: 'Caio'})).nome, 'Caio', caso);
        assert.equal((await armario.importar(salva)).nome, 'Ana (2)', caso);
    }));
});

test('o número da escrita é reservado antes de gravar, para nenhuma aba ficar sem saber dela', async () => {
    const passos = [], {geral, armario, ana} = await comTranca({contador: {gravarEscritas: async n => { passos.push('reserva ' + n); }}});
    const {setItem} = geral;
    geral.setItem = (k, v) => { passos.push(k.includes('personagem') ? 'grava' : 'marca ' + v); setItem(k, v); };
    passos.length = 0;
    await armario.renomear(ana, 'Bia');
    assert.deepEqual(passos, ['reserva 1', 'grava', 'marca 1']);
});

test('uma aba fechada no meio da gravação não impede mudanças para sempre: recarregar acerta o contador', async () => {
    const travas = {request: async (_, f) => f()}, contador = {lerEscritas: async () => 2}, {geral, armario, ana} = await comTranca({travas, contador, visto: 1});
    await assert.rejects(armario.renomear(ana, 'Bia'), /Não consegui conferir/);
    await acertarContador(travas, {contador, geral});
    assert.equal((await armario.renomear(ana, 'Bia')).nome, 'Bia');
    for (const quebrado of [[undefined, {contador, geral}], [travas, {contador: {}, geral}]])
        await acertarContador(...quebrado);
});

test('uma abertura que perdeu a vez para uma montagem importada não diz que abriu', async () => {
    const m = montar();
    await m.abrir('a.zip');
    const n = m.mesa.nova();
    await m.mesa.importar([arquivoCom('Bia', '2')]);
    assert.equal(await m.mesa.abrirArquivo({name: 'b.zip'}, n), false);
    assert.deepEqual([m.mesa.estado().pacote.nome, m.base()], ['a.zip', '2']);
});

// ---- As escolhas para a placa ----

const GRANDE = {decimos: 30, x: 12, y: -30, momentos: {toque: 'andar'}, descansoS: 0};

test('as escolhas acompanham o personagem ao salvar, abrir outro, trocar de peça e voltar', async () => {
    const m = montar();
    await m.abrir('a.zip');
    m.mesa.escolher(GRANDE);
    assert.deepEqual(m.mesa.estado().escolhas, PADRAO, 'sem personagem em cena não há o que escolher');
    await m.mesa.vestir(entradas.get('1'));
    m.mesa.digitar('Ana');
    m.mesa.escolher(GRANDE);
    assert.deepEqual(m.rascunho().escolhas, GRANDE);
    await m.mesa.salvar();
    await m.mesa.vestir(entradas.get('2'));
    assert.deepEqual(m.mesa.estado().escolhas, GRANDE, 'trocar de peça não mexe nelas');
    m.mesa.escolher(PADRAO);
    m.mesa.digitar('Bia');
    await m.mesa.salvar();
    const [ana, bia] = m.armario.listar();
    assert.deepEqual([ana.escolhas, bia.escolhas, 'placa' in bia.montagem], [GRANDE, PADRAO, false]);
    await m.mesa.abrirSalvo(ana.chave, m.mesa.nova());
    assert.deepEqual(m.mesa.estado().escolhas, GRANDE);
    await m.mesa.abrirSalvo(bia.chave, m.mesa.nova());
    assert.deepEqual(m.mesa.estado().escolhas, PADRAO);
});

test('salvar com outra escolha pede confirmação, e sem mudança nenhuma não pergunta', async () => {
    const perguntas = [], m = montar({tela: {perguntar: async t => { perguntas.push(t); return true; }}});
    await m.abrir('a.zip');
    await m.mesa.vestir(entradas.get('1'));
    m.mesa.digitar('Ana');
    await m.mesa.salvar();
    await m.mesa.salvar();
    m.mesa.escolher(GRANDE);
    m.mesa.escolher(PADRAO);
    await m.mesa.salvar();
    assert.deepEqual(perguntas, []);
    m.mesa.escolher(GRANDE);
    await m.mesa.salvar();
    assert.equal(perguntas.length, 1);
    assert.deepEqual(m.armario.listar()[0].escolhas, GRANDE);
});

test('o gesto que a peça nova não tem volta ao padrão, com aviso, e os outros ficam', async () => {
    const m = montar({semImagem: ({base}, _, momentos) => base.id === '2' && momentos.toque === 'andar' ? [{momento: 'toque', frase: 'Toque voltou.'}] : []});
    await m.abrir('a.zip');
    await m.mesa.vestir(entradas.get('1'));
    m.mesa.escolher({...GRANDE, momentos: {erro: 'andar', toque: 'andar'}});
    await m.mesa.vestir(entradas.get('2'));
    assert.deepEqual(m.mesa.estado().escolhas, {...GRANDE, momentos: {erro: 'andar'}});
    assert.deepEqual(m.rascunho().escolhas, m.mesa.estado().escolhas);
    assert.equal(m.feitos.at(-1), 'Toque voltou.');
});

test('uma escolha que o painel não conhece avisa e não impede de abrir nem de importar', async () => {
    const m = montar();
    await m.abrir('a.zip');
    const texto = JSON.stringify({...criarMontagem('Ana', {base: '1', cabeca: null, chapeus: []}, entradas), placa: {tamanho: 99, descanso: 30}});
    await m.mesa.importar([{name: 'ana.json', slice: () => ({text: async () => texto})}]);
    assert.deepEqual([m.base(), m.mesa.estado().escolhas], ['1', {...PADRAO, descansoS: 30}]);
    assert.match(m.feitos.at(-1), /Não reconheci o tamanho/);
});

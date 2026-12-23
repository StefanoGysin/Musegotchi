// O painel como a pessoa usa: a página inteira, com uma ou mais abas, pacotes ruins e respostas fora de hora.
import assert from 'node:assert/strict';
import test from 'node:test';
import {abrirAba, criarNavegador, esperar} from './apoio/aba.mjs';
import {criarPacote} from './apoio/colecao.mjs';

const normal = criarPacote();
async function comAna(navegador = criarNavegador(), opcoes) {
    const aba = await abrirAba(navegador, opcoes);
    await aba.abrirPacote(normal);
    await aba.pegar('9001');
    await aba.salvar('Ana');
    assert.deepEqual(aba.salvos(), ['Ana #9001']);
    return aba;
}
// Outra aba do mesmo navegador deixa Ana como Bia, com outra base.
async function mudarEmOutraAba(navegador, {nome = 'Ana', base} = {}) {
    const outra = await abrirAba(navegador);
    await outra.abrirPacote(normal);
    if (nome !== 'Ana') {
        outra.noSalvo('Ana', 'Renomear');
        await outra.responder(true, nome);
    }
    if (base) {
        await outra.pegar(base);
        await outra.salvar(nome, true);
    }
    return outra;
}

// ---- Várias abas ----

test('apagar vale só para a versão que a pergunta mostrou', async () => {
    const navegador = criarNavegador(), a = await comAna(navegador);
    a.noSalvo('Ana', 'Apagar');
    await mudarEmOutraAba(navegador, {nome: 'Bia', base: '9008'});
    await a.responder(true);
    assert.deepEqual(a.salvos(), ['Bia #9008']);
    assert.match(a.mensagem(), /mudou em outra aba.*“Bia”/);
});

test('trocar vale só para a versão que a pergunta mostrou', async () => {
    const navegador = criarNavegador(), a = await comAna(navegador);
    await a.pegar('9002');
    a.$('#botaoSalvar').click();
    await esperar(a.pergunta, 'a pergunta');
    await mudarEmOutraAba(navegador, {base: '9008'});
    await a.responder(true);
    assert.deepEqual(a.salvos(), ['Ana #9008']);
    assert.match(a.mensagem(), /mudou em outra aba/);
});

test('trocar não desfaz um nome mudado em outra aba', async () => {
    const navegador = criarNavegador(), a = await comAna(navegador);
    await a.pegar('9002');
    a.$('#botaoSalvar').click();
    await esperar(a.pergunta, 'a pergunta');
    await mudarEmOutraAba(navegador, {nome: 'Bia'});
    await a.responder(true);
    assert.deepEqual(a.salvos(), ['Bia #9001']);
});

test('renomear vale só para a versão que a pergunta mostrou', async () => {
    const navegador = criarNavegador(), a = await comAna(navegador);
    a.noSalvo('Ana', 'Renomear');
    await mudarEmOutraAba(navegador, {base: '9008'});
    await a.responder(true, 'Caio');
    assert.deepEqual(a.salvos(), ['Ana #9008']);
    assert.match(a.mensagem(), /mudou em outra aba/);
});

test('a aba nova fica com o rascunho que recebeu, com nome e peças juntos', async () => {
    const navegador = criarNavegador(), a = await comAna(navegador), b = await abrirAba(navegador);
    await b.abrirPacote(normal);
    await b.pronta();
    assert.deepEqual([b.nome(), b.lugares()], ['Ana', '9001 - - - -']);
    await a.pegar('9008');
    await a.salvar('Bia');
    await b.abrirPacote(normal, 'de novo.zip');
    await b.pronta();
    assert.deepEqual([b.nome(), b.lugares()], ['Ana', '9001 - - - -']);
});

// ---- Ordem das operações ----

function adiado() {
    let soltar;
    const promessa = new Promise(r => { soltar = r; });
    return {promessa, soltar};
}

test('uma importação atrasada entra na lista e não toma a tela', async () => {
    const a = await comAna(), {promessa, soltar} = adiado();
    const texto = a.navegador.geral.getItem(a.navegador.geral.key([...a.navegador.geral.dados.keys()].findIndex(k => k.includes('personagem'))));
    const lento = {name: 'bia.json', slice: () => ({text: () => promessa})};
    a.entregar('#arquivoDaMontagem', lento);
    await a.pegar('9002');
    soltar(texto.replace('"Ana"', '"Bia"'));
    await esperar(() => a.salvo('Bia'), 'a importação');
    await a.sossego();
    assert.deepEqual([a.nome(), a.lugares(), a.emCena()], ['Ana', '9001 9002 - - -', '9001 9002 - - -']);
});

test('a abertura automática atrasada não passa por cima do pacote escolhido depois', async () => {
    const {promessa, soltar} = adiado(), guardados = [];
    const referencia = (name, arquivo) => ({name, queryPermission: async () => 'granted', requestPermission: async () => 'granted', getFile: async () => arquivo});
    const velho = {...referencia('velho.zip'), getFile: () => promessa};
    const a = await abrirAba(criarNavegador(), {
        memoria: {podeLembrar: () => true, recuperar: async () => velho, guardar: async r => { guardados.push(r.name); }},
        janela: {showOpenFilePicker: async () => [referencia('novo.zip', new File([normal], 'novo.zip'))]}
    });
    await a.sossego();
    a.$('#abrir').click();
    await esperar(() => a.$('#estadoDoPacote').textContent.startsWith('novo.zip'), 'abrir o novo');
    await a.sossego();
    soltar(new File([normal], 'velho.zip'));
    await a.sossego();
    await new Promise(r => setTimeout(r, 60));
    assert.match(a.$('#estadoDoPacote').textContent, /^novo\.zip/);
    assert.deepEqual(guardados, ['novo.zip']);
});

// ---- O que a tela mostra é o que se salva ----

test('um erro no meio da troca não deixa a tela com uma base e Salvar com outra', async () => {
    const explosivo = criarPacote({mudar: (_, m) => { m.pecas.find(p => p.id === '9008').avisos = {explode: [1]}; }});
    const a = await abrirAba(criarNavegador(), {trocas: {'ragnarok.js': {frasesDeAviso(avisos) {
        if (avisos.explode)
            throw Error('explodiu');
        return [];
    }}}});
    await a.abrirPacote(explosivo);
    await a.pegar('9001');
    a.clicarPeca('9008');
    await a.sossego();
    assert.deepEqual([a.lugares(), a.emCena()], ['9001 - - - -', '9001 - - - -']);
    await a.salvar('C');
    assert.deepEqual(a.salvos(), ['C #9001']);
});

test('com a peça recusada, Salvar desliga e o salvo e o rascunho anteriores ficam', async () => {
    const navegador = criarNavegador(), a = await comAna(navegador);
    await a.abrirPacote(criarPacote({mudar: arquivos => arquivos.delete('pecas/9008/0.png')}), 'incompleto.zip');
    await a.pronta();
    a.clicarPeca('9008');
    assert.equal(a.podeSalvar(), false, 'pendente');
    await esperar(() => /Peça 9008/.test(a.mensagem()), 'a recusa');
    assert.deepEqual([a.podeSalvar(), a.emCena()], [false, null]);
    await a.salvar('Ana', true);
    assert.deepEqual(a.salvos(), ['Ana #9001']);
    const depois = await abrirAba(navegador, {sessao: a.sessao});
    await depois.abrirPacote(normal);
    await depois.pronta();
    assert.equal(depois.lugares(), '9001 - - - -');
});

test('nada que o painel não consiga ler de volta substitui um salvo', async () => {
    const gigante = 'n'.repeat(65536);
    const a = await comAna();
    const antes = [...a.navegador.geral.dados].filter(([k]) => k.includes('personagem'));
    // Sem o limite do pacote no caminho: a peça já aberta ganha o nome enorme.
    const b = await abrirAba(a.navegador, {trocas: {'personagens.js': {marcarPecas: s => ({
        base: {id: s.base, tipo: 'corpos', nome: gigante, sexo: 'feminino', sha256: 'x'}, cabeca: null, chapeus: []})}}});
    const {criarArmario, ErroDeMontagem} = await import('../modulos/personagens.js');
    const armario = criarArmario(b.navegador.geral), [salvo] = armario.listar();
    const enorme = {...salvo.montagem, base: {...salvo.montagem.base, nome: gigante}};
    await assert.rejects(async () => armario.importar(enorme), ErroDeMontagem);
    assert.deepEqual([...a.navegador.geral.dados].filter(([k]) => k.includes('personagem')), antes);
});

test('depois de um pacote com uma peça impossível, reabrir volta à última montagem boa', async () => {
    const pesado = criarPacote({ajustarFicha: f => { if (f.id === '9008') f.imagens[0].largura = f.imagens[0].altura = 4096; }});
    const navegador = criarNavegador(), a = await comAna(navegador);
    await a.abrirPacote(pesado, 'pesado.zip');
    await a.pronta();
    a.clicarPeca('9008');
    await esperar(() => /Peça 9008: a peça tem pixels demais/.test(a.mensagem()), 'a recusa');
    const depois = await abrirAba(navegador, {sessao: a.sessao});
    assert.deepEqual(depois.salvos(), ['Ana #9001'], 'os salvos aparecem antes de qualquer pacote');
    await depois.abrirPacote(pesado, 'pesado.zip');
    await depois.pronta();
    assert.equal(depois.lugares(), '9001 - - - -');
});

test('o nome que está no campo é o que se salva, mesmo sem ter sido digitado', async () => {
    const a = await comAna();
    // O navegador pode preencher o campo sozinho, sem avisar a página.
    a.$('#nome').value = 'Bia';
    a.$('#botaoSalvar').click();
    await a.sossego();
    assert.deepEqual(a.salvos(), ['Ana #9001', 'Bia #9001']);
});

// ---- Página ----

test('o convite do palco acompanha o que falta fazer', async () => {
    const a = await abrirAba(), convite = () => a.$('#convite').hidden ? '' : a.$('#convite').textContent;
    assert.match(convite(), /Abra um pacote/);
    await a.abrirPacote(normal);
    assert.match(convite(), /Escolha um corpo/);
    a.clicarPeca('9002');
    await esperar(() => a.lugares() === '- 9002 - - -' && /Escolha um corpo/.test(convite()), 'o convite só com a cabeça');
    a.clicarPeca('9001');
    assert.match(convite(), /Carregando/);
    await a.pronta();
    assert.equal(convite(), '');
    await a.abrirPacote(criarPacote({mudar: (_, m) => { m.pecas = m.pecas.filter(p => p.id !== '9001'); }}), 'menor.zip');
    assert.match(convite(), /Escolha um corpo/);
});

test('com o armazenamento bloqueado, a página avisa e continua funcionando', async () => {
    const bloqueio = {get localStorage() { throw new DOMException('x', 'SecurityError'); }, get sessionStorage() { throw new DOMException('x', 'SecurityError'); }};
    const a = await abrirAba(criarNavegador(), {janela: bloqueio});
    assert.match(a.$('#avisoDoNavegador').textContent, /bloqueando os dados.*nada fica guardado/);
    await a.abrirPacote(normal);
    await a.pegar('9001');
    await a.salvar('Ana');
    a.noSalvo('Ana', 'Exportar');
    await a.sossego();
    assert.match(await a.global.exportado.text(), /"nome": "Ana"/);
    a.noSalvo('Ana', 'Renomear');
    await a.responder(true, 'Bia');
    assert.deepEqual(a.salvos(), ['Bia #9001'], 'só esta página vê a memória dela');
    assert.match(a.$('#avisoDoNavegador').textContent, /bloqueando/, 'o aviso fica');
});

test('mudar o tamanho da janela mede o palco de novo e mantém a cena', async () => {
    const a = await comAna(), chao = a.$('#chao'), antes = chao.width;
    a.cenas.at(-1).estado.direcao = 3;
    a.$('#moldura').clientWidth = 400;
    a.medir();
    assert.deepEqual([antes, chao.width, a.emCena()], [400, 200, '9001 - - - -']);
    assert.equal(a.cenas.at(-1).opcoes.inicial.direcao, 3);
    assert.ok(a.cenas.at(-2).fechada);
    const quantas = a.cenas.length;
    a.medir();
    assert.equal(a.cenas.length, quantas, 'sem mudança, nada recomeça');
});

// ---- Sem como conferir a versão ----

test('sem a tranca do navegador, a página recusa mudar um salvo e ainda salva com outro nome e exporta', async () => {
    const a = await comAna(criarNavegador(), {janela: {navigator: {storage: {persist: async () => true}}}});
    await a.pegar('9002');
    await a.salvar('Ana', true);
    assert.deepEqual(a.salvos(), ['Ana #9001']);
    assert.match(a.mensagem(), /Não consegui conferir.*outro nome.*exporte/);
    a.noSalvo('Ana', 'Apagar');
    await a.responder(true);
    a.noSalvo('Ana', 'Renomear');
    await a.responder(true, 'Bia');
    assert.deepEqual(a.salvos(), ['Ana #9001']);
    await a.salvar('Caio');
    a.noSalvo('Ana', 'Exportar');
    await a.sossego();
    assert.deepEqual(a.salvos(), ['Ana #9001', 'Caio #9001 #9002']);
    assert.match(await a.global.exportado.text(), /"nome": "Ana"/);
});

// ---- O que chega atrasado ----

// Um arquivo lembrado pelo navegador, já com leitura liberada. abrir devolve o File ou uma promessa dele.
const lembravel = (name, abrir = () => new File([normal], name)) =>
    ({name, queryPermission: async () => 'prompt', requestPermission: async () => 'granted', getFile: async () => abrir()});

test('o pacote lembrado é o que ficou aberto, mesmo com uma importação no meio da escolha', async () => {
    const {promessa, soltar} = adiado(), guardados = [], escolhas = [lembravel('velho.zip'), lembravel('novo.zip', () => promessa)];
    const a = await abrirAba(criarNavegador(), {
        memoria: {podeLembrar: () => true, guardar: async r => { guardados.push(r.name); }}, janela: {showOpenFilePicker: async () => [escolhas.shift()]}
    });
    const topo = () => a.$('#estadoDoPacote').textContent;
    a.$('#abrir').click();
    await esperar(() => topo().startsWith('velho.zip'), 'abrir o velho');
    await a.pegar('9001');
    await a.salvar('Ana');
    a.noSalvo('Ana', 'Exportar');
    await a.sossego();
    a.$('#abrir').click();
    await a.sossego();
    a.entregar('#arquivoDaMontagem', new File([await a.global.exportado.text()], 'ana.json'));
    await esperar(() => a.salvo('Ana (2)'), 'a importação');
    await a.sossego();
    soltar(new File([normal], 'novo.zip'));
    await esperar(() => guardados.length === 2 || /de lado/.test(a.mensagem()), 'o fim da abertura');
    await a.pronta();
    assert.ok(topo().startsWith(guardados.at(-1)), `aberto: ${topo()}; lembrado: ${guardados.at(-1)}`);
    assert.deepEqual([topo().split(' ')[0], a.nome()], ['novo.zip', 'Ana (2)'], 'a importação foi a última escolha e esperou o pacote');
});

// Ana e Nova salvas, a página recarregada e o pacote à espera de permissão.
async function recarregada(memoria) {
    const navegador = criarNavegador(), antes = await comAna(navegador);
    await antes.pegar('9008');
    await antes.salvar('Nova');
    await antes.pegar('9001');
    antes.digitar('rascunho');
    const a = await abrirAba(navegador, {sessao: antes.sessao, memoria: {podeLembrar: () => true, ...memoria}});
    await a.sossego();
    return a;
}

test('abrir um salvo não apaga o nome digitado depois, com o banco do navegador lento', async () => {
    const {promessa, soltar} = adiado(), a = await recarregada({recuperar: async () => lembravel('roupas.zip'), guardar: () => promessa});
    a.noSalvo('Nova', 'Abrir');
    await esperar(() => a.nome(), 'algo na tela');
    await a.sossego();
    a.digitar('Mais recente');
    soltar();
    await a.sossego();
    await a.pronta();
    assert.deepEqual([a.nome(), a.lugares()], ['Mais recente', '9008 - - - -']);
    assert.deepEqual(a.salvos(), ['Ana #9001', 'Nova #9008']);
    assert.equal(JSON.parse(a.sessao.getItem('musegotchi.rascunho')).nome, 'Mais recente');
});

test('o nome digitado enquanto o pacote abre fica, com ou sem um salvo a caminho', async () => {
    for (const [clicar, base] of [[a => a.noSalvo('Nova', 'Abrir'), '9008'], [a => a.$('#reabrir').click(), '9001']]) {
        const {promessa, soltar} = adiado(), a = await recarregada({recuperar: async () => lembravel('roupas.zip', () => promessa)});
        clicar(a);
        await a.sossego();
        a.digitar('Mais recente');
        soltar(new File([normal], 'roupas.zip'));
        await esperar(() => a.lugares().startsWith(base), 'a montagem');
        await a.pronta();
        assert.equal(a.nome(), 'Mais recente');
        assert.equal(JSON.parse(a.sessao.getItem('musegotchi.rascunho')).nome, 'Mais recente');
    }
});

test('renomear um salvo não apaga o nome digitado enquanto a gravação espera', async () => {
    const navegador = criarNavegador(), a = await comAna(navegador), {promessa, soltar} = adiado(), {request} = navegador.locks;
    navegador.locks.request = (nome, f) => promessa.then(() => request(nome, f));
    a.noSalvo('Ana', 'Renomear');
    await a.responder(true, 'Bia');
    a.digitar('Mais recente');
    soltar();
    await esperar(() => a.salvo('Bia'), 'renomear');
    await a.sossego();
    assert.equal(a.nome(), 'Mais recente');
});

// ---- Personagem sem imagem ----

test('uma base que não aparece em nenhum gesto não pode ser salva nem vira rascunho', async () => {
    const a = await comAna();
    await a.abrirPacote(criarPacote({ajustarFicha: f => { if (f.id === '9008') f.acoes = []; }}), 'vazia.zip');
    await a.pronta();
    a.clicarPeca('9008');
    await a.sossego();
    await esperar(() => a.podeSalvar() || a.mensagem(), 'a peça');
    assert.equal(a.podeSalvar(), false);
    assert.match(a.mensagem(), /Peça 9008: nenhum gesto aparece no palco/);
    await a.salvar('Ana', true);
    assert.deepEqual(a.salvos(), ['Ana #9001']);
    assert.equal(JSON.parse(a.sessao.getItem('musegotchi.rascunho')).pecas.base.id, '9001');
});

test('um gesto isolado sem imagem não impede salvar', async () => {
    const a = await abrirAba();
    await a.abrirPacote(criarPacote({ajustarFicha: f => { if (f.id === '9008') f.acoes.forEach((x, j) => { if (j !== 90) x.movimentos.forEach(m => { m.clipes = []; }); }); }}));
    await a.pegar('9008');
    await a.salvar('Só conjura');
    assert.deepEqual(a.salvos(), ['Só conjura #9008']);
});

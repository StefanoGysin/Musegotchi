// Volta do painel depois de recarregar: lembrar o pacote, pedir permissão e abrir o que a pessoa escolheu.
import assert from 'node:assert/strict';
import test from 'node:test';
import {criarSessao} from '../modulos/sessao.js';

// Uma referência de arquivo como a do navegador. resposta é o que a pessoa escolhe quando ele pergunta.
function referencia({nome = 'roupas.zip', permissao = 'prompt', resposta = 'granted', sumiu = false} = {}) {
    return {
        name: nome, pedidos: 0,
        async queryPermission() { return permissao; },
        async requestPermission() {
            if (permissao === 'prompt') {
                this.pedidos++;
                permissao = resposta;
            }
            return permissao;
        },
        async getFile() {
            if (sumiu)
                throw new DOMException('x', 'NotFoundError');
            return {name: nome};
        }
    };
}

// A mesa de mentira só dá a vez e abre o arquivo. As regras dela têm teste próprio.
function montar({pode = true, guardada = null, abre = true, falhaAoGuardar = false} = {}) {
    const feitos = [], mensagens = [], avisos = [];
    let pacote = null, banco = guardada, vez = 0;
    const sessao = criarSessao({
        podeLembrar: () => pode,
        async guardar(r) {
            if (falhaAoGuardar)
                throw Error('cheio');
            banco = r;
        },
        recuperar: async () => banco
    }, {
        estado: () => ({pacote}), nova: () => ++vez, vale: n => n === vez, acompanhar: (_, promessa) => promessa,
        async abrirArquivo(arquivo, n) {
            await null;
            if (n !== vez)
                return false;
            if (abre)
                pacote = arquivo;
            feitos.push(`${abre ? 'abrir' : 'recusar'} ${arquivo.name}`);
            return abre;
        },
        async abrirSalvo(chave, n) {
            if (n === vez)
                feitos.push(`personagem ${chave} em ${pacote?.name}`);
        }
    }, {dizer: texto => mensagens.push(texto), avisar: texto => avisos.push(texto), oferecer: nome => feitos.push(`oferecer ${nome}`)});
    return {sessao, feitos, mensagens, avisos, banco: () => banco};
}
const teste = 'teste';

test('com a leitura ainda liberada, o pacote abre sozinho', async () => {
    const {sessao, feitos} = montar({guardada: referencia({permissao: 'granted'})});
    await sessao.iniciar();
    assert.deepEqual(feitos, ['abrir roupas.zip']);
});

test('quando falta permissão, o painel oferece reabrir pelo nome e só pergunta depois do clique', async () => {
    const guardada = referencia(), {sessao, feitos} = montar({guardada});
    await sessao.iniciar();
    assert.deepEqual(feitos, ['oferecer roupas.zip']);
    assert.equal(guardada.pedidos, 0);
    await sessao.reabrir();
    assert.deepEqual(feitos, ['oferecer roupas.zip', 'abrir roupas.zip']);
});

test('abrir um salvo pede a permissão, reabre o pacote e abre aquele personagem', async () => {
    const guardada = referencia(), {sessao, feitos, mensagens} = montar({guardada});
    await sessao.iniciar();
    await sessao.abrirSalvo('b', teste);
    assert.deepEqual(feitos, ['oferecer roupas.zip', 'abrir roupas.zip', 'personagem b em roupas.zip']);
    assert.equal(guardada.pedidos, 1);
    assert.deepEqual(mensagens, []);
});

test('o navegador que não lembra o pacote recebe um aviso próprio, fora das mensagens', async () => {
    const {sessao, avisos, mensagens} = montar({pode: false});
    await sessao.iniciar();
    assert.equal(avisos.length, 1);
    assert.match(avisos[0], /toda vez.*Chrome.*Edge/);
    assert.deepEqual(mensagens, []);
});

test('sem pacote lembrado, abrir um salvo explica o que fazer', async () => {
    const {sessao, feitos, mensagens} = montar();
    await sessao.iniciar();
    await sessao.abrirSalvo('b', teste);
    assert.deepEqual(feitos, []);
    assert.match(mensagens[0], /Abra primeiro o pacote com as peças de “teste”/);
});

test('com o pacote aberto, abrir um salvo não pergunta nada', async () => {
    const {sessao, feitos} = montar();
    await sessao.usar(referencia({permissao: 'granted'}));
    await sessao.abrirSalvo('a', teste);
    assert.deepEqual(feitos, ['abrir roupas.zip', 'personagem a em roupas.zip']);
});

test('permissão negada: explica, mantém o botão e não abre nada', async () => {
    const {sessao, feitos, mensagens} = montar({guardada: referencia({resposta: 'denied'})});
    await sessao.iniciar();
    await sessao.abrirSalvo('b', teste);
    assert.deepEqual(feitos, ['oferecer roupas.zip', 'oferecer roupas.zip']);
    assert.match(mensagens[0], /não liberou a leitura de “roupas\.zip”.*Reabrir.*Abrir pacote.*continuam aqui/);
});

test('pergunta fechada sem resposta permite tentar de novo', async () => {
    const guardada = referencia({resposta: 'prompt'}), {sessao, feitos} = montar({guardada});
    await sessao.iniciar();
    await sessao.reabrir();
    await sessao.reabrir();
    assert.equal(guardada.pedidos, 2);
    assert.ok(!feitos.includes('abrir roupas.zip'));
});

test('arquivo que sumiu: explica nos dois caminhos', async () => {
    for (const permissao of ['granted', 'prompt']) {
        const {sessao, feitos, mensagens} = montar({guardada: referencia({permissao, sumiu: true})});
        await sessao.iniciar();
        if (permissao === 'prompt')
            await sessao.abrirSalvo('b', teste);
        assert.match(mensagens[0], /Não encontrei “roupas\.zip”.*movido, renomeado ou apagado.*Abrir pacote.*continuam aqui/);
        assert.equal(feitos.at(-1), 'oferecer roupas.zip');
    }
});

test('arquivo trocado por outro que não abre: não abre o personagem nem esquece a referência', async () => {
    const guardada = referencia(), {sessao, feitos, banco} = montar({guardada, abre: false});
    await sessao.iniciar();
    await sessao.abrirSalvo('b', teste);
    assert.deepEqual(feitos, ['oferecer roupas.zip', 'recusar roupas.zip']);
    assert.equal(banco(), guardada);
});

test('só um pacote que abriu passa a ser o lembrado', async () => {
    const boa = referencia({nome: 'boa.zip', permissao: 'granted'}), ruim = montar({guardada: boa, abre: false}), certo = montar({guardada: boa});
    await ruim.sessao.usar(referencia({nome: 'ruim.zip', permissao: 'granted'}));
    assert.equal(ruim.banco().name, 'boa.zip');
    await certo.sessao.usar(referencia({nome: 'nova.zip', permissao: 'granted'}));
    assert.equal(certo.banco().name, 'nova.zip');
});

test('falha ao guardar a referência aparece no aviso que fica', async () => {
    const {sessao, avisos, feitos} = montar({falhaAoGuardar: true});
    await sessao.usar(referencia({permissao: 'granted'}));
    assert.deepEqual(feitos, ['abrir roupas.zip']);
    await new Promise(r => setImmediate(r)); // o pacote abre sem esperar o banco
    assert.match(avisos[0], /não conseguiu lembrar este pacote.*toda vez/);
});

test('clicar num salvo enquanto o pacote abre sozinho abre o pacote e aquele personagem, sem perguntar', async () => {
    const guardada = referencia({permissao: 'granted'}), {sessao, feitos} = montar({guardada});
    await Promise.all([sessao.iniciar(), sessao.abrirSalvo('b', teste)]);
    assert.deepEqual(feitos, ['abrir roupas.zip', 'personagem b em roupas.zip']);
    assert.equal(guardada.pedidos, 0);
});

test('a leitura antiga que termina depois não abre, não fala e não vira a lembrada', async () => {
    const velha = referencia({nome: 'velha.zip', permissao: 'granted'}), {sessao, feitos, mensagens, banco} = montar({guardada: velha});
    let soltar;
    velha.getFile = () => new Promise((_, nao) => { soltar = nao; });
    const inicio = sessao.iniciar();
    await new Promise(r => setImmediate(r));
    await sessao.usar(referencia({nome: 'nova.zip', permissao: 'granted'}));
    soltar(Error('sumiu'));
    await inicio;
    assert.deepEqual(feitos, ['abrir nova.zip']);
    assert.deepEqual(mensagens, []);
    assert.equal(banco().name, 'nova.zip');
});

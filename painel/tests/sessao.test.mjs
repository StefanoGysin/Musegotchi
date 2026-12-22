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

function montar({pode = true, guardada = null, abre = true, falhaAoGuardar = false} = {}) {
    const feitos = [], mensagens = [], avisos = [];
    let pacote = null, banco = guardada;
    const sessao = criarSessao({
        podeLembrar: () => pode,
        async guardar(r) {
            if (falhaAoGuardar)
                throw Error('cheio');
            banco = r;
        },
        recuperar: async () => banco
    }, {
        dizer: texto => mensagens.push(texto), avisar: texto => avisos.push(texto),
        oferecer: nome => feitos.push(`oferecer ${nome}`), temPacote: () => Boolean(pacote),
        async abrirArquivo(arquivo) {
            if (abre)
                pacote = arquivo;
            feitos.push(`${abre ? 'abrir' : 'recusar'} ${arquivo.name}`);
            return abre;
        },
        abrirPersonagem: chave => feitos.push(`personagem ${chave} em ${pacote?.name}`)
    });
    return {sessao, feitos, mensagens, avisos, banco: () => banco};
}
const teste = {nome: 'teste'};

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

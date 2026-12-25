// Liga a página à mesa de montagem: desenha o estado que ela decide e entrega a ela o que a pessoa faz.
// Nenhuma regra mora aqui. Textos do pacote e das montagens entram sempre como texto, nunca como HTML.
import {ErroDoPacote, abrirPacote, indiceDaImagem} from './modulos/pacote.js';
import {LIMITES} from './modulos/limites.js';
import {DIRECOES, GESTOS, GESTOS_DA_PLACA, MODOS, MOMENTOS_DA_PLACA, POSES, TIPOS, VAGAS, direcaoMaisProxima, frasesDeAviso, indiceDaAcao} from './modulos/ragnarok.js';
import {bloqueio, indisponivel, ocupacoesPossiveis, procurar, vagaConhecida} from './modulos/roupas.js';
import {ErroDeMontagem, criarArmario, limparNome} from './modulos/personagens.js';
import {abrirArmazens, acertarContador, criarTranca} from './modulos/armazens.js';
import {criarRascunho} from './modulos/rascunho.js';
import {aparece, desenharSozinha, montar} from './modulos/montador.js';
import {criarMesa, podeSalvar} from './modulos/mesa.js';
import {abrirPalco} from './modulos/palco.js';
import {conferirArquivo, gerarArquivo} from './modulos/placa.js';
import {criarAparelho, tamanho} from './modulos/aparelho.js';
import * as memoria from './modulos/lembrar.js';
import {criarSessao} from './modulos/sessao.js';

const el = id => document.getElementById(id);
const numero = n => n.toLocaleString('pt-BR');
const VELOCIDADE = 120; // pixels do palco por segundo
const POR_VEZ = 60;
const MAIOR_CHAO = 520; // largura em pixels do sprite. Nada mais longe do pé que isto aparece.

function no(tag, props = {}, ...filhos) {
    const item = Object.assign(document.createElement(tag), props);
    item.append(...filhos.filter(f => f !== null));
    return item;
}
function botao(texto, aoClicar, props = {}) {
    return no('button', {type: 'button', textContent: texto, onclick: aoClicar, ...props});
}

// O nome da peça pode quebrar de linha depois do sublinhado.
function nomeDaPeca(nome) {
    return no('strong', {}, ...nome.split('_').flatMap((parte, i) => i ? ['_', no('wbr'), parte] : [parte]));
}

// ---- Mensagens ----

function dizer(texto, erro = false) {
    el('textoDaMensagem').textContent = texto;
    el('mensagem').classList.toggle('erro', erro);
    el('mensagem').hidden = !texto;
}
function dizerErro(erro) {
    if (!(erro instanceof ErroDoPacote) && !(erro instanceof ErroDeMontagem))
        console.error(erro);
    dizer(erro.message || 'Algo deu errado.', true);
}
el('fecharMensagem').onclick = () => dizer('');

// Fica na tela até a página fechar, uma linha por motivo.
function avisar(texto) {
    el('avisoDoNavegador').append(no('p', {textContent: texto}));
    el('avisoDoNavegador').hidden = false;
}

// Devolve null se a pessoa cancelar. Com valor, devolve o texto digitado. Sem ele, true.
function perguntar(texto, confirmar, valor = null) {
    const caixa = el('pergunta');
    el('textoDaPergunta').textContent = texto;
    el('confirmar').textContent = confirmar;
    el('campoDaPergunta').hidden = valor === null;
    el('respostaDaPergunta').value = valor ?? '';
    caixa.returnValue = '';
    caixa.showModal();
    return new Promise(resolver => caixa.addEventListener('close', () =>
        resolver(caixa.returnValue === 'sim' ? valor === null || el('respostaDaPergunta').value : null), {once: true}));
}
// Enter confirma. Sem isto o navegador acionaria o primeiro botão, Cancelar.
el('respostaDaPergunta').onkeydown = evento => {
    if (evento.key === 'Enter') {
        evento.preventDefault();
        el('confirmar').click();
    }
};

// ---- Palco ----

const tela = el('chao');
let palco = null, emCena = null, retomar = {}, postura = '';

function paraCanvas({w, h, px}) {
    const c = no('canvas', {width: w, height: h});
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), 0, 0);
    return c;
}
function convidar(texto) {
    el('convite').textContent = texto;
    el('convite').hidden = !texto;
}
function habilitarComandos(sim) {
    for (const b of document.querySelectorAll('#comandos button'))
        b.disabled = !sim;
}
function marcar(estado = {}) {
    for (const b of el('gestos').children)
        b.setAttribute('aria-pressed', String(b.dataset.gesto === estado.acao));
    for (const b of el('direcoes').querySelectorAll('button'))
        b.setAttribute('aria-pressed', String(Number(b.dataset.direcao) === estado.direcao));
    const olhando = MODOS[estado.acao] === 'olhar';
    for (const b of el('olhares').children) {
        b.setAttribute('aria-pressed', String(olhando && Number(b.dataset.olhar) === estado.olhar));
        b.disabled = !olhando;
    }
}
function informar(estado) {
    const {acao, direcao, olhar, aviso, carregando} = estado;
    const nova = [acao, direcao, olhar, aviso, carregando].join();
    if (nova === postura)
        return;
    postura = nova;
    marcar(estado);
    el('postura').textContent = [GESTOS.find(g => g.chave === acao).nome, DIRECOES[direcao],
        carregando ? 'Carregando…' : aviso].filter(Boolean).join(' · ');
}

// Dois pixels da tela para cada pixel do sprite, sem deformar. A altura deixa os comandos à vista
// quando a janela permite, e nunca corta o chão. Mudar o tamanho também apaga o que estava desenhado.
function medidas() {
    return [Math.max(150, Math.min(MAIOR_CHAO, Math.floor(el('moldura').clientWidth / 2))),
        Math.max(240, Math.min(320, Math.floor((innerHeight - 400) / 2)))];
}
function dimensionar() {
    [tela.width, tela.height] = medidas();
    tela.style.width = tela.width * 2 + 'px';
    tela.style.height = tela.height * 2 + 'px';
}
function fecharPalco() {
    if (palco) {
        const {x, y, acao, direcao, olhar} = palco.estado;
        retomar = {x, y, acao: MODOS[acao] === 'umaVez' ? 'parado' : acao, direcao, olhar};
        palco.fechar();
        palco = null;
    }
    dimensionar();
    delete tela.dataset.personagem;
    postura = '';
    el('postura').textContent = '';
    marcar();
    habilitarComandos(false);
}
// Troca o que está em cena. Sem personagem, o chão fica vazio com o convite.
function encenar(cena, convite) {
    fecharPalco();
    emCena = cena;
    convidar(convite);
    if (!cena)
        return;
    const {personagem, unidadeMs} = cena;
    habilitarComandos(true);
    const fonte = async (gesto, direcao) => {
        try {
            return [...montar(personagem, indiceDaAcao(gesto, direcao), MODOS[gesto], unidadeMs)].map(q => ({
                imagem: q.imagem && paraCanvas(q.imagem), origem: q.origem, duracao: q.duracao, movimento: q.movimento
            }));
        } catch (erro) {
            // O palco volta para parado e só sabe que falhou. O motivo, com o número da peça, sai aqui.
            if (emCena === cena && erro instanceof ErroDoPacote)
                dizerErro(erro);
            throw erro;
        }
    };
    tela.dataset.personagem = [personagem.base, personagem.cabeca, ...VAGAS.map(v => personagem.chapeus[v])].map(p => p?.id ?? '-').join(' ');
    palco = abrirPalco(tela, fonte, {
        regras: {modos: MODOS, direcaoMaisProxima, maxPixels: LIMITES.pixelsGuardados}, inicial: retomar, velocidade: VELOCIDADE, informar,
        controles: [el('comandos')]
    });
}
// A janela mudou de tamanho: mede de novo e reabre a mesma cena, na mesma pose.
function acomodar() {
    const [largura, altura] = medidas();
    if (largura !== tela.width || altura !== tela.height)
        encenar(emCena, el('convite').hidden ? '' : el('convite').textContent);
}
new ResizeObserver(acomodar).observe(el('moldura'));
addEventListener('resize', acomodar);

for (const {chave, nome} of GESTOS)
    el('gestos').append(botao(nome, () => palco?.tocar(chave), {disabled: true}));
[...el('gestos').children].forEach((b, i) => { b.dataset.gesto = GESTOS[i].chave; });
for (const [i, seta] of [[3, '↖'], [4, '↑'], [5, '↗'], [2, '←'], null, [6, '→'], [1, '↙'], [0, '↓'], [7, '↘']].map(x => x ?? [])) {
    const b = seta ? botao(seta, () => palco?.virar(i), {disabled: true, title: DIRECOES[i], ariaLabel: DIRECOES[i]}) : no('span');
    if (seta)
        b.dataset.direcao = i;
    el('direcoes').append(b);
}
for (const b of el('olhares').children)
    b.onclick = () => palco?.olhar(Number(b.dataset.olhar));

// ---- A mesa ----

function linhasDosLugares({pacote, selecao}) {
    const linha = (rotulo, id, detalhe) => {
        const p = id && pacote.entradas.get(id);
        return no('li', {className: 'lugar'}, no('span', {textContent: rotulo}),
            p ? no('span', {}, nomeDaPeca(p.nome), no('small', {textContent: ['#' + id, detalhe].filter(Boolean).join(' · ')})) :
                no('small', {textContent: 'Vazio'}),
            p ? botao('Tirar', () => mesa.tirar(id), {ariaLabel: `Tirar ${p.nome}`}) : no('span'),
            ...(p ? frasesDeAviso(p.avisos).map(f => no('p', {className: 'aviso', textContent: f})) : []));
    };
    const linhas = [linha('Base', selecao.base), linha('Cabeça', selecao.cabeca)];
    for (const vaga of VAGAS) {
        const c = selecao.chapeus.find(x => x.ocupacao.split('+').includes(vaga));
        const detalhe = c && (!vagaConhecida(pacote.entradas.get(c.id)) ? 'vaga escolhida por você' :
            c.ocupacao.includes('+') ? c.ocupacao.replaceAll('+', ' + ') : '');
        linhas.push(linha(vaga[0].toUpperCase() + vaga.slice(1), c?.id, detalhe));
    }
    return linhas;
}
function convite({pacote, selecao, situacao}) {
    return !pacote ? 'Abra um pacote de peças para começar.' : situacao === 'pendente' ? 'Carregando personagem…' :
        situacao === 'recusada' ? 'Não montei este personagem. Veja a mensagem no alto da página.' :
            selecao.base ? '' : 'Escolha um corpo ou uma montaria.';
}
// Tudo que pode falhar é montado antes. A função devolvida só coloca no lugar.
function preparar(novo, antigo) {
    const linhas = linhasDosLugares(novo), texto = convite(novo);
    return () => {
        el('lugares').replaceChildren(...linhas);
        el('botaoSalvar').disabled = !podeSalvar(novo);
        el('enviar').disabled = !podeSalvar(novo) || aparelho.estado().ocupada;
        el('enviar').title = podeSalvar(novo) ? '' : 'Monte um personagem no palco primeiro.';
        if (el('nome').value !== novo.nome)
            el('nome').value = novo.nome;
        if (novo.pacote !== antigo.pacote)
            trocarPacote();
        if (novo.selecao !== antigo.selecao)
            marcarPecas();
        if (novo.aberto !== antigo.aberto || novo.pacote !== antigo.pacote)
            mostrarSalvos();
        if (novo.situacao !== antigo.situacao || novo.selecao !== antigo.selecao || novo.personagem !== antigo.personagem)
            encenar(novo.situacao === 'pronta' && novo.selecao.base ? {personagem: novo.personagem, unidadeMs: novo.pacote.unidadeMs} : null, texto);
        else if (!palco)
            convidar(texto);
    };
}

const {aba, geral, bloqueado} = abrirArmazens(window);
const entreAbas = {contador: memoria, geral};
// O que está só na memória desta página nenhuma outra aba muda.
const armario = criarArmario(geral, geral.soDestaPagina ? {} : {trancar: criarTranca(navigator.locks, entreAbas)});
const mesa = criarMesa({abrirPacote, armario, rascunho: criarRascunho({aba, geral}),
    aparece: (personagem, {unidadeMs}) => aparece(personagem, POSES, MAIOR_CHAO, unidadeMs), tela: {
    preparar, dizer, erro: dizerErro, perguntar, salvos: () => mostrarSalvos(),
    abrindo(nome) {
        if (nome)
            el('estadoDoPacote').textContent = `Abrindo ${nome}…`;
        else
            mostrarEstado();
    },
    baixar(nome, texto) {
        const url = URL.createObjectURL(new Blob([texto], {type: 'application/json'}));
        no('a', {href: url, download: nome}).click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
}});
const sessao = criarSessao(memoria, mesa, {
    dizer, avisar,
    oferecer(nome) {
        convidar(`Clique em “Reabrir ${nome}” para continuar.`);
        el('reabrir').textContent = `Reabrir ${nome}`;
        el('reabrir').hidden = false;
    }
});
el('nome').oninput = () => mesa.digitar(el('nome').value);

// ---- Guarda-roupa ----

let achadas = [], mostradas = 0;
let escolhendoVaga = null; // a peça com a pergunta da vaga aberta na lista
const filaDeMiniaturas = [];
let miniaturasAbertas = 0;

async function desenharMiniatura(c, peca, dono) {
    const ficha = await dono.ficha(peca.id);
    for (const acao of ficha.acoes)
        for (const {clipes} of acao.movimentos) {
            const usadas = [...new Set(clipes.map(k => indiceDaImagem(ficha, k)))].filter(k => k !== null);
            if (!usadas.length)
                continue;
            const {imagem} = desenharSozinha(await dono.parcial(peca.id, usadas), clipes);
            if (!imagem)
                continue;
            c.width = imagem.w;
            c.height = imagem.h;
            c.getContext('2d').drawImage(paraCanvas(imagem), 0, 0);
            return;
        }
}
function proximaMiniatura() {
    while (miniaturasAbertas < 3 && filaDeMiniaturas.length) {
        const [c, peca, dono] = filaDeMiniaturas.shift();
        if (!c.isConnected || dono !== mesa.estado().pacote)
            continue;
        miniaturasAbertas++;
        // A miniatura é só um apoio. A peça com defeito explica o erro quando for escolhida.
        desenharMiniatura(c, peca, dono).catch(() => { c.title = 'Sem miniatura'; })
            .finally(() => { miniaturasAbertas--; proximaMiniatura(); });
    }
}
const olheiro = new IntersectionObserver(vistos => {
    for (const {isIntersecting, target} of vistos)
        if (isIntersecting) {
            olheiro.unobserve(target);
            filaDeMiniaturas.push([target, target.peca, mesa.estado().pacote]);
        }
    proximaMiniatura();
}, {root: el('rolagem'), rootMargin: '200px'});

function escolhaDeVaga(peca) {
    const {pacote, selecao} = mesa.estado();
    const caixa = no('div', {className: 'vagas'}, no('p', {textContent: vagaConhecida(peca) ?
        'Este chapéu pode ir em mais de um lugar. Onde coloco?' : 'O pacote não diz a vaga deste chapéu. Onde coloco?'}));
    for (const ocupacao of ocupacoesPossiveis(peca)) {
        const dono = bloqueio(selecao, peca.id, ocupacao);
        const nome = ocupacao.replaceAll('+', ' + ');
        caixa.append(botao(nome[0].toUpperCase() + nome.slice(1), () => mesa.vestir(peca, ocupacao), {
            disabled: Boolean(dono), title: dono ? `Ocupada por #${dono} · ${pacote.entradas.get(dono).nome}` : '',
            ariaPressed: String(selecao.chapeus.some(c => c.id === peca.id && c.ocupacao === ocupacao))
        }));
    }
    return caixa;
}
function cartao(peca) {
    const motivo = indisponivel(peca);
    const miniatura = no('canvas', {width: 1, height: 1, peca, ariaHidden: 'true'});
    const vaga = peca.tipo !== 'chapeus' ? '' : vagaConhecida(peca) ? peca.ocupacoes.join(' ou ').replaceAll('+', ' + ') : 'vaga a escolher';
    const item = no('li', {className: 'peca'}, no('button', {type: 'button', disabled: Boolean(motivo), onclick: () => {
        if (peca.tipo === 'chapeus' && peca.ocupacoes.length !== 1) {
            escolhendoVaga = escolhendoVaga === peca.id ? null : peca.id;
            marcarPecas();
        } else {
            escolhendoVaga = null;
            mesa.vestir(peca, peca.ocupacoes[0]);
        }
    }}, miniatura, no('span', {}, nomeDaPeca(peca.nome),
        no('small', {textContent: ['#' + peca.id, TIPOS[peca.tipo] ?? peca.tipo, peca.sexo, vaga].filter(Boolean).join(' · ')}),
        motivo ? no('small', {textContent: motivo}) : null)));
    item.dataset.id = peca.id;
    if (!motivo)
        olheiro.observe(miniatura);
    return item;
}
function marcarPecas() {
    const {pacote, selecao} = mesa.estado();
    const usadas = new Set([selecao.base, selecao.cabeca, ...selecao.chapeus.map(c => c.id)]);
    for (const item of el('lista').children) {
        const {id} = item.dataset;
        item.firstChild.setAttribute('aria-pressed', String(usadas.has(id)));
        item.querySelector('.vagas')?.remove();
        if (id === escolhendoVaga)
            item.append(escolhaDeVaga(pacote.entradas.get(id)));
    }
}
function mostrarMais() {
    if (mostradas >= achadas.length)
        return;
    el('lista').append(...achadas.slice(mostradas, mostradas + POR_VEZ).map(cartao));
    mostradas += POR_VEZ;
    marcarPecas();
}
function listarPecas() {
    const {pacote} = mesa.estado();
    achadas = procurar(pacote.pecas, {termo: el('termo').value, tipo: el('tipo').value, sexo: el('sexo').value});
    mostradas = 0;
    filaDeMiniaturas.length = 0;
    el('lista').replaceChildren();
    el('rolagem').scrollTop = 0;
    el('contagem').textContent = achadas.length ? `${numero(achadas.length)} de ${numero(pacote.pecas.length)} peças` : 'Nenhuma peça encontrada.';
    mostrarMais();
}
new IntersectionObserver(([fim]) => { if (fim.isIntersecting) mostrarMais(); },
    {root: el('rolagem'), rootMargin: '600px'}).observe(el('maisPecas'));
el('rolagem').addEventListener('scroll', () => {
    const r = el('rolagem');
    if (r.scrollHeight - r.scrollTop - r.clientHeight < 600)
        mostrarMais();
}, {passive: true});
for (const [tipo, nome] of Object.entries(TIPOS))
    el('tipo').add(new Option(nome, tipo));
el('termo').oninput = el('tipo').onchange = el('sexo').onchange = () => { escolhendoVaga = null; listarPecas(); };

// ---- Pacote ----

function trocarPacote() {
    escolhendoVaga = null;
    for (const id of ['termo', 'tipo', 'sexo'])
        el(id).disabled = false;
    el('reabrir').hidden = true;
    mostrarEstado();
    listarPecas();
}
function mostrarEstado() {
    const {pacote} = mesa.estado();
    const fora = pacote?.excluidas ?? [];
    el('estadoDoPacote').textContent = !pacote ? 'Nenhum pacote aberto' : `${pacote.nome} · ${numero(pacote.pecas.length)} peças` +
        (fora.length ? ` · Pacote parcial, sem ${fora.length > 3 ? numero(fora.length) + ' peças' : fora.map(e => '#' + e.id).join(', ')}` : '');
    el('estadoDoPacote').title = fora.map(e => `#${e.id}: ${e.motivo}`).join('\n');
}
el('reabrir').onclick = () => sessao.reabrir();
el('abrir').onclick = async () => {
    if (!memoria.podeLembrar()) {
        el('arquivoDoPacote').click();
        return;
    }
    let referencia;
    try {
        [referencia] = await showOpenFilePicker({id: 'pacote', types: [{description: 'Pacote de peças', accept: {'application/zip': ['.zip']}}]});
    } catch (erro) {
        if (erro.name !== 'AbortError')
            el('arquivoDoPacote').click();
        return;
    }
    await sessao.usar(referencia);
};
el('arquivoDoPacote').onchange = evento => {
    const [arquivo] = evento.target.files;
    evento.target.value = '';
    if (arquivo)
        sessao.abrir(arquivo);
};
addEventListener('dragover', evento => {
    evento.preventDefault();
    document.body.classList.add('soltando');
});
addEventListener('dragleave', evento => { if (!evento.relatedTarget) document.body.classList.remove('soltando'); });
addEventListener('drop', evento => {
    evento.preventDefault();
    document.body.classList.remove('soltando');
    const [item] = [...evento.dataTransfer.items].filter(i => i.kind === 'file');
    if (!item)
        return;
    // As duas leituras saem no mesmo instante, porque o navegador esvazia o evento logo depois.
    const arquivo = item.getAsFile(), espera = item.getAsFileSystemHandle?.();
    if (/\.json$/i.test(arquivo.name)) {
        mesa.importar([arquivo]);
        return;
    }
    sessao.abrir(arquivo, espera?.then(r => r?.kind === 'file' ? r : null, () => null));
});

// ---- Personagens salvos ----

function mostrarSalvos() {
    const {aberto} = mesa.estado(), salvos = armario.listar();
    el('salvos').replaceChildren(...salvos.map(({chave, nome, montagem, erro}) => {
        const item = no('li', {className: 'salvo'}, no('strong', {textContent: nome}),
            no('small', {textContent: erro ?? [montagem.base, montagem.cabeca, ...montagem.chapeus].filter(Boolean).map(p => '#' + p.id).join(' ')}),
            no('div', {className: 'acoes'},
                montagem && botao('Abrir', () => sessao.abrirSalvo(chave, nome).catch(dizerErro)),
                montagem && botao('Renomear', () => mesa.renomear(chave)),
                montagem && botao('Exportar', () => mesa.exportar(chave)),
                botao('Apagar', () => mesa.apagar(chave))));
        if (chave === aberto)
            item.dataset.aberto = '';
        return item;
    }));
    if (!salvos.length)
        el('salvos').append(no('li', {}, no('small', {textContent: 'Nenhum personagem salvo neste navegador.'})));
}
el('salvar').onsubmit = async evento => {
    evento.preventDefault();
    // O navegador pode ter preenchido o campo sem avisar. Vale o nome que está na tela.
    if (el('nome').value !== mesa.estado().nome)
        mesa.digitar(el('nome').value);
    await mesa.salvar();
    navigator.storage?.persist?.().catch(() => {});
};
el('importar').onclick = () => el('arquivoDaMontagem').click();
el('arquivoDaMontagem').onchange = evento => {
    const arquivos = [...evento.target.files];
    evento.target.value = '';
    mesa.importar(arquivos);
};
// Outra aba do painel mexeu nos salvos.
addEventListener('storage', mostrarSalvos);

// ---- Placa ----

const PLACA = {
    sem_suporte: 'Este navegador não conversa com a placa. Abra o painel no Chrome ou no Edge do computador. O resto do painel funciona aqui.',
    desligada: 'Ligue a placa no computador com o cabo USB e clique em Conectar.', ligando: 'Procurando a placa…'
};

function textoDoEnvio({nome, feito, total, pausa, restante, cancelando}) {
    return cancelando ? `Cancelando o envio de “${nome}”…` : pausa ? `“${nome}” em pausa enquanto você fala com o Muse. Continua sozinho.` :
        feito === total ? `Conferindo “${nome}” na placa…` :
            `Enviando “${nome}”: ${Math.floor(feito / total * 100)}%${restante ? `, faltam ${restante} s` : ''}`;
}
let mostrados = null;   // a lista que está na página, para não refazê-la a cada pedaço enviado
function mostrarPlaca({situacao, aviso, personagens, tela: naTela, livre, total, ocupada, envio}) {
    const ligada = situacao === 'ligada';
    el('conectar').hidden = situacao === 'sem_suporte';
    el('conectar').textContent = ligada ? 'Desconectar' : 'Conectar';
    el('conectar').disabled = situacao === 'ligando' || ocupada;
    el('estadoDaPlaca').textContent = aviso || (ligada ? `Conectada. Livres: ${tamanho(livre)} de ${tamanho(total)}.` : PLACA[situacao]);
    el('enviar').hidden = !ligada || Boolean(envio);
    el('enviar').disabled = ocupada || !podeSalvar(mesa.estado());
    el('enviar').title = podeSalvar(mesa.estado()) ? '' : 'Monte um personagem no palco primeiro.';
    el('envio').hidden = !envio;
    if (envio) {
        el('textoDoEnvio').textContent = textoDoEnvio(envio);
        el('progresso').value = Math.floor(envio.feito / envio.total * 100);
        el('cancelarEnvio').disabled = envio.cancelando || envio.feito === envio.total;
    }
    const agora = [ligada, ocupada, naTela, ...personagens.map(p => [p.onde, p.bytes, p.serve, p.nome])].join();
    if (agora === mostrados)
        return;
    mostrados = agora;
    el('naPlaca').replaceChildren(...personagens.map(({onde, bytes, serve, nome}) => {
        const item = no('li', {className: 'naPlaca'}, no('strong', {textContent: nome}),
            no('small', {textContent: serve ? tamanho(bytes) : 'Com defeito. Apague e envie de novo.'}),
            no('div', {className: 'acoes'},
                serve && onde !== naTela ? botao('Mostrar na tela', () => aparelho.mostrar(onde).catch(dizerErro), {disabled: ocupada, ariaLabel: `Mostrar ${nome} na tela da placa`}) : null,
                botao('Apagar', () => aparelho.apagar(onde).catch(dizerErro), {disabled: ocupada, ariaLabel: `Apagar ${nome} da placa`})));
        if (onde === naTela)
            item.dataset.naTela = '';
        return item;
    }));
    if (ligada && !personagens.length)
        el('naPlaca').append(no('li', {}, no('small', {textContent: 'Nenhum personagem na placa.'})));
}

const aparelho = criarAparelho({serial: navigator.serial, tela: {
    mostrar: mostrarPlaca, dizer, erro: texto => dizer(texto, true), perguntar
}});

// O arquivo do que está no palco, conferido quadro a quadro com o que o palco mostra.
function arquivoDoPalco(nome) {
    const {personagem, pacote: {unidadeMs}} = mesa.estado();
    const {bytes, reduzidas} = gerarArquivo({nome, personagem, unidadeMs, gestos: GESTOS_DA_PLACA, momentos: MOMENTOS_DA_PLACA});
    const {forma, longe} = conferirArquivo(bytes, personagem, GESTOS_DA_PLACA, MOMENTOS_DA_PLACA, unidadeMs);
    if (forma || (longe && !reduzidas.length))
        throw new ErroDoPacote('O arquivo para a placa não ficou igual ao palco, e por isso não foi enviado.');
    return bytes;
}
async function enviar() {
    if (!podeSalvar(mesa.estado()))
        return;
    dizer('');
    let {nome} = mesa.estado();
    if (!nome.trim()) {
        nome = await perguntar('Que nome este personagem vai ter na placa?', 'Enviar', '');
        if (nome === null)
            return;
        mesa.digitar(limparNome(nome));
        el('nome').value = mesa.estado().nome;
    }
    // Gerar leva até uns dois segundos e segura a página. O aviso precisa aparecer antes.
    dizer('Preparando o personagem…');
    await new Promise(r => setTimeout(r, 50));
    if (!podeSalvar(mesa.estado()))
        return;
    const bytes = arquivoDoPalco(limparNome(nome));
    dizer('');
    await aparelho.enviar(bytes);
}
el('enviar').onclick = () => enviar().catch(dizerErro);
el('cancelarEnvio').onclick = () => aparelho.cancelar();
el('conectar').onclick = () => (aparelho.estado().situacao === 'ligada' ? aparelho.desconectar() : aparelho.conectar()).catch(dizerErro);
mostrarPlaca(aparelho.estado());
if (navigator.serial) {
    navigator.serial.addEventListener('connect', () => aparelho.cabo().catch(dizerErro));
    aparelho.reconectar().catch(dizerErro);
}

if (bloqueado)
    avisar('Este navegador está bloqueando os dados deste endereço. Dá para montar, testar e exportar, mas nada fica guardado quando a página fecha, e os personagens salvos antes não aparecem.');
el('lugares').replaceChildren(...linhasDosLugares(mesa.estado()));
mostrarSalvos();
acertarContador(navigator.locks, entreAbas);
encenar(null, convite(mesa.estado()));
sessao.iniciar().catch(dizerErro);

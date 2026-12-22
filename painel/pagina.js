// Liga a página aos módulos: mostra o guarda-roupa, a seleção, o palco e os personagens salvos.
// Textos do pacote e das montagens entram sempre como texto, nunca como HTML.
import {ErroDoPacote, abrirPacote} from './modulos/pacote.js';
import {DIRECOES, GESTOS, MODOS, TIPOS, VAGAS, direcaoMaisProxima, frasesDeAviso, indiceDaAcao} from './modulos/ragnarok.js';
import {VAZIA, bloqueio, despir, indisponivel, ocupacoesPossiveis, procurar, vagaConhecida, vestir} from './modulos/roupas.js';
import {ErroDeMontagem, criarArmario, criarMontagem, lerMontagem, marcarPecas as marcas, resolver} from './modulos/personagens.js';
import {criarRascunho} from './modulos/rascunho.js';
import {desenharClipes, montar} from './modulos/montador.js';
import {criarExibidor} from './modulos/exibidor.js';
import {abrirPalco} from './modulos/palco.js';
import * as memoria from './modulos/lembrar.js';
import {criarSessao} from './modulos/sessao.js';

const el = id => document.getElementById(id);
const numero = n => n.toLocaleString('pt-BR');
const VELOCIDADE = 120; // pixels do palco por segundo
const POR_VEZ = 60;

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

// esperando diz que a montagem da última vez não coube no pacote aberto e continua guardada.
let pacote = null, selecao = VAZIA, aberto = null, esperando = false;
const armario = criarArmario(localStorage);
const rascunho = criarRascunho([sessionStorage, localStorage]);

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
let palco = null, retomar = {}, postura = '';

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
function dimensionar() {
    tela.width = Math.max(150, Math.min(520, Math.floor(el('moldura').clientWidth / 2)));
    tela.height = Math.max(240, Math.min(320, Math.floor((innerHeight - 400) / 2)));
    tela.style.width = tela.width * 2 + 'px';
    tela.style.height = tela.height * 2 + 'px';
}

const exibir = criarExibidor({
    limpar() {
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
        convidar(!pacote ? 'Abra um pacote de peças para começar.' :
            selecao.base ? 'Carregando personagem…' : 'Escolha um corpo ou uma montaria.');
    },
    mostrar(personagem) {
        const {unidadeMs} = pacote;
        convidar('');
        habilitarComandos(true);
        const fonte = async (gesto, direcao) =>
            [...montar(personagem, indiceDaAcao(gesto, direcao), unidadeMs)].map(q => ({
                imagem: q.imagem && paraCanvas(q.imagem), origem: q.origem, duracao: q.duracao, movimento: q.movimento
            }));
        tela.dataset.personagem = [personagem.base, personagem.cabeca, ...VAGAS.map(v => personagem.chapeus[v])]
            .map(p => p?.id ?? '-').join(' ');
        palco = abrirPalco(tela, fonte, {
            regras: {modos: MODOS, direcaoMaisProxima}, inicial: retomar, velocidade: VELOCIDADE, informar,
            controles: [el('comandos')]
        });
    },
    falhar(erro) {
        convidar('Não montei este personagem. Veja a mensagem no alto da página.');
        dizerErro(erro);
    }
});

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

// ---- Seleção ----

function trocarSelecao(nova) {
    selecao = nova;
    mostrarLugares();
    marcarPecas();
    exibir(selecao, id => pacote.peca(id));
}
// Abrir um pacote apenas lê o rascunho. Enquanto ele espera o pacote certo, só outra montagem o troca.
function anotar() {
    if (pacote && !esperando)
        rascunho.anotar({nome: el('nome').value, aberto, pecas: marcas(selecao, pacote.entradas)});
}
function escolher(nova) {
    trocarSelecao(nova);
    esperando = false;
    anotar();
}
el('nome').oninput = anotar;
function vestirPeca(peca, ocupacao) {
    try {
        const {selecao: nova, tirados} = vestir(selecao, peca, pacote.entradas, ocupacao);
        dizer(tirados.length ? 'Saiu do personagem, por não combinar com a escolha nova: ' +
            tirados.map(id => `#${id} · ${pacote.entradas.get(id).nome}`).join(', ') + '.' : '');
        escolher(nova);
    } catch (erro) {
        dizerErro(erro);
    }
}

function mostrarLugares() {
    const linha = (rotulo, id, detalhe) => {
        const p = id && pacote.entradas.get(id);
        return no('li', {className: 'lugar'}, no('span', {textContent: rotulo}),
            p ? no('span', {}, nomeDaPeca(p.nome), no('small', {textContent: ['#' + id, detalhe].filter(Boolean).join(' · ')})) :
                no('small', {textContent: 'Vazio'}),
            p ? botao('Tirar', () => { dizer(''); escolher(despir(selecao, id)); }, {ariaLabel: `Tirar ${p.nome}`}) : no('span'),
            ...(p ? frasesDeAviso(p.avisos).map(f => no('p', {className: 'aviso', textContent: f})) : []));
    };
    const linhas = [linha('Base', selecao.base), linha('Cabeça', selecao.cabeca)];
    for (const vaga of VAGAS) {
        const c = selecao.chapeus.find(x => x.ocupacao.split('+').includes(vaga));
        const detalhe = c && (!vagaConhecida(pacote.entradas.get(c.id)) ? 'vaga escolhida por você' :
            c.ocupacao.includes('+') ? c.ocupacao.replaceAll('+', ' + ') : '');
        linhas.push(linha(vaga[0].toUpperCase() + vaga.slice(1), c?.id, detalhe));
    }
    el('lugares').replaceChildren(...linhas);
    el('botaoSalvar').disabled = !selecao.base;
}

// ---- Guarda-roupa ----

let achadas = [], mostradas = 0, escolhendoVaga = null;
const filaDeMiniaturas = [];
let miniaturasAbertas = 0;

async function desenharMiniatura(c, peca, dono) {
    const ficha = await dono.ficha(peca.id);
    for (const acao of ficha.acoes)
        for (const {clipes} of acao.movimentos) {
            const usadas = [...new Set(clipes.filter(k => k.idx >= 0).map(k => k.idx + (k.tipo === 1 ? ficha.indexadas : 0)))]
                .filter(k => k < ficha.imagens.length);
            if (!usadas.length)
                continue;
            const {imagem} = desenharClipes(await dono.parcial(peca.id, usadas), clipes);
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
        if (!c.isConnected || dono !== pacote)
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
            filaDeMiniaturas.push([target, target.peca, pacote]);
        }
    proximaMiniatura();
}, {root: el('rolagem'), rootMargin: '200px'});

function escolhaDeVaga(peca) {
    const caixa = no('div', {className: 'vagas'}, no('p', {textContent: vagaConhecida(peca) ?
        'Este chapéu pode ir em mais de um lugar. Onde coloco?' : 'O pacote não diz a vaga deste chapéu. Onde coloco?'}));
    for (const ocupacao of ocupacoesPossiveis(peca)) {
        const dono = bloqueio(selecao, peca.id, ocupacao);
        const nome = ocupacao.replaceAll('+', ' + ');
        caixa.append(botao(nome[0].toUpperCase() + nome.slice(1), () => vestirPeca(peca, ocupacao), {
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
            vestirPeca(peca, peca.ocupacoes[0]);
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

let abertura = 0;

// Devolve se o pacote abriu e ainda é o último pedido.
async function usarArquivo(arquivo) {
    const minha = ++abertura;
    el('estadoDoPacote').textContent = `Abrindo ${arquivo.name}…`;
    let novo;
    try {
        novo = await abrirPacote(arquivo);
    } catch (erro) {
        if (minha !== abertura)
            return false;
        mostrarEstado();
        dizerErro(new ErroDoPacote(`Não abri “${arquivo.name}”. ${erro.message}${pacote ? ' O pacote anterior continua aberto.' : ''}`));
        return false;
    }
    if (minha !== abertura)
        return false;
    // A montagem que estava na tela só volta se o pacote novo tiver todas as peças. Senão ela espera.
    let volta = VAZIA, aviso = '', guardado = null;
    aberto = null;
    try {
        guardado = rascunho.ler();
        if (guardado) {
            const {selecao: nova, mudadas} = resolver(guardado.pecas, novo.entradas);
            volta = nova;
            aberto = armario.listar().some(p => p.chave === guardado.aberto) ? guardado.aberto : null;
            el('nome').value ||= guardado.nome;
            if (mudadas.length)
                aviso = `A montagem voltou, mas ${mudadas.map(id => '#' + id).join(', ')} mudou no pacote. Confira o desenho.`;
        }
    } catch (erro) {
        aviso = guardado ? `A montagem que estava na tela não voltou. ${erro.message} Ela volta quando você abrir o pacote certo, se não montar outra antes.` : erro.message;
    }
    esperando = Boolean(guardado && aviso && volta === VAZIA);
    pacote = Object.assign(novo, {nome: arquivo.name});
    escolhendoVaga = null;
    for (const id of ['termo', 'tipo', 'sexo'])
        el(id).disabled = false;
    el('reabrir').hidden = true;
    mostrarEstado();
    dizer(aviso);
    listarPecas();
    mostrarSalvos();
    trocarSelecao(volta);
    return true;
}
function mostrarEstado() {
    const fora = pacote?.excluidas ?? [];
    el('estadoDoPacote').textContent = !pacote ? 'Nenhum pacote aberto' : `${pacote.nome} · ${numero(pacote.pecas.length)} peças` +
        (fora.length ? ` · Pacote parcial, sem ${fora.length > 3 ? numero(fora.length) + ' peças' : fora.map(e => '#' + e.id).join(', ')}` : '');
    el('estadoDoPacote').title = fora.map(e => `#${e.id}: ${e.motivo}`).join('\n');
}
const sessao = criarSessao(memoria, {
    dizer, temPacote: () => Boolean(pacote), abrirArquivo: usarArquivo, abrirPersonagem,
    avisar(texto) {
        el('avisoDoNavegador').textContent = texto;
        el('avisoDoNavegador').hidden = false;
    },
    oferecer(nome) {
        convidar(`Clique em “Reabrir ${nome}” para continuar.`);
        el('reabrir').textContent = `Reabrir ${nome}`;
        el('reabrir').hidden = false;
    }
});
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
addEventListener('drop', async evento => {
    evento.preventDefault();
    document.body.classList.remove('soltando');
    const [item] = [...evento.dataTransfer.items].filter(i => i.kind === 'file');
    if (!item)
        return;
    // As duas leituras saem no mesmo instante, porque o navegador esvazia o evento logo depois.
    const arquivo = item.getAsFile(), espera = item.getAsFileSystemHandle?.();
    if (/\.json$/i.test(arquivo.name)) {
        importar([arquivo]);
        return;
    }
    const referencia = await espera?.catch(() => null);
    sessao.abrir(arquivo, referencia?.kind === 'file' ? referencia : null);
});

// ---- Personagens salvos ----

function abrirPersonagem(chave, montagem) {
    try {
        const {selecao: nova, mudadas} = resolver(montagem, pacote.entradas);
        aberto = chave;
        el('nome').value = montagem.nome;
        dizer(mudadas.length ? `Abri “${montagem.nome}”, mas ${mudadas.map(id => '#' + id).join(', ')} mudou no pacote desde que você salvou. Confira o desenho.` : '');
        escolher(nova);
        mostrarSalvos();
    } catch (erro) {
        dizerErro(new ErroDeMontagem(`Não abri “${montagem.nome}”. ${erro.message} Ele continua salvo.`));
    }
}
function exportar(montagem) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(montagem, null, 2)], {type: 'application/json'}));
    no('a', {href: url, download: montagem.nome.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-') + '.montagem.json'}).click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function mostrarSalvos() {
    const salvos = armario.listar();
    el('salvos').replaceChildren(...salvos.map(({chave, nome, montagem, erro}) => {
        const item = no('li', {className: 'salvo'}, no('strong', {textContent: nome}),
            no('small', {textContent: erro ?? [montagem.base, montagem.cabeca, ...montagem.chapeus].filter(Boolean).map(p => '#' + p.id).join(' ')}),
            no('div', {className: 'acoes'},
                montagem && botao('Abrir', () => sessao.abrirSalvo(chave, montagem).catch(dizerErro)),
                montagem && botao('Renomear', () => renomear(chave, nome)),
                montagem && botao('Exportar', () => exportar(montagem)),
                botao('Apagar', () => apagar(chave, nome))));
        if (chave === aberto)
            item.dataset.aberto = '';
        return item;
    }));
    if (!salvos.length)
        el('salvos').append(no('li', {}, no('small', {textContent: 'Nenhum personagem salvo neste navegador.'})));
}
async function renomear(chave, nome) {
    const novo = await perguntar(`Novo nome para “${nome}”`, 'Renomear', nome);
    if (novo === null)
        return;
    try {
        armario.renomear(chave, novo);
        if (chave === aberto)
            el('nome').value = novo.trim();
        anotar();
        dizer('');
    } catch (erro) {
        dizerErro(erro);
    }
    mostrarSalvos();
}
async function apagar(chave, nome) {
    if (!await perguntar(`Apagar “${nome}”? Não dá para desfazer.`, 'Apagar'))
        return;
    armario.apagar(chave);
    if (chave === aberto)
        aberto = null;
    anotar();
    mostrarSalvos();
}
el('salvar').onsubmit = async evento => {
    evento.preventDefault();
    try {
        const montagem = criarMontagem(el('nome').value, selecao, pacote.entradas);
        const igual = armario.comNome(montagem.nome);
        // Trocar o conteúdo de um personagem salvo sempre pede confirmação, mesmo quando ele está aberto.
        if (igual && JSON.stringify(igual.montagem) !== JSON.stringify(montagem) &&
            !await perguntar(`“${igual.nome}” já está salvo. Trocar pela montagem atual?`, 'Trocar'))
            return;
        aberto = armario.salvar(montagem, igual?.chave);
        anotar();
        navigator.storage?.persist?.().catch(() => {});
        dizer(`Salvei “${montagem.nome}” neste navegador.`);
    } catch (erro) {
        dizerErro(erro);
    }
    mostrarSalvos();
};
async function importar(arquivos) {
    const feitos = [], falhas = [];
    let ultimo;
    for (const arquivo of arquivos) {
        try {
            const montagem = lerMontagem(await arquivo.slice(0, 2 ** 20).text());
            const {chave, nome} = armario.importar(montagem);
            ultimo = [chave, {...montagem, nome}];
            feitos.push(`“${nome}”`);
        } catch (erro) {
            falhas.push(`“${arquivo.name}”: ${erro.message}`);
        }
    }
    mostrarSalvos();
    if (feitos.length === 1 && !falhas.length && pacote)
        abrirPersonagem(...ultimo);
    else
        dizer([feitos.length ? `Importei ${feitos.join(', ')}.` : '', falhas.length ? `Não importei ${falhas.join(' ')}` : '']
            .filter(Boolean).join(' '), falhas.length > 0);
}
el('importar').onclick = () => el('arquivoDaMontagem').click();
el('arquivoDaMontagem').onchange = evento => {
    const arquivos = [...evento.target.files];
    evento.target.value = '';
    importar(arquivos);
};
// Outra aba do painel mexeu nos salvos.
addEventListener('storage', mostrarSalvos);

mostrarLugares();
mostrarSalvos();
exibir(selecao);
sessao.iniciar().catch(dizerErro);

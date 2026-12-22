// Contrato da coleção de peças do ro-sprites, versão 1. Lê o índice geral e, sob demanda, cada peça,
// e recusa o que não confere, sempre com o ID e o campo. Não sabe montar nem o que cada tipo significa.
import {LIMITES} from './limites.js';
import {ErroDoPacote, abrirZip} from './zip.js';
import {lerPng} from './png.js';

export {ErroDoPacote};

const UNIDADE_MS = 25;
const PECAS_ABERTAS = 24;
const IMAGENS_POR_VEZ = 8;
const utf8 = new TextDecoder('utf-8', {fatal: true});

const inteiro = Number.isSafeInteger;
const objeto = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const lista = (x, teste) => Array.isArray(x) && x.every(teste);
const texto = x => typeof x === 'string';
const mesmaLista = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

async function sha256(bytes) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(h, b => b.toString(16).padStart(2, '0')).join('');
}

function json(bytes, nome) {
    try {
        return JSON.parse(utf8.decode(bytes));
    } catch {
        throw new ErroDoPacote(`${nome} não é um JSON legível`);
    }
}

// Em que posição da lista de imagens o clipe cai, ou null quando a referência não existe no grupo dele.
export function indiceDaImagem({indexadas, imagens}, {idx, tipo}) {
    const [inicio, quantas] = tipo === 0 ? [0, indexadas] : tipo === 1 ? [indexadas, imagens.length - indexadas] : [0, 0];
    return idx >= 0 && idx < quantas ? inicio + idx : null;
}

const inteiros = n => x => lista(x, inteiro) && x.length === n;
// O que cada aviso conhecido leva na lista. Um aviso novo é aceito, mas só o nome dele é mostrado.
const AVISOS = {
    rle: inteiros(3), vaga_manual: texto, acoes_ausentes: inteiro, acao_vazia: inteiro, base_sem_imagem: inteiro, acao_curta: inteiro,
    grupo_incompleto: inteiro, versao_sem_tempos: inteiro, tempo_ausente: inteiro, tempo_nao_positivo: inteiro, som_sem_evento: inteiros(3),
    referencia_de_imagem: inteiros(3), contagens_imf: inteiros(3), prioridade_incompleta: inteiros(2)
};
const avisosValidos = avisos => objeto(avisos) && Object.entries(avisos).every(([chave, itens]) =>
    chave.length <= LIMITES.letrasDoNome && lista(itens, Object.hasOwn(AVISOS, chave) ? AVISOS[chave] : () => true));

function conferirIndice(m, caminhos) {
    if (!objeto(m) || m.formato !== 'ro-sprites')
        throw new ErroDoPacote('Este ZIP não é um pacote de peças do ro-sprites.');
    if (m.versao !== 1)
        throw new ErroDoPacote(`Este pacote é da versão ${m.versao}, e o painel só conhece a versão 1.`);
    if (m.unidade_ms !== UNIDADE_MS)
        throw new ErroDoPacote('O índice do pacote traz uma unidade de tempo que o painel não conhece.');
    if (!Array.isArray(m.pecas) || !Array.isArray(m.excluidas))
        throw new ErroDoPacote('O índice do pacote está incompleto: falta a lista de peças.');
    if (!m.pecas.length)
        throw new ErroDoPacote('O pacote está vazio: não há nenhuma peça.');
    const vistos = new Set();
    for (const p of m.pecas) {
        if (!objeto(p) || !texto(p.id) || !/^[0-9]+$/.test(p.id))
            throw new ErroDoPacote('O índice do pacote tem uma peça sem ID válido.');
        const recusar = campo => { throw new ErroDoPacote(`Peça ${p.id}: o campo “${campo}” do índice é inválido.`); };
        if (vistos.has(p.id))
            throw new ErroDoPacote(`O índice do pacote repete a peça ${p.id}.`);
        vistos.add(p.id);
        for (const campo of ['tipo', 'nome', 'sexo'])
            if (!texto(p[campo]))
                recusar(campo);
        if (p.nome.length > LIMITES.letrasDoNome)
            recusar('nome');
        if (!lista(p.ocupacoes, texto))
            recusar('ocupacoes');
        if (p.arquivo !== `pecas/${p.id}/peca.json`)
            recusar('arquivo');
        if (!texto(p.sha256) || !/^[0-9a-f]{64}$/.test(p.sha256))
            recusar('sha256');
        if (!avisosValidos(p.avisos))
            recusar('avisos');
        if (!caminhos.has(p.arquivo))
            throw new ErroDoPacote(`Peça ${p.id}: falta o arquivo ${p.arquivo} no pacote.`);
    }
    if (!m.excluidas.every(e => objeto(e) && texto(e.id) && texto(e.motivo)))
        throw new ErroDoPacote('A lista de peças excluídas do índice é inválida.');
}

const clipeValido = c => objeto(c) && [c.x, c.y, c.idx, c.espelho, c.rot, c.tipo].every(inteiro) &&
    Number.isFinite(c.sx) && Number.isFinite(c.sy) &&
    lista(c.rgba, v => inteiro(v) && v >= 0 && v <= 255) && c.rgba.length === 4;
const encaixeValido = e => objeto(e) && [e.x, e.y, e.atributo].every(inteiro);
const movimentoValido = m => objeto(m) && lista(m.clipes, clipeValido) && lista(m.encaixes, encaixeValido);
const acaoValida = a => objeto(a) && (a.tempo === null || Math.abs(a.tempo) <= LIMITES.tempoDaAcao) && lista(a.movimentos, movimentoValido);
const registroImf = r => lista(r, inteiro) && r.length === 3;
const imfValido = i => i === null ||
    (objeto(i) && lista(i.camadas, c => lista(c, a => lista(a, registroImf))));

// Conta antes de olhar item por item, para uma lista enorme ser recusada depressa.
function conferirTamanhos(f) {
    const passar = (valor, teto, oque) => {
        if (valor > teto)
            throw new ErroDoPacote(`a peça tem ${oque} demais para o painel (${valor.toLocaleString('pt-BR')}, e o máximo é ${teto.toLocaleString('pt-BR')})`);
    };
    const tamanho = x => Array.isArray(x) ? x.length : 0;
    passar(tamanho(f.imagens), LIMITES.imagensDaPeca, 'imagens');
    passar(tamanho(f.acoes), LIMITES.acoesDaPeca, 'ações');
    let movimentos = 0, clipes = 0;
    for (const a of Array.isArray(f.acoes) ? f.acoes : []) {
        passar(tamanho(a?.movimentos), LIMITES.movimentosDaAcao, 'movimentos numa ação');
        movimentos += tamanho(a?.movimentos);
        for (const m of Array.isArray(a?.movimentos) ? a.movimentos : []) {
            passar(tamanho(m?.clipes), LIMITES.clipesDoMovimento, 'clipes num movimento');
            passar(tamanho(m?.encaixes), LIMITES.encaixesDoMovimento, 'encaixes num movimento');
            clipes += tamanho(m?.clipes);
        }
    }
    passar(movimentos, LIMITES.movimentosDaPeca, 'movimentos');
    passar(clipes, LIMITES.clipesDaPeca, 'clipes');
    let registros = 0;
    for (const camada of Array.isArray(f.imf?.camadas) ? f.imf.camadas : [])
        for (const acao of Array.isArray(camada) ? camada : [])
            registros += tamanho(acao);
    passar(registros, LIMITES.registrosDoImf, 'prioridades');
    passar((Array.isArray(f.imagens) ? f.imagens : []).reduce((s, i) => s + (i?.largura * i?.altura || 0), 0), LIMITES.pixelsDaPeca, 'pixels');
}

function conferirReferencias(f, avisadas = []) {
    const declaradas = new Set(avisadas.map(String));
    f.acoes.forEach((a, j) => a.movimentos.forEach((m, q) => m.clipes.forEach((c, k) => {
        if (c.idx < 0 || indiceDaImagem(f, c) !== null)
            return;
        // Sem o aviso exato, a referência ruim é incoerência do pacote.
        if (!declaradas.delete([j, q, k].join()))
            throw new ErroDoPacote(`a ação ${j}, movimento ${q}, clipe ${k} aponta para uma imagem que não existe`);
    })));
    const [sobra] = declaradas;
    if (sobra)
        throw new ErroDoPacote(`o aviso de imagem que falta na ação, movimento e clipe ${sobra.replaceAll(',', ', ')} não corresponde à ficha`);
}

function conferirFicha(f, entrada) {
    const recusar = campo => { throw new ErroDoPacote(`o campo “${campo}” da ficha é inválido`); };
    if (!objeto(f))
        throw new ErroDoPacote('a ficha não é um objeto');
    conferirTamanhos(f);
    for (const campo of ['id', 'tipo', 'nome', 'sexo'])
        if (f[campo] !== entrada[campo])
            throw new ErroDoPacote(`o campo “${campo}” da ficha não bate com o índice`);
    if (!lista(f.ocupacoes, texto) || !mesmaLista(f.ocupacoes, entrada.ocupacoes))
        throw new ErroDoPacote('o campo “ocupacoes” da ficha não bate com o índice');
    if (!Array.isArray(f.imagens))
        recusar('imagens');
    if (!inteiro(f.indexadas) || f.indexadas < 0 || f.indexadas > f.imagens.length)
        recusar('indexadas');
    if (!(f.paleta === null && !f.indexadas) && !(texto(f.paleta) && /^[0-9a-f]{2048}$/.test(f.paleta)))
        recusar('paleta');
    f.imagens.forEach((i, k) => {
        if (!objeto(i) || i.arquivo !== `pecas/${f.id}/${k}.png` || !inteiro(i.largura) || !inteiro(i.altura) ||
            i.largura < 1 || i.altura < 1 || i.largura * i.altura > LIMITES.pixelsDaImagem || !texto(i.sha256))
            recusar(`imagens[${k}]`);
    });
    if (!Array.isArray(f.acoes))
        recusar('acoes');
    f.acoes.forEach((a, j) => { if (!acaoValida(a)) recusar(`acoes[${j}]`); });
    if (!imfValido(f.imf))
        recusar('imf');
    conferirReferencias(f, entrada.avisos.referencia_de_imagem);
}

function conferirCores(png, paleta) {
    if (png.plte.length !== 768)
        throw new ErroDoPacote('a paleta do PNG não tem 256 cores');
    for (let i = 0; i < 256; i++)
        for (let c = 0; c < 3; c++)
            if (png.plte[i * 3 + c] !== parseInt(paleta.substr((i * 4 + c) * 2, 2), 16))
                throw new ErroDoPacote(`a cor ${i} da paleta do PNG não bate com a da ficha`);
    if (png.trns[0] !== 0 || png.trns.subarray(1).some(a => a !== 255))
        throw new ErroDoPacote('a transparência do PNG está errada: só a cor 0 deveria ser transparente');
}

// Guarda as últimas leituras, até a quantidade e o peso somado. Uma falha sai da memória para permitir nova tentativa.
function lembrar(limite, abrir, pesar = () => 0) {
    const guardadas = new Map(), pesos = new Map();
    const tirar = id => { guardadas.delete(id); pesos.delete(id); };
    function aparar() {
        let total = [...pesos.values()].reduce((s, p) => s + p, 0);
        for (const id of [...guardadas.keys()].slice(0, -1)) {
            if (guardadas.size <= limite && total <= LIMITES.pixelsGuardados)
                break;
            total -= pesos.get(id) ?? 0;
            tirar(id);
        }
    }
    return id => {
        const promessa = guardadas.get(id) ?? abrir(id);
        guardadas.delete(id);
        guardadas.set(id, promessa);
        promessa.then(valor => {
            if (guardadas.get(id) === promessa) {
                pesos.set(id, pesar(valor));
                aparar();
            }
        }, () => { if (guardadas.get(id) === promessa) tirar(id); });
        aparar();
        return promessa;
    };
}

export async function abrirPacote(arquivo) {
    const zip = await abrirZip(arquivo);
    if (!zip.caminhos.has('manifesto.json'))
        throw new ErroDoPacote('Este ZIP não é um pacote de peças: falta o manifesto.json.');
    const manifesto = json(await zip.ler('manifesto.json', LIMITES.bytesDoManifesto), 'O índice do pacote (manifesto.json)');
    conferirIndice(manifesto, zip.caminhos);
    const entradas = new Map(manifesto.pecas.map(p => [p.id, p]));

    // Todo erro de peça sai com o ID dela, qualquer que seja a camada que o encontrou.
    const comId = abrir => async id => {
        if (!entradas.has(id))
            throw new ErroDoPacote(`Peça ${id}: não existe neste pacote.`);
        try {
            return await abrir(id);
        } catch (erro) {
            if (!(erro instanceof ErroDoPacote) || erro.message.startsWith('Peça '))
                throw erro;
            throw new ErroDoPacote(`Peça ${id}: ${erro.message}.`.replace(/\.\.$/, '.'));
        }
    };

    const ficha = lembrar(PECAS_ABERTAS * 4, comId(async id => {
        const entrada = entradas.get(id);
        const bytes = await zip.ler(entrada.arquivo, LIMITES.bytesDaFicha);
        if (await sha256(bytes) !== entrada.sha256)
            throw new ErroDoPacote('a ficha não bate com o índice (SHA-256 divergente)');
        const f = json(bytes, 'a ficha');
        conferirFicha(f, entrada);
        return f;
    }));

    async function imagem(f, k, bytes) {
        const item = f.imagens[k], indexada = k < f.indexadas;
        try {
            if (await sha256(bytes) !== item.sha256)
                throw new ErroDoPacote('os bytes não batem com a ficha (SHA-256 divergente)');
            const png = await lerPng(bytes, {largura: item.largura, altura: item.altura, indexada});
            if (indexada)
                conferirCores(png, f.paleta);
            return {w: png.w, h: png.h, px: png.px};
        } catch (erro) {
            throw erro instanceof ErroDoPacote ? new ErroDoPacote(`imagem ${k}: ${erro.message}`) : erro;
        }
    }

    // Em lotes, para uma peça grande não ocupar tudo de uma vez. O erro relatado é sempre o da primeira imagem ruim.
    async function imagens(f, indices) {
        const caminhos = indices.map(k => f.imagens[k].arquivo), prontas = [];
        if (caminhos.reduce((s, c) => s + (zip.caminhos.get(c)?.tamanho ?? 0), 0) > LIMITES.bytesDePngDaPeca)
            throw new ErroDoPacote('as imagens da peça ocupam bytes demais para o painel');
        for (let i = 0; i < indices.length; i += IMAGENS_POR_VEZ) {
            const blocos = await zip.lerVarios(caminhos.slice(i, i + IMAGENS_POR_VEZ), LIMITES.bytesDoPng);
            const lote = await Promise.allSettled(blocos.map((bytes, n) => imagem(f, indices[i + n], bytes)));
            const ruim = lote.find(r => r.status === 'rejected');
            if (ruim)
                throw ruim.reason;
            prontas.push(...lote.map(r => r.value));
        }
        return prontas;
    }

    const peca = lembrar(PECAS_ABERTAS, comId(async id => {
        const f = await ficha(id);
        return {...f, imagens: await imagens(f, f.imagens.map((_, k) => k))};
    }), p => p.imagens.reduce((s, i) => s + i.w * i.h, 0));

    // Só as imagens pedidas pelos clipes, nas posições originais. Serve para miniaturas.
    const parcial = (id, indices) => comId(async () => {
        const f = await ficha(id), lidas = await imagens(f, indices);
        const esparsas = Array(f.imagens.length).fill(null);
        indices.forEach((k, n) => { esparsas[k] = lidas[n]; });
        return {...f, imagens: esparsas};
    })(id);

    return {unidadeMs: manifesto.unidade_ms, pecas: manifesto.pecas, excluidas: manifesto.excluidas, entradas, ficha, peca, parcial};
}

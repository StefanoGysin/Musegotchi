// Contrato da coleção de peças do ro-sprites, versão 1. Lê o índice geral e, sob demanda, cada peça,
// e recusa o que não confere, sempre com o ID e o campo. Não sabe montar nem o que cada tipo significa.
import {ErroDoPacote, abrirZip} from './zip.js';
import {lerPng} from './png.js';

export {ErroDoPacote};

const UNIDADE_MS = 25;
const MAX_PIXELS = 16 * 2 ** 20;
const PECAS_ABERTAS = 24;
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
        if (!lista(p.ocupacoes, texto))
            recusar('ocupacoes');
        if (p.arquivo !== `pecas/${p.id}/peca.json`)
            recusar('arquivo');
        if (!texto(p.sha256) || !/^[0-9a-f]{64}$/.test(p.sha256))
            recusar('sha256');
        if (!objeto(p.avisos) || !Object.values(p.avisos).every(Array.isArray))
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
const acaoValida = a => objeto(a) && (a.tempo === null || Number.isFinite(a.tempo)) && lista(a.movimentos, movimentoValido);
const registroImf = r => lista(r, inteiro) && r.length === 3;
const imfValido = i => i === null ||
    (objeto(i) && lista(i.camadas, c => lista(c, a => lista(a, registroImf))));

function conferirFicha(f, entrada) {
    const recusar = campo => { throw new ErroDoPacote(`o campo “${campo}” da ficha é inválido`); };
    if (!objeto(f))
        throw new ErroDoPacote('a ficha não é um objeto');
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
            i.largura < 1 || i.altura < 1 || i.largura * i.altura > MAX_PIXELS || !texto(i.sha256))
            recusar(`imagens[${k}]`);
    });
    if (!Array.isArray(f.acoes))
        recusar('acoes');
    f.acoes.forEach((a, j) => { if (!acaoValida(a)) recusar(`acoes[${j}]`); });
    if (!imfValido(f.imf))
        recusar('imf');
    // O exportador avisa toda referência ruim. Uma que ninguém avisou é incoerência do pacote.
    if (!entrada.avisos.referencia_de_imagem?.length)
        f.acoes.forEach((a, j) => a.movimentos.forEach((m, q) => m.clipes.forEach((c, k) => {
            const limite = c.tipo === 0 ? f.indexadas : c.tipo === 1 ? f.imagens.length - f.indexadas : 0;
            if (c.idx >= limite)
                throw new ErroDoPacote(`a ação ${j}, movimento ${q}, clipe ${k} aponta para uma imagem que não existe`);
        })));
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

// Guarda as últimas leituras. Uma falha sai da memória para permitir nova tentativa.
function lembrar(limite, abrir) {
    const guardadas = new Map();
    return id => {
        const promessa = guardadas.get(id) ?? abrir(id);
        guardadas.delete(id);
        guardadas.set(id, promessa);
        promessa.catch(() => { if (guardadas.get(id) === promessa) guardadas.delete(id); });
        if (guardadas.size > limite)
            guardadas.delete(guardadas.keys().next().value);
        return promessa;
    };
}

export async function abrirPacote(arquivo) {
    const zip = await abrirZip(arquivo);
    if (!zip.caminhos.has('manifesto.json'))
        throw new ErroDoPacote('Este ZIP não é um pacote de peças: falta o manifesto.json.');
    const manifesto = json(await zip.ler('manifesto.json'), 'O índice do pacote (manifesto.json)');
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
        const bytes = await zip.ler(entrada.arquivo);
        if (await sha256(bytes) !== entrada.sha256)
            throw new ErroDoPacote('a ficha não bate com o índice (SHA-256 divergente)');
        const f = json(bytes, 'a ficha');
        conferirFicha(f, entrada);
        return f;
    }));

    async function imagens(f, indices) {
        const blocos = await zip.lerVarios(indices.map(k => f.imagens[k].arquivo));
        return Promise.all(blocos.map(async (bytes, n) => {
            const k = indices[n], item = f.imagens[k], indexada = k < f.indexadas;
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
        }));
    }

    const peca = lembrar(PECAS_ABERTAS, comId(async id => {
        const f = await ficha(id);
        return {...f, imagens: await imagens(f, f.imagens.map((_, k) => k))};
    }));

    // Só as imagens pedidas pelos clipes, nas posições originais. Serve para miniaturas.
    const parcial = (id, indices) => comId(async () => {
        const f = await ficha(id), lidas = await imagens(f, indices);
        const esparsas = Array(f.imagens.length).fill(null);
        indices.forEach((k, n) => { esparsas[k] = lidas[n]; });
        return {...f, imagens: esparsas};
    })(id);

    return {unidadeMs: manifesto.unidade_ms, pecas: manifesto.pecas, excluidas: manifesto.excluidas, entradas, ficha, peca, parcial};
}

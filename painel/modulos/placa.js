// Arquivo de personagem da placa (.mgp): transforma uma montagem em paletas, imagens só com os trechos visíveis,
// receita de cada quadro, gestos e momentos. Só cálculo, sem página, pacote nem o nome de jogo nenhum: quem chama
// diz os gestos e os momentos. O formato está descrito em esp32/components/personagem/README.md.
import {desenhosDe, montar, planejarNoTeto} from './montador.js';
import {compor} from './pixels.js';
import {DESVIO_MAXIMO, MAIOR, MENOR} from './tamanho.js';
import {crc32} from './zip.js';

const ASSINATURA = 'MGPC', VERSAO = 1;
// O começo do arquivo, que a placa confere antes de aceitar o resto.
export const CABECALHO = 256;
const BYTES_DO_NOME = 47, BYTES_DO_GESTO = 15, CORES_DA_PALETA = 256;
// Até este lado, a contagem de trechos de uma linha cabe num byte. É mais que o dobro do que a tela mostra em 2x.
const LADO_DA_IMAGEM = 510;
const NENHUM = 0xFFFF, DO_GESTO = 0xFF;
const MODOS = ['repetir', 'umaVez', 'ultimo'];
export const TAMANHO_PADRAO = 20, DESCANSO_PADRAO = 15;
// A posição de cada momento na tabela do arquivo. Um novo entra no fim.
const MOMENTOS = ['parado', 'descanso', 'ouvindo', 'pensando', 'respondendo', 'erro', 'desligando', 'toque', 'toqueDuplo'];
// As tabelas do corpo, na ordem do arquivo, com o tamanho de cada linha. Depois delas vêm os pixels.
const TABELAS = {paletas: 8, cores: 4, imagens: 16, quadros: 12, partes: 8, gestos: 28, momentos: 4};
const utf8 = new TextEncoder();

export class ErroDeArquivo extends Error {}

export const BLOCO_DA_GUARDA = 64 * 1024;

// ---- imagens e paletas

const vermelho = c => c >> 11 & 31, verde = c => c >> 5 & 63, azul = c => c & 31, alfa = c => c >>> 16;

// Cada pixel vira RGB565 com o alfa em cima. Zero é transparente.
function empacotar({w, h, px}) {
    const cores = new Uint32Array(w * h);
    for (let i = 0; i < cores.length; i++) {
        const k = i * 4;
        if (px[k + 3])
            cores[i] = (px[k] >> 3) << 11 | (px[k + 1] >> 2) << 5 | px[k + 2] >> 3 | px[k + 3] << 16;
    }
    return {w, h, cores};
}

const distancia = (a, b) => (vermelho(a) - vermelho(b)) ** 2 * 4 + (verde(a) - verde(b)) ** 2 + (azul(a) - azul(b)) ** 2 * 4 +
    ((alfa(a) - alfa(b)) / 4) ** 2;

// Só imagem de cor direta passa de 256 cores. Ficam as mais usadas, e cada uma das outras vira a mais parecida.
function reduzir(im) {
    const usos = new Map();
    for (const c of im.cores)
        if (c)
            usos.set(c, (usos.get(c) ?? 0) + 1);
    if (usos.size <= CORES_DA_PALETA)
        return false;
    const ordem = [...usos].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([c]) => c), ficam = ordem.slice(0, CORES_DA_PALETA);
    const troca = new Map(ordem.map((c, i) => [c, i < CORES_DA_PALETA ? c : ficam.reduce((m, f) => distancia(c, f) < distancia(c, m) ? f : m)]));
    im.cores = im.cores.map(c => c && troca.get(c));
    return true;
}

const ladoDireito = (im, i) => i - i % im.w + im.w - 1 - i % im.w;

// Imagens iguais entram uma vez só, inclusive quando uma é o espelho da outra.
function criarAcervo() {
    const imagens = [], paletas = [], parecidas = new Map(), reduzidas = new Set();

    function resumo(im, espelho) {
        let c = im.w * 65599 + im.h;
        for (let i = 0; i < im.cores.length; i++)
            c = Math.imul(c ^ im.cores[espelho ? ladoDireito(im, i) : i], 0x01000193) >>> 0;
        return c;
    }
    const iguais = (a, b, espelho) => a.w === b.w && a.h === b.h && a.cores.every((c, i) => c === b.cores[espelho ? ladoDireito(b, i) : i]);

    // Uma paleta por peça. Quando as cores dela não cabem mais numa, a peça abre outra.
    function paletaPara(peca, im) {
        const cores = [...new Set(im.cores)].filter(Boolean);
        let n = paletas.findIndex(p => p.peca === peca && cores.filter(c => !p.indice.has(c)).length + p.indice.size <= CORES_DA_PALETA);
        if (n < 0)
            n = paletas.push({peca, indice: new Map()}) - 1;
        for (const c of cores)
            if (!paletas[n].indice.has(c))
                paletas[n].indice.set(c, paletas[n].indice.size);
        return n;
    }

    // Devolve {imagem, espelho}, com o número da imagem no arquivo.
    function guardar(peca, desenho) {
        const im = empacotar(desenho);
        if (reduzir(im))
            reduzidas.add(peca.id);
        for (const espelho of [false, true]) {
            const imagem = (parecidas.get(resumo(im, espelho)) ?? []).find(n => iguais(imagens[n], im, espelho));
            if (imagem !== undefined)
                return {imagem, espelho};
        }
        const chave = resumo(im, false), imagem = imagens.push(im) - 1;
        im.paleta = paletaPara(peca, im);
        parecidas.set(chave, [...parecidas.get(chave) ?? [], imagem]);
        return {imagem, espelho: false};
    }
    return {imagens, paletas, reduzidas, guardar};
}

// Por linha: quantos trechos e, em cada um, quantos pixels pular, quantos vêm e os índices deles na paleta.
function emTrechos({w, h, cores}, indice) {
    const saida = [];
    for (let y = 0; y < h; y++) {
        const onde = saida.push(0) - 1;
        const trecho = (pula, de, n) => { saida.push(pula, n); for (let i = 0; i < n; i++) saida.push(indice.get(cores[de + i])); saida[onde]++; };
        let feito = 0;
        for (let x = 0; x < w;) {
            if (!cores[y * w + x]) {
                x++;
                continue;
            }
            let fim = x;
            while (fim < w && cores[y * w + fim] && fim - x < 255)
                fim++;
            for (; x - feito > 255; feito += 255)
                trecho(255, 0, 0);
            trecho(x - feito, y * w + x, fim - x);
            x = feito = fim;
        }
    }
    return Uint8Array.from(saida);
}

// ---- a montagem

// Corta sem partir uma letra ao meio.
function textoCurto(texto, bytes) {
    let curto = '';
    for (const letra of texto) {
        if (utf8.encode(curto + letra).length > bytes)
            break;
        curto += letra;
    }
    return curto;
}

// Os outros modos são do relógio. olhar e pose repetem: o que muda é quantos quadros entram no ciclo. posar acaba.
const modoNoArquivo = modo => MODOS.includes(modo) ? modo : modo === 'posar' ? 'umaVez' : 'repetir';

// As sequências do arquivo: cada gesto no modo dele e, quando um momento pede outro modo, mais uma nesse modo. A que
// repete precisa fechar o ciclo do corpo e dos chapéus, e a que toca uma vez, não: uma não serve no lugar da outra.
function sequencias(gestos, momentos) {
    const todas = [...gestos];
    for (const {gesto, direcao = 0, modo} of Object.values(momentos)) {
        const g = modo && gestos.find(o => o.nome === gesto && o.direcao === direcao);
        if (g && !todas.some(o => o.nome === gesto && o.direcao === direcao && o.modo === modo))
            todas.push({...g, modo});
    }
    return todas;
}

// Alguns chapéus escondem um pedaço jogando-o para longe do corpo. Ele não pode puxar o centro nem esticar a caixa. No
// guarda-roupa de 28/12/2026, o que faz parte da figura fica a até 70 pixels do corpo, e o que está solto, a mais de 98.
const LONGE_DO_CORPO = 80;

const caixaDe = desenhos => desenhos.reduce(([a, b, c, d], {imagem: {w, h}, x, y}) => [Math.min(a, x), Math.min(b, y), Math.max(c, x + w), Math.max(d, y + h)],
    [Infinity, Infinity, -Infinity, -Infinity]);

// Separa o que está junto do corpo, quadro a quadro. No quadro em que o corpo some, vale o lugar dele no anterior.
function criarFiltroDeSoltos({base, cabeca}) {
    let corpo = null;
    return desenhos => {
        const doCorpo = desenhos.filter(({peca}) => peca === base || peca === cabeca);
        corpo = doCorpo.length ? caixaDe(doCorpo) : corpo;
        return corpo ? desenhos.filter(({imagem: {w, h}, x, y}) =>
            Math.max(corpo[0] - x - w, x - corpo[2], corpo[1] - y - h, y - corpo[3]) <= LONGE_DO_CORPO) : desenhos;
    };
}

// Os gestos que cabem no arquivo, com os desenhos de cada quadro, os que ficaram de fora e a caixa do personagem. Em cada
// quadro, juntos são os desenhos sem os pedaços soltos, e a caixa contém todos os juntos.
function desenharGestos({personagem, unidadeMs, gestos, momentos}) {
    const prontos = [], faltas = [], juntar = criarFiltroDeSoltos(personagem);
    let caixa = caixaDe([]);
    for (const g of sequencias(gestos, momentos)) {
        try {
            const quadros = planejarNoTeto(personagem, g.acao, g.modo, unidadeMs).map(({ms, movimento, partes}) => ({ms, movimento, desenhos: desenhosDe(partes)}))
                .map(q => ({...q, juntos: juntar(q.desenhos)}));
            const desenhos = quadros.flatMap(q => q.desenhos), grande = desenhos.find(({imagem}) => Math.max(imagem.w, imagem.h) > LADO_DA_IMAGEM);
            if (grande)
                throw new ErroDeArquivo(`A peça ${grande.peca.id} tem uma imagem maior que ${LADO_DA_IMAGEM} pixels de lado.`);
            if (!desenhos.length)
                throw new ErroDeArquivo('Nenhum quadro tem imagem.');
            const [a, b, c, d] = caixaDe(quadros.flatMap(q => q.juntos));
            caixa = [Math.min(caixa[0], a), Math.min(caixa[1], b), Math.max(caixa[2], c), Math.max(caixa[3], d)];
            prontos.push({...g, quadros});
        } catch (erro) {
            faltas.push({gesto: g.nome, direcao: g.direcao, motivo: erro.message});
        }
    }
    return {prontos, faltas, caixa};
}

// Quais quadros um gesto mostra na placa. Os outros movimentos do olhar vão no arquivo, mas não entram no ciclo.
const aMostra = ({modo, quadros}) => modo === 'olhar' ? quadros.filter(q => q.movimento === 0) : quadros;

const achar = (prontos, m) => m ? prontos.findIndex(g => g.nome === m.gesto && g.direcao === (m.direcao ?? 0) && (!m.modo || g.modo === m.modo)) : -1;

// O que a prévia precisa saber, com os mesmos dados de gerarArquivo: a caixa do arquivo e os quadros que cada momento mostra,
// sem os pedaços soltos, como {caixa, momentos: {parado: [[{imagem, x, y}]]}}. O momento sem gesto fica de fora: nele a placa usa o de parado.
export function medirPersonagem({personagem, unidadeMs, gestos, momentos}) {
    const {prontos, caixa} = desenharGestos({personagem, unidadeMs, gestos, momentos});
    return {caixa, momentos: Object.fromEntries(MOMENTOS.map(m => [m, prontos[achar(prontos, momentos[m])]]).filter(([, g]) => g)
        .map(([m, g]) => [m, aMostra(g).map(q => q.juntos)]))};
}

// gestos é uma lista {nome, direcao, acao, modo}: acao é o número da ação nas peças, direcao vai de 0 (de frente) a 7,
// no sentido horário, e modo é um de relogio.js. momentos liga cada nome de MOMENTOS a {gesto, direcao, modo}, e sem modo
// vale o do gesto. decimos é o tamanho na tela vezes dez, x e y, quanto ele sai do centro dela, em pixels, e descansoS, os
// segundos até o descanso, ou 0 para nunca.
// Devolve {bytes, faltas, reduzidas}: os gestos que ficaram de fora, com o motivo, e as peças que perderam cores para
// caber na paleta.
export function gerarArquivo({nome, personagem, unidadeMs, gestos, momentos, decimos = TAMANHO_PADRAO, x = 0, y = 0, descansoS = DESCANSO_PADRAO}) {
    if (!Number.isInteger(decimos) || decimos < MENOR || decimos > MAIOR)
        throw new ErroDeArquivo(`O tamanho vai de ${MENOR / 10} a ${MAIOR / 10}.`);
    if (![x, y].every(v => Number.isInteger(v) && Math.abs(v) <= DESVIO_MAXIMO))
        throw new ErroDeArquivo(`O personagem sai no máximo ${DESVIO_MAXIMO} pixels do centro.`);
    const {prontos, faltas, caixa} = desenharGestos({personagem, unidadeMs, gestos, momentos});
    if (achar(prontos, momentos.parado) < 0)
        throw new ErroDeArquivo('Falta o gesto do momento parado, e a placa precisa dele.');
    const acervo = criarAcervo(), guardados = new Map(), quadros = [], partes = [], linhas = [];
    for (const g of prontos) {
        const quadro = quadros.length;
        for (const {ms, desenhos} of g.quadros) {
            const parte = partes.length;
            for (const {peca, clipe, imagem, x, y} of desenhos) {
                if (!guardados.has(clipe))
                    guardados.set(clipe, acervo.guardar(peca, imagem));
                partes.push({...guardados.get(clipe), x, y});
            }
            quadros.push({us: Math.max(1000, Math.round(ms * 1000)), parte, n: partes.length - parte});
        }
        linhas.push({nome: g.nome, direcao: g.direcao, modo: modoNoArquivo(g.modo), quadro, n: g.quadros.length, ciclo: aMostra(g).length});
    }
    return {bytes: escrever({nome, decimos, x, y, descansoS, caixa, ...acervo, quadros, partes, gestos: linhas, momentos: MOMENTOS.map(m => ({gesto: achar(prontos, momentos[m])}))}),
        faltas, reduzidas: [...acervo.reduzidas]};
}

// ---- o arquivo

function escrever({nome, decimos, x, y, descansoS, caixa, imagens, paletas, quadros, partes, gestos, momentos}) {
    const trechos = imagens.map(im => emTrechos(im, paletas[im.paleta].indice)), cores = paletas.flatMap(p => [...p.indice.keys()]);
    const quantos = {paletas: paletas.length, cores: cores.length, imagens: imagens.length, quadros: quadros.length, partes: partes.length,
        gestos: gestos.length, momentos: momentos.length};
    const onde = {};
    let fim = CABECALHO;
    for (const [tabela, linha] of Object.entries(TABELAS)) {
        onde[tabela] = fim;
        fim += quantos[tabela] * linha;
    }
    const pixels = trechos.reduce((s, t) => s + t.length, 0), bytes = new Uint8Array(fim + pixels), v = new DataView(bytes.buffer);
    const texto = (p, t, limite) => bytes.set(utf8.encode(textoCurto(t, limite)), p);

    texto(0, ASSINATURA, 4);
    v.setUint16(4, VERSAO, true);
    v.setUint16(6, CABECALHO, true);
    v.setUint32(8, bytes.length, true);
    texto(16, nome, BYTES_DO_NOME);
    caixa.forEach((c, i) => v.setInt16(64 + 2 * i, c, true));
    v.setUint8(72, Math.floor(decimos / 10));
    v.setUint8(73, decimos % 10);
    v.setUint16(74, descansoS, true);
    v.setInt16(100, x, true);
    v.setInt16(102, y, true);
    [quantos.paletas, quantos.imagens, quantos.gestos, quantos.momentos].forEach((n, i) => v.setUint16(76 + 2 * i, n, true));
    [quantos.cores, quantos.quadros, quantos.partes, pixels].forEach((n, i) => v.setUint32(84 + 4 * i, n, true));

    let cor = 0;
    paletas.forEach(({indice}, i) => {
        const p = onde.paletas + i * TABELAS.paletas;
        v.setUint32(p, cor, true);
        v.setUint16(p + 4, indice.size, true);
        v.setUint16(p + 6, Number([...indice.keys()].some(c => alfa(c) < 255)), true);
        cor += indice.size;
    });
    cores.forEach((c, i) => v.setUint32(onde.cores + i * TABELAS.cores, c, true));
    let pixel = 0;
    imagens.forEach(({w, h, paleta}, i) => {
        const p = onde.imagens + i * TABELAS.imagens;
        v.setUint32(p, pixel, true);
        v.setUint32(p + 4, trechos[i].length, true);
        [w, h, paleta].forEach((n, k) => v.setUint16(p + 8 + 2 * k, n, true));
        bytes.set(trechos[i], fim + pixel);
        pixel += trechos[i].length;
    });
    quadros.forEach(({us, parte, n}, i) => {
        const p = onde.quadros + i * TABELAS.quadros;
        v.setUint32(p, us, true);
        v.setUint32(p + 4, parte, true);
        v.setUint16(p + 8, n, true);
    });
    partes.forEach(({imagem, espelho, x, y}, i) => {
        const p = onde.partes + i * TABELAS.partes;
        v.setUint16(p, imagem, true);
        v.setUint16(p + 2, Number(espelho), true);
        v.setInt16(p + 4, x, true);
        v.setInt16(p + 6, y, true);
    });
    gestos.forEach(({nome: gesto, direcao, modo, quadro, n, ciclo}, i) => {
        const p = onde.gestos + i * TABELAS.gestos;
        texto(p, gesto, BYTES_DO_GESTO);
        v.setUint8(p + 16, direcao);
        v.setUint8(p + 17, MODOS.indexOf(modo));
        v.setUint16(p + 18, n, true);
        v.setUint32(p + 20, quadro, true);
        v.setUint16(p + 24, ciclo, true);
    });
    momentos.forEach(({gesto}, i) => {
        const p = onde.momentos + i * TABELAS.momentos;
        v.setUint16(p, gesto < 0 ? NENHUM : gesto, true);
        v.setUint8(p + 2, DO_GESTO);
    });
    v.setUint32(12, crc32(bytes.subarray(CABECALHO)), true);
    v.setUint32(CABECALHO - 4, crc32(bytes.subarray(0, CABECALHO - 4)), true);
    return bytes;
}

// O nome que a placa vai mostrar, cortado para caber.
export const nomeNaPlaca = nome => textoCurto(nome, BYTES_DO_NOME);

// O nome como ficou no arquivo, que pode ter sido cortado para caber.
export const nomeNoArquivo = bytes => new TextDecoder().decode(bytes.subarray(16, 16 + BYTES_DO_NOME + 1)).replace(/\0.*$/s, '');

// Abre um arquivo pronto. Serve para conferir o que foi gerado: a leitura que protege a placa é a dela.
export function lerArquivo(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), u16 = p => v.getUint16(p, true), u32 = p => v.getUint32(p, true);
    const texto = (p, n) => new TextDecoder().decode(bytes.subarray(p, p + n)).replace(/\0.*$/s, '');
    if (bytes.length < CABECALHO || texto(0, 4) !== ASSINATURA || u16(4) !== VERSAO || u32(8) !== bytes.length)
        throw new ErroDeArquivo('Isto não é um arquivo de personagem da placa.');
    if (u32(CABECALHO - 4) !== crc32(bytes.subarray(0, CABECALHO - 4)) || u32(12) !== crc32(bytes.subarray(CABECALHO)))
        throw new ErroDeArquivo('O arquivo de personagem está danificado: o CRC não confere.');
    const quantos = {paletas: u16(76), cores: u32(84), imagens: u16(78), quadros: u32(88), partes: u32(92), gestos: u16(80), momentos: u16(82)};
    let fim = CABECALHO;
    const tabela = {};
    for (const [nome, linha] of Object.entries(TABELAS)) {
        const inicio = fim;
        tabela[nome] = ler => Array.from({length: quantos[nome]}, (_, i) => ler(inicio + i * linha));
        fim += quantos[nome] * linha;
    }
    const cores = tabela.cores(u32), paletas = tabela.paletas(p => cores.slice(u32(p), u32(p) + u16(p + 4)));
    const imagens = tabela.imagens(p => {
        const w = u16(p + 8), h = u16(p + 10), paleta = paletas[u16(p + 12)], px = new Uint8Array(w * h * 4);
        let q = fim + u32(p);
        for (let y = 0; y < h; y++)
            for (let trechos = bytes[q++], x = 0; trechos; trechos--) {
                x += bytes[q++];
                for (let n = bytes[q++]; n; n--, x++) {
                    const c = paleta[bytes[q++]], k = (y * w + x) * 4;
                    px.set([vermelho(c) << 3 | vermelho(c) >> 2, verde(c) << 2 | verde(c) >> 4, azul(c) << 3 | azul(c) >> 2, alfa(c)], k);
                }
            }
        return {w, h, px};
    });
    const partes = tabela.partes(p => ({imagem: u16(p), espelho: u16(p + 2) === 1, x: v.getInt16(p + 4, true), y: v.getInt16(p + 6, true)}));
    return {
        nome: texto(16, 48), caixa: [0, 1, 2, 3].map(i => v.getInt16(64 + 2 * i, true)), decimos: bytes[72] * 10 + bytes[73], x: v.getInt16(100, true), y: v.getInt16(102, true), descansoS: u16(74),
        paletas, imagens, quadros: tabela.quadros(p => ({us: u32(p), partes: partes.slice(u32(p + 4), u32(p + 4) + u16(p + 8))})),
        gestos: tabela.gestos(p => ({nome: texto(p, 16), direcao: bytes[p + 16], modo: MODOS[bytes[p + 17]], n: u16(p + 18), quadro: u32(p + 20), ciclo: u16(p + 24)})),
        momentos: Object.fromEntries(tabela.momentos(p => [u16(p), bytes[p + 2]]).map(([g, m], i) =>
            [MOMENTOS[i], g === NENHUM ? null : {gesto: g, modo: m === DO_GESTO ? null : MODOS[m]}]))
    };
}

function espelhar({w, h, px}) {
    const virada = new Uint8Array(px.length), de = new Uint32Array(px.buffer), para = new Uint32Array(virada.buffer);
    for (let i = 0; i < de.length; i++)
        para[i] = de[i - i % w + w - 1 - i % w];
    return {w, h, px: virada};
}

// Remonta um quadro só com o que está no arquivo. Devolve {imagem, origem}, como o montador.
export const remontar = ({imagens}, {partes}) =>
    compor(partes.map(({imagem, espelho, x, y}) => ({imagem: espelho ? espelhar(imagens[imagem]) : imagens[imagem], x, y})));

// Compara cada quadro do arquivo com o do montador. forma conta os quadros que diferem no tempo, no lugar ou no
// contorno. perto conta os pixels a um passo do RGB565 de distância, que só uma mistura de alfa pode dar, e longe, os demais.
export function conferirArquivo(bytes, personagem, gestos, momentos, unidadeMs) {
    const arquivo = lerArquivo(bytes), conta = {quadros: 0, forma: 0, perto: 0, longe: 0}, pedidas = sequencias(gestos, momentos);
    for (const g of arquivo.gestos) {
        const {acao, modo} = pedidas.find(o => o.nome === g.nome && o.direcao === g.direcao && modoNoArquivo(o.modo) === g.modo);
        const esperados = [...montar(personagem, acao, modo, unidadeMs)];
        if (esperados.length !== g.n)
            conta.forma++;
        esperados.slice(0, g.n).forEach(({imagem: a, origem, duracao}, k) => {
            const quadro = arquivo.quadros[g.quadro + k], {imagem: b, origem: outra} = remontar(arquivo, quadro);
            conta.quadros++;
            if (quadro.us !== Math.max(1000, Math.round(duracao * 1000)) || a?.w !== b?.w || a?.h !== b?.h || origem?.join() !== outra?.join() ||
                a?.px.some((c, i) => i % 4 === 3 && c !== b.px[i])) {
                conta.forma++;
                return;
            }
            for (let i = 0; a && i < a.px.length; i += 4) {
                const passos = [3, 2, 3].map((bits, c) => Math.abs((a.px[i + c] >> bits) - (b.px[i + c] >> bits)));
                const maior = a.px[i + 3] ? Math.max(...passos) : 0;
                conta.perto += maior === 1;
                conta.longe += maior > 1;
            }
        });
    }
    return conta;
}

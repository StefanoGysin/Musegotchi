// Leitor de ZIP que pede só os trechos necessários do arquivo. Conhece o contêiner e o CRC,
// nada do conteúdo. Não abre ZIP64, criptografia nem compressão além de Deflate.
import {LIMITES} from './limites.js';

const CAUDA = 65557; // fim do diretório (22 bytes) mais o maior comentário possível
const FOLGA = 1024;
const utf8 = new TextDecoder('utf-8', {fatal: true});

export class ErroDoPacote extends Error {}

const TABELA_CRC = Uint32Array.from({length: 256}, (_, n) => {
    for (let k = 0; k < 8; k++)
        n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
});

export function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++)
        c = TABELA_CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}

// Descomprime e para assim que a saída passa do tamanho declarado, sem confiar no arquivo.
export async function inflar(bytes, formato, tamanho) {
    const saida = new Uint8Array(tamanho);
    const leitor = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(formato)).getReader();
    let total = 0;
    try {
        for (;;) {
            const {done, value} = await leitor.read();
            if (done)
                break;
            if (total + value.length > tamanho)
                throw new ErroDoPacote('os dados descomprimidos passam do tamanho declarado');
            saida.set(value, total);
            total += value.length;
        }
    } catch (erro) {
        leitor.cancel().catch(() => {});
        throw erro instanceof ErroDoPacote ? erro : new ErroDoPacote('os dados comprimidos estão danificados');
    }
    if (total !== tamanho)
        throw new ErroDoPacote('os dados descomprimidos não chegam ao tamanho declarado');
    return saida;
}

const vista = b => new DataView(b.buffer, b.byteOffset, b.length);

function acharFim(cauda) {
    const v = vista(cauda);
    for (let k = cauda.length - 22; k >= 0; k--)
        if (v.getUint32(k, true) === 0x06054b50 && k + 22 + v.getUint16(k + 20, true) === cauda.length)
            return k;
    throw new ErroDoPacote('O arquivo está cortado ou não é um ZIP: o final dele não foi encontrado.');
}

// arquivo é um File ou Blob. Só size e slice são usados.
export async function abrirZip(arquivo) {
    async function trecho(inicio, fim) {
        try {
            return new Uint8Array(await arquivo.slice(inicio, fim).arrayBuffer());
        } catch {
            throw new ErroDoPacote('Não consegui ler o arquivo. Ele pode ter mudado, saído do lugar ou estar em uso. Abra o pacote de novo.');
        }
    }

    const inicioCauda = Math.max(0, arquivo.size - CAUDA);
    const cauda = await trecho(inicioCauda, arquivo.size);
    const fim = acharFim(cauda);
    const vf = vista(cauda);
    const disco = vf.getUint32(fim + 4, true);
    const total = vf.getUint16(fim + 10, true);
    const bytes = vf.getUint32(fim + 12, true), posicao = vf.getUint32(fim + 16, true);
    if (total === 0xFFFF || bytes === 0xFFFFFFFF || posicao === 0xFFFFFFFF ||
        (fim >= 20 && vf.getUint32(fim - 20, true) === 0x07064b50))
        throw new ErroDoPacote('Este pacote usa ZIP64, que o painel ainda não abre. Exporte uma coleção com menos peças.');
    if (disco || posicao + bytes !== inicioCauda + fim)
        throw new ErroDoPacote('O arquivo está cortado ou incompleto: o índice do ZIP não está onde deveria.');

    if (bytes > LIMITES.bytesDoDiretorio)
        throw new ErroDoPacote('O índice deste ZIP é grande demais para o painel.');
    const diretorio = await trecho(posicao, posicao + bytes);
    const v = vista(diretorio);
    const entradas = new Map();
    try {
        let p = 0;
        for (let i = 0; i < total; i++) {
            if (v.getUint32(p, true) !== 0x02014b50)
                throw RangeError();
            const nome = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), nota = v.getUint16(p + 32, true);
            if (p + 46 + nome > bytes)
                throw RangeError();
            const caminho = utf8.decode(diretorio.subarray(p + 46, p + 46 + nome));
            if (entradas.has(caminho))
                throw new ErroDoPacote(`O pacote repete o arquivo ${caminho}.`);
            entradas.set(caminho, {
                caminho, nome, cifrado: v.getUint16(p + 8, true) & 1, metodo: v.getUint16(p + 10, true),
                crc: v.getUint32(p + 16, true), comprimido: v.getUint32(p + 20, true),
                tamanho: v.getUint32(p + 24, true), posicao: v.getUint32(p + 42, true)
            });
            p += 46 + nome + extra + nota;
        }
        if (p !== bytes)
            throw RangeError();
    } catch (erro) {
        throw erro instanceof ErroDoPacote ? erro : new ErroDoPacote('O índice do ZIP está danificado.');
    }

    // maximo é o teto em bytes, já descomprimido, que quem pede aceita para este arquivo.
    function entrada(caminho, maximo) {
        const e = entradas.get(caminho);
        if (!e)
            throw new ErroDoPacote(`falta o arquivo ${caminho}`);
        if (e.cifrado || (e.metodo !== 0 && e.metodo !== 8))
            throw new ErroDoPacote(`${caminho} usa uma compressão que o painel não abre`);
        if (e.tamanho > maximo || e.comprimido > LIMITES.bytesNoZip)
            throw new ErroDoPacote(`${caminho} é grande demais para o painel`);
        if ((e.metodo === 0 && e.comprimido !== e.tamanho) ||
            e.posicao + 30 + e.nome + e.comprimido > posicao)
            throw new ErroDoPacote(`${caminho} tem tamanho ou posição impossível`);
        return e;
    }

    // Devolve os bytes crus da entrada, ou null quando o trecho lido não a contém inteira.
    function recortar(e, bloco, base) {
        const p = e.posicao - base;
        const v = vista(bloco);
        if (p + 30 > bloco.length || v.getUint32(p, true) !== 0x04034b50)
            throw new ErroDoPacote(`${e.caminho} não está onde o índice do ZIP diz`);
        const inicio = p + 30 + v.getUint16(p + 26, true) + v.getUint16(p + 28, true);
        return inicio + e.comprimido <= bloco.length ? bloco.subarray(inicio, inicio + e.comprimido) : null;
    }

    async function extrair(e, bloco, base) {
        const cru = recortar(e, bloco, base) ??
            recortar(e, await trecho(e.posicao, e.posicao + 30 + 2 * 65535 + e.comprimido), e.posicao);
        if (!cru)
            throw new ErroDoPacote(`${e.caminho} está cortado`);
        let dados = cru;
        if (e.metodo === 8) {
            try {
                dados = await inflar(cru, 'deflate-raw', e.tamanho);
            } catch (erro) {
                throw new ErroDoPacote(`${e.caminho}: ${erro.message}`);
            }
        }
        if (crc32(dados) !== e.crc)
            throw new ErroDoPacote(`${e.caminho} está danificado (CRC divergente)`);
        return dados;
    }

    // Arquivos vizinhos vêm numa leitura só. Espalhados, cada um tem a sua. A soma dos bytes tem teto nos dois casos.
    async function lerVarios(caminhos, maximo) {
        const es = caminhos.map(c => entrada(c, maximo));
        if (!es.length)
            return [];
        const inicio = Math.min(...es.map(e => e.posicao));
        const final = Math.max(...es.map(e => e.posicao + 30 + e.nome + e.comprimido)) + FOLGA;
        const uteis = es.reduce((s, e) => s + e.comprimido + e.nome + 30, 0);
        if (uteis > LIMITES.bytesNoZipDoLote)
            throw new ErroDoPacote('as imagens ocupam bytes demais no pacote para o painel');
        if (final - inicio > Math.min(2 * uteis + 2 ** 20, LIMITES.bytesNoZipDoLote))
            return Promise.all(caminhos.map(c => ler(c, maximo)));
        const bloco = await trecho(inicio, Math.min(final, arquivo.size));
        return Promise.all(es.map(e => extrair(e, bloco, inicio)));
    }

    async function ler(caminho, maximo) {
        const e = entrada(caminho, maximo);
        const final = e.posicao + 30 + e.nome + e.comprimido + FOLGA;
        return extrair(e, await trecho(e.posicao, Math.min(final, arquivo.size)), e.posicao);
    }

    return {caminhos: entradas, ler, lerVarios};
}

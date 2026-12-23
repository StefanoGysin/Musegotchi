// Escreve os PNGs e ZIPs dos pacotes de teste, na memória. Aceita defeitos de propósito.
import {createHash} from 'node:crypto';
import {crc32, deflateRawSync, deflateSync} from 'node:zlib';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function bloco(tipo, dados) {
    const b = Buffer.alloc(12 + dados.length);
    b.writeUInt32BE(dados.length, 0);
    b.write(tipo, 4, 'latin1');
    Buffer.from(dados).copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + dados.length)), 8 + dados.length);
    return b;
}

// Usa os cinco filtros do PNG em rodízio, para o decodificador passar por todos.
function filtrar(px, linha, altura, bpp) {
    const saida = Buffer.alloc((linha + 1) * altura);
    for (let y = 0; y < altura; y++) {
        const filtro = y % 5;
        saida[y * (linha + 1)] = filtro;
        for (let x = 0; x < linha; x++) {
            const em = (dx, dy) => x - dx < 0 || y - dy < 0 ? 0 : px[(y - dy) * linha + x - dx];
            const a = em(bpp, 0), b = em(0, 1), c = em(bpp, 1), p = a + b - c;
            const paeth = [a, b, c].reduce((m, v) => Math.abs(p - v) < Math.abs(p - m) ? v : m);
            saida[y * (linha + 1) + 1 + x] = px[y * linha + x] - [0, a, b, (a + b) >> 1, paeth][filtro];
        }
    }
    return saida;
}

// paleta em RGB (768 bytes) para imagem indexada, ou null para RGBA. trns null omite a transparência.
export function png({w, h, px}, paleta, trns = [0]) {
    const cabecalho = Buffer.alloc(13);
    cabecalho.writeUInt32BE(w, 0);
    cabecalho.writeUInt32BE(h, 4);
    cabecalho.set([8, paleta ? 3 : 6], 8);
    const bpp = paleta ? 1 : 4;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', cabecalho),
        ...paleta ? [bloco('PLTE', paleta)] : [], ...paleta && trns ? [bloco('tRNS', trns)] : [],
        bloco('IDAT', deflateSync(filtrar(px, w * bpp, h, bpp))), bloco('IEND', [])]);
}

// Separa um PNG pronto em blocos {tipo, dados}, para os testes estragarem um deles e juntarem de novo.
export function blocosDoPng(bytes) {
    const blocos = [];
    for (let p = 8; p < bytes.length; p += 12 + bytes.readUInt32BE(p))
        blocos.push({tipo: bytes.toString('latin1', p + 4, p + 8), dados: bytes.subarray(p + 8, p + 8 + bytes.readUInt32BE(p))});
    return blocos;
}
export const juntarBlocos = blocos => Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...blocos.map(b => bloco(b.tipo, b.dados))]);

// arquivos é uma lista de [caminho, bytes]. JSON vai em Deflate e o resto sem compressão, como no ro-sprites.
// Um terceiro item traz os bytes Deflate já prontos.
export function zip(arquivos) {
    const corpo = [], diretorio = [];
    let posicao = 0;
    for (const [caminho, dados, pronto] of arquivos) {
        const nome = Buffer.from(caminho), deflate = Boolean(pronto) || caminho.endsWith('.json');
        const cru = pronto ?? (deflate ? deflateRawSync(dados) : dados);
        const comum = Buffer.alloc(26);
        comum.writeUInt16LE(20, 0);
        comum.writeUInt16LE(deflate ? 8 : 0, 4);
        comum.writeUInt32LE(crc32(dados), 10);
        comum.writeUInt32LE(cru.length, 14);
        comum.writeUInt32LE(dados.length, 18);
        comum.writeUInt16LE(nome.length, 22);
        const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), comum, nome, cru]);
        const resto = Buffer.alloc(14);
        resto.writeUInt32LE(posicao, 10);
        diretorio.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), comum, resto, nome]));
        corpo.push(local);
        posicao += local.length;
    }
    const indice = Buffer.concat(diretorio), fim = Buffer.alloc(22);
    fim.write('PK\x05\x06', 0, 'latin1');
    fim.writeUInt16LE(arquivos.length, 8);
    fim.writeUInt16LE(arquivos.length, 10);
    fim.writeUInt32LE(indice.length, 12);
    fim.writeUInt32LE(posicao, 16);
    return Buffer.concat([...corpo, indice, fim]);
}

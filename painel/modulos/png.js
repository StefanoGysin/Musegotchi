// Decodificador dos dois tipos de PNG do pacote: 8 bits por índice e RGBA de 8 bits por canal.
// Lê direto dos bytes porque o canvas perde os índices e a cor dos pixels transparentes.
import {ErroDoPacote, inflar} from './zip.js';

const ASSINATURA = [137, 80, 78, 71, 13, 10, 26, 10];

function partes(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    if (ASSINATURA.some((b, i) => bytes[i] !== b))
        throw new ErroDoPacote('não é um PNG');
    const achados = {idat: []};
    let p = 8, fim = false;
    while (!fim) {
        if (p + 12 > bytes.length || p + 12 + v.getUint32(p) > bytes.length)
            throw new ErroDoPacote('PNG cortado');
        const tamanho = v.getUint32(p);
        const tipo = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
        const dados = bytes.subarray(p + 8, p + 8 + tamanho);
        if (tipo === 'IDAT')
            achados.idat.push(dados);
        else
            achados[tipo] = dados;
        fim = tipo === 'IEND';
        p += 12 + tamanho;
    }
    return achados;
}

function desfazerFiltros(cru, linha, altura, bpp) {
    const px = new Uint8Array(linha * altura);
    for (let y = 0; y < altura; y++) {
        const origem = y * (linha + 1) + 1, destino = y * linha, filtro = cru[origem - 1];
        if (filtro > 4)
            throw new ErroDoPacote('PNG com filtro desconhecido');
        for (let x = 0; x < linha; x++) {
            const a = x >= bpp ? px[destino + x - bpp] : 0;
            const b = y ? px[destino + x - linha] : 0;
            const c = x >= bpp && y ? px[destino + x - linha - bpp] : 0;
            let previsto = 0;
            if (filtro === 1)
                previsto = a;
            else if (filtro === 2)
                previsto = b;
            else if (filtro === 3)
                previsto = (a + b) >> 1;
            else if (filtro === 4) {
                const p = a + b - c, da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
                previsto = da <= db && da <= dc ? a : db <= dc ? b : c;
            }
            px[destino + x] = cru[origem + x] + previsto;
        }
    }
    return px;
}

// Devolve {w, h, px, plte, trns}. px é RGBA com alfa não multiplicado, de cima para baixo.
// plte e trns são null na imagem de cor direta.
export async function lerPng(bytes, {largura, altura, indexada}) {
    const {IHDR, PLTE, tRNS, idat} = partes(bytes);
    if (IHDR?.length !== 13 || !idat.length)
        throw new ErroDoPacote('PNG sem cabeçalho ou sem pixels');
    const v = new DataView(IHDR.buffer, IHDR.byteOffset, 13);
    if (v.getUint32(0) !== largura || v.getUint32(4) !== altura)
        throw new ErroDoPacote(`o PNG mede ${v.getUint32(0)}×${v.getUint32(4)}, mas a ficha diz ${largura}×${altura}`);
    const [bits, tipo, , , entrelacado] = IHDR.subarray(8);
    if (bits !== 8 || entrelacado || tipo !== (indexada ? 3 : 6))
        throw new ErroDoPacote(`o PNG deveria ser ${indexada ? 'indexado' : 'RGBA'} de 8 bits`);
    const bpp = indexada ? 1 : 4, linha = largura * bpp;
    const comprimido = new Uint8Array(await new Blob(idat).arrayBuffer());
    const px = desfazerFiltros(await inflar(comprimido, 'deflate', (linha + 1) * altura), linha, altura, bpp);
    if (!indexada)
        return {w: largura, h: altura, px, plte: null, trns: null};
    if (!PLTE || PLTE.length % 3)
        throw new ErroDoPacote('o PNG não tem uma paleta válida');
    const rgba = new Uint8Array(px.length * 4);
    for (let i = 0; i < px.length; i++) {
        const cor = px[i];
        if (cor * 3 >= PLTE.length)
            throw new ErroDoPacote('o PNG usa uma cor fora da paleta');
        rgba.set(PLTE.subarray(cor * 3, cor * 3 + 3), i * 4);
        rgba[i * 4 + 3] = tRNS && cor < tRNS.length ? tRNS[cor] : 255;
    }
    return {w: largura, h: altura, px: rgba, plte: PLTE, trns: tRNS ?? new Uint8Array(0)};
}

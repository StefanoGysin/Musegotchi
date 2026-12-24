// A amostra que liga o gerador do painel ao leitor da placa: um personagem da coleção inventada e o CRC de cada quadro,
// montado com a conta da placa. O teste de host do firmware (esp32/tests/test_personagem_formato.py) abre estes arquivos.
// Mudou a coleção ou o formato, refaça na raiz do repositório com: node painel/tests/apoio/amostra.mjs esp32/tests/vectors/personagem
import {abrirPacote} from '../../modulos/pacote.js';
import {gerarArquivo, lerArquivo} from '../../modulos/placa.js';
import {GESTOS_DA_PLACA, MOMENTOS_DA_PLACA} from '../../modulos/ragnarok.js';
import {crc32} from '../../modulos/zip.js';
import {criarPacote} from './colecao.mjs';

// De frente, e andando também para um lado em que o corpo é espelhado. Sem Dano, para o erro cair no gesto de parado.
const USADOS = ['parado', 'andar', 'sentar', 'pegar', 'preparar', 'morrer', 'ataque1', 'conjurar'];
const gestos = GESTOS_DA_PLACA.filter(g => USADOS.includes(g.nome) && g.direcao === 0 || g.nome === 'andar' && g.direcao === 5);

// As peças entram na ordem, sobre preto, em RGB565. A mistura arredonda cada canal para o mais próximo.
export function montarNaPlaca({caixa: [x0, y0, x1, y1], imagens}, {partes}) {
    const w = x1 - x0, tela = new Uint16Array(w * (y1 - y0));
    for (const {imagem, espelho, x, y} of partes) {
        const im = imagens[imagem];
        for (let i = 0; i < im.w * im.h; i++) {
            const a = im.px[i * 4 + 3], coluna = i % im.w;
            if (!a)
                continue;
            const onde = (y - y0 + (i - coluna) / im.w) * w + x - x0 + (espelho ? im.w - 1 - coluna : coluna);
            const fundo = [tela[onde] >> 11, tela[onde] >> 5 & 63, tela[onde] & 31];
            const [r, g, b] = [3, 2, 3].map((bits, c) => Math.round(((im.px[i * 4 + c] >> bits) * a + fundo[c] * (255 - a)) / 255));
            tela[onde] = r << 11 | g << 5 | b;
        }
    }
    return tela;
}

// Uma linha por quadro: gesto, direção, número do quadro, duração em µs e CRC-32 dos pixels.
export function listarQuadros(arquivo) {
    return arquivo.gestos.flatMap(({nome, direcao, quadro, n}) => arquivo.quadros.slice(quadro, quadro + n).map((q, k) =>
        `${nome} ${direcao} ${k} ${q.us} ${crc32(new Uint8Array(montarNaPlaca(arquivo, q).buffer)).toString(16).padStart(8, '0')}\n`)).join('');
}

export async function criarAmostra() {
    const pacote = await abrirPacote(criarPacote()), [base, cabeca, alto, meio, baixo] = await Promise.all(['9001', '9002', '9003', '9004', '9005'].map(id => pacote.peca(id)));
    const {bytes} = gerarArquivo({nome: 'Inventado é', personagem: {base, cabeca, chapeus: {alto, meio, baixo}}, unidadeMs: pacote.unidadeMs,
        gestos, momentos: MOMENTOS_DA_PLACA});
    return {bytes, quadros: listarQuadros(lerArquivo(bytes))};
}

if (process.argv[1]?.endsWith('amostra.mjs')) {
    const {writeFile} = await import('node:fs/promises'), {bytes, quadros} = await criarAmostra();
    await writeFile(`${process.argv[2]}/inventado.mgp`, bytes);
    await writeFile(`${process.argv[2]}/inventado.txt`, quadros);
    console.log(`${bytes.length} bytes, ${quadros.split('\n').length - 1} quadros`);
}

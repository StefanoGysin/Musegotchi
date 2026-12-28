// A amostra que liga o gerador do painel ao leitor da placa: um personagem da coleção inventada e o CRC de cada quadro,
// montado com a conta da placa. Traz também a lista de tamanhos, com o lugar de cada caixa na tela e os pixels ampliados.
// Os testes de host do firmware (esp32/tests/test_personagem_formato.py e test_personagem_tamanho.py) abrem estes arquivos.
// Mudou a coleção ou o formato, refaça na raiz do repositório com: node painel/tests/apoio/amostra.mjs esp32/tests/vectors/personagem
import {abrirPacote} from '../../modulos/pacote.js';
import {gerarArquivo, lerArquivo} from '../../modulos/placa.js';
import {GESTOS_DA_PLACA, momentosDaPlaca} from '../../modulos/ragnarok.js';
import {MAIOR, MENOR, lugarNaTela, origemDe} from '../../modulos/tamanho.js';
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
        gestos, momentos: momentosDaPlaca()});
    return {bytes, quadros: listarQuadros(lerArquivo(bytes))};
}

// Caixas menores e maiores que a tela, de lado par e ímpar, e com o pé dentro, na borda e fora delas.
const CAIXAS = [[-1, -1, 0, 0], [-42, -98, 42, 7], [-73, -160, 73, 24], [-45, -140, 46, 11], [-60, -231, 57, -4], [3, -90, 120, 31], [-233, -233, 233, 233], [-300, -401, 201, 100]];

// Centrado, em todos os tamanhos, e fora do centro em alguns.
const DESVIOS = [[0, 0], [-200, 200], [46, -38], [151, 7]];

// Uma linha por caixa, tamanho e desvio: a caixa, o tamanho em décimos, o desvio, a janela, o lugar na tela e o CRC-32 dos números dos pixels
// do personagem que cobrem cada coluna e cada linha da imagem ampliada.
export function listarTamanhos() {
    const crc = (n, decimos) => crc32(new Uint8Array(Uint16Array.from({length: n}, (_, d) => origemDe(d, decimos)).buffer)).toString(16).padStart(8, '0');
    let texto = '';
    for (const caixa of CAIXAS)
        for (let decimos = MENOR; decimos <= MAIOR; decimos++) {
            for (const [dx, dy] of (decimos - MENOR) % 3 ? DESVIOS.slice(0, 1) : DESVIOS) {
                const {janela, x, y, w, h} = lugarNaTela(caixa, {decimos, x: dx, y: dy});
                texto += [...caixa, decimos, dx, dy, ...janela, x, y, w, h, crc(w, decimos), crc(h, decimos)].join(' ') + '\n';
            }
        }
    return texto;
}

if (process.argv[1]?.endsWith('amostra.mjs')) {
    const {writeFile} = await import('node:fs/promises'), {bytes, quadros} = await criarAmostra();
    await writeFile(`${process.argv[2]}/inventado.mgp`, bytes);
    await writeFile(`${process.argv[2]}/inventado.txt`, quadros);
    await writeFile(`${process.argv[2]}/tamanhos.txt`, listarTamanhos());
    console.log(`${bytes.length} bytes, ${quadros.split('\n').length - 1} quadros`);
}

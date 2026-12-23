// Coleção inventada para os testes: formas geométricas e números escolhidos para cobrir as regras.
// Nada daqui vem de jogo. Mudou uma peça ou um caso, refaça esperados.json com gerar_esperados.py.
import {png, sha, zip} from './arquivos.mjs';

const MOVIMENTOS = [3, 2, 3, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2]; // por gesto, na ordem dos 13

// Quatro bytes por cor. A cor 5 repete o RGB da 0, que é a transparente.
const PALETA = Uint8Array.from({length: 1024}, (_, i) => i % 4 === 3 ? i % 7 : i >> 2 === 5 ? 0 : (i >> 2) * [37, 91, 53][i % 4]);
export const rgb = Uint8Array.from({length: 768}, (_, i) => PALETA[Math.floor(i / 3) * 4 + i % 3]);

const desenho = (w, h, cor) => ({w, h, px: Uint8Array.from({length: w * h}, (_, i) => cor(i % w, Math.floor(i / w)))});
const forma = (w, h, semente) => desenho(w, h, (x, y) => (x * 3 + y * 5 + semente) % 7 === 0 ? 0 : 1 + (x * 11 + y * 17 + semente) % 255);
const direta = (w, h, semente) => ({w, h, px: Uint8Array.from({length: w * h * 4}, (_, i) =>
    i % 4 === 3 ? [0, 60, 128, 200, 255][(i >> 2) % 5] : (i * 13 + semente) % 256)});

const clipe = (idx, x, y, resto = {}) =>
    ({x, y, idx, espelho: 0, sx: 1, sy: 1, rot: 0, tipo: 0, rgba: [255, 255, 255, 255], ...resto});
const ponto = (x, y, atributo = 0) => [{prefixo: '00000000', x, y, atributo}];

// conta(gesto) dá o número de movimentos e quadro(acao, movimento) devolve [clipes, encaixes].
const acoes = (total, tempo, conta, quadro) => Array.from({length: total}, (_, j) => ({
    tempo: typeof tempo === 'function' ? tempo(j) : tempo,
    movimentos: Array.from({length: conta(Math.floor(j / 8))}, (_, m) => {
        const [clipes, encaixes] = quadro(j, m);
        return {clipes, encaixes, som: -1};
    })
}));
const doCorpo = g => MOVIMENTOS[g];

export const PECAS = [
    {
        id: '9001', tipo: 'corpos', nome: 'bloco_azul', sexo: 'masculino', ocupacoes: [],
        indexadas: [forma(9, 14, 1), forma(8, 13, 2), forma(11, 12, 3)],
        acoes: acoes(104, j => 2 + j % 3, doCorpo, (j, m) => [[clipe((j + m) % 3, m - 1, -7, {espelho: j % 8 > 4 ? 1 : 0})], ponto(j % 5 - 2, -14 - m)]),
        // Cabeça primeiro só para noroeste, norte e nordeste. Em Conjurar faltam prioridades.
        imf: {arquivo: 'inventado.imf', camadas: [0, 1].map(camada => Array.from({length: 96}, (_, j) =>
            Array.from({length: 3}, () => [[3, 4, 5].includes(j % 8) ? camada : 1 - camada, 0, 0])))}
    },
    {
        // O primeiro e o terceiro clipes são iscas grandes. Só o segundo deve aparecer.
        id: '9002', tipo: 'cabecas', nome: 'bola_verde', sexo: 'masculino', ocupacoes: [],
        indexadas: [forma(7, 7, 4), forma(6, 8, 5), forma(30, 30, 6)],
        acoes: acoes(104, j => 3 + j % 2, doCorpo, (j, m) => [[clipe(2, 0, 0), clipe((j + m) % 2, 1, -18), clipe(2, 4, 4)],
            ponto(m, -15, j === 26 ? 1 : 0)])
    },
    {
        // Dois subquadros por movimento da cabeça, escala com empate (7 × 1,5 e 5 × 2,5 vão para o par) e giro livre.
        id: '9003', tipo: 'chapeus', nome: 'cone_alto', sexo: '', ocupacoes: ['alto'],
        indexadas: [forma(7, 5, 7), forma(5, 5, 8)],
        acoes: acoes(104, 1.5, g => doCorpo(g) * 2, (j, m) => [[clipe(m % 2, 0, -24, {sx: 1.5, sy: 2.5}),
            clipe(0, 3, -26, {rot: 30 + 25 * m, espelho: 1})], ponto(0, -16)])
    },
    {
        // Três subquadros, cor e alfa multiplicados.
        id: '9004', tipo: 'chapeus', nome: 'faixa_meio', sexo: 'masculino', ocupacoes: ['meio'],
        indexadas: [forma(10, 3, 9)],
        acoes: acoes(104, 2, g => doCorpo(g) * 3, (j, m) => [[clipe(0, m - 2, -19, {rgba: [200, 150, 255, 128]})], ponto(1, -15)])
    },
    {
        // Cor direta com semitransparência, só 20 ações e um movimento a menos que o corpo.
        id: '9005', tipo: 'chapeus', nome: 'nuvem_baixa', sexo: '', ocupacoes: ['baixo'],
        indexadas: [forma(4, 4, 10)], diretas: [direta(12, 9, 11), direta(5, 6, 12)],
        acoes: acoes(20, 4, g => Math.max(1, doCorpo(g) - 1), (j, m) => [[clipe(m % 2, 0, -10, {tipo: 1}), clipe(0, 2, -8)], ponto(0, -14)]),
        avisos: {acoes_ausentes: Array.from({length: 84}, (_, i) => i + 20), acao_curta: [0, 1]}
    },
    {
        // Ocupa duas vagas. Escalas negativas e giros retos.
        id: '9006', tipo: 'chapeus', nome: 'arco_duplo', sexo: '', ocupacoes: ['alto+meio'],
        indexadas: [forma(9, 4, 13)],
        acoes: acoes(104, 4, doCorpo, (j, m) => [[clipe(0, 0, -22, {sx: -1.25, sy: 1, rot: [90, 180, 270, 360, -45][(j + m) % 5]}),
            clipe(0, -3, -20, {sx: 1, sy: -2, espelho: 1})], ponto(2, -17)])
    },
    {
        // Vaga desconhecida, sem encaixe e sem tempos.
        id: '9007', tipo: 'chapeus', nome: 'coisa_sem_vaga', sexo: '', ocupacoes: [],
        indexadas: [forma(6, 6, 14)],
        acoes: acoes(104, null, doCorpo, (j, m) => [[clipe(0, m, -21)], []]),
        avisos: {vaga_manual: ['sem posição'], versao_sem_tempos: [21]}
    },
    {
        // Sem IMF e sem tempos. Um movimento de Andar é transparente e Dano não tem imagem.
        id: '9008', tipo: 'corpos', nome: 'bloco_rosa', sexo: 'feminino', ocupacoes: [],
        indexadas: [forma(8, 12, 15)],
        acoes: acoes(104, null, doCorpo, (j, m) => [[clipe(j >> 3 === 6 || (j >> 3 === 1 && m === 1) ? -1 : 0, 0, -6)], ponto(0, -12)]),
        avisos: {versao_sem_tempos: [21], base_sem_imagem: Array.from({length: 8}, (_, i) => 48 + i)}
    },
    {
        // A segunda pose não tem o segundo clipe: a cabeça some, mas o encaixe dela continua valendo.
        id: '9009', tipo: 'cabecas', nome: 'bola_roxa', sexo: 'feminino', ocupacoes: [],
        indexadas: [forma(7, 6, 16)],
        acoes: acoes(104, 4, doCorpo, (j, m) => [m === 1 ? [clipe(0, 0, 0)] : [clipe(-1, 0, 0), clipe(0, 0, -16)], ponto(1, -13)])
    },
    {
        id: '9010', tipo: 'chapeus', nome: 'escolhe_um', sexo: 'feminino', ocupacoes: ['alto', 'alto+meio'],
        indexadas: [forma(3, 3, 17)], acoes: acoes(104, 4, doCorpo, () => [[clipe(0, 0, -20)], ponto(0, -13)])
    },
    {id: '9011', tipo: 'capas', nome: 'pano_do_futuro', sexo: '', ocupacoes: [], indexadas: [forma(3, 3, 18)], acoes: []}
];

// Personagens que gerar_esperados.py monta com a regra em Python. ocupacao usa a grafia do pacote.
export const ACOES_CONFERIDAS = [0, 4, 9, 13, 26, 28, 45, 48, 67, 77, 90, 103];
export const CASOS = {
    'todas as camadas, com razões 2 e 3': {base: '9001', cabeca: '9002', chapeus: [['9003', 'alto'], ['9004', 'meio'], ['9005', 'baixo']]},
    'sem cabeça': {base: '9001', cabeca: null, chapeus: [['9003', 'alto'], ['9005', 'baixo']]},
    'chapéu combinado': {base: '9001', cabeca: '9002', chapeus: [['9006', 'alto+meio']]},
    'vaga escolhida à mão, sem encaixe': {base: '9001', cabeca: '9002', chapeus: [['9007', 'meio']]},
    'só a base, sem tempos': {base: '9008', cabeca: null, chapeus: []},
    'cabeça que perde o clipe': {base: '9008', cabeca: '9009', chapeus: [['9007', 'baixo'], ['9010', 'alto']]}
};

// mudar(arquivos, manifesto) recebe um Map de caminho para bytes e o índice antes de fechar o ZIP.
// ajustarFicha(ficha) muda a ficha antes de calcular o hash dela. pngDe(desenho, paleta) troca os bytes de cada imagem.
// comprimir(caminho, bytes) devolve os bytes Deflate de um arquivo, ou nada para deixar o normal.
export function criarPacote({mudar = () => {}, ajustarFicha = () => {}, pngDe = png, comprimir = () => undefined} = {}) {
    const arquivos = new Map();
    const manifesto = {formato: 'ro-sprites', versao: 1, unidade_ms: 25, selecao: 'lista', pecas: [], excluidas: []};
    for (const {id, tipo, nome, sexo, ocupacoes, indexadas, diretas = [], acoes: lista, imf = null, avisos = {}} of PECAS) {
        const ficha = {id, tipo, nome, sexo, ocupacoes, indexadas: indexadas.length, paleta: Buffer.from(PALETA).toString('hex'),
            imagens: [], eventos: [], imf: structuredClone(imf), acoes: structuredClone(lista)};
        const blocos = [...indexadas.map(d => pngDe(d, rgb)), ...diretas.map(d => pngDe(d, null))];
        [...indexadas, ...diretas].forEach(({w, h}, k) => ficha.imagens.push(
            {arquivo: `pecas/${id}/${k}.png`, largura: w, altura: h, sha256: sha(blocos[k])}));
        ajustarFicha(ficha);
        const bytes = Buffer.from(JSON.stringify(ficha));
        arquivos.set(`pecas/${id}/peca.json`, bytes);
        blocos.forEach((b, k) => arquivos.set(`pecas/${id}/${k}.png`, b));
        manifesto.pecas.push({id, tipo, nome, sexo, ocupacoes, arquivo: `pecas/${id}/peca.json`, sha256: sha(bytes), avisos});
    }
    mudar(arquivos, manifesto);
    arquivos.set('manifesto.json', Buffer.from(JSON.stringify(manifesto)));
    return new Blob([zip([...arquivos].map(([c, b]) => [c, b, comprimir(c, b)]))]);
}

// O conteúdo que esperados.json representa, sem depender da compressão.
export const assinatura = () => sha(JSON.stringify([PECAS.map(p => ({...p, indexadas: p.indexadas.map(d => [d.w, d.h, sha(d.px)]),
    diretas: (p.diretas ?? []).map(d => [d.w, d.h, sha(d.px)])})), CASOS, ACOES_CONFERIDAS, sha(rgb)]));

// Com um caminho de argumento, grava o pacote e os casos para gerar_esperados.py.
if (process.argv[1]?.endsWith('colecao.mjs')) {
    const {writeFile} = await import('node:fs/promises');
    await writeFile(process.argv[2], Buffer.from(await criarPacote().arrayBuffer()));
    console.log(JSON.stringify({assinatura: assinatura(), casos: CASOS, acoes: ACOES_CONFERIDAS}));
}

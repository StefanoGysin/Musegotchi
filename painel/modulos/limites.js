// Tetos de tamanho e de trabalho de um pacote. Existem para um arquivo desproporcional ser recusado
// antes de ocupar memória ou travar a página. Ao lado de cada um, o maior valor do guarda-roupa real,
// medido em 22 e 23/12/2026. Um pacote legítimo que chegue perto pede medir de novo antes de aumentar.

const MIB = 2 ** 20;

export const LIMITES = Object.freeze({
    bytesDoDiretorio: 16 * MIB, // 4.018.042
    bytesDoManifesto: 8 * MIB, // 857.348
    bytesDaFicha: 4 * MIB, // 853.686
    bytesDoPng: MIB, // 22.881
    bytesDePngDaPeca: 8 * MIB, // 503.290
    // Bytes como estão no ZIP, que podem passar dos descomprimidos. É o que vai para a memória numa leitura.
    bytesNoZip: 2 * MIB, // 201.958, no manifesto
    bytesNoZipDoLote: 2 * MIB, // 168.930, em oito imagens vizinhas
    letrasDoNome: 200, // 36
    imagensDaPeca: 1000, // 132
    pixelsDaImagem: 2 ** 20, // 62.700
    pixelsDaPeca: 2 ** 23, // 1.557.368
    pixelsGuardados: 2 ** 25, // soma das peças mantidas abertas e, à parte, a dos gestos já desenhados
    acoesDaPeca: 1000, // 112
    movimentosDaAcao: 600, // 60
    movimentosDaPeca: 20_000, // 1.944
    clipesDoMovimento: 100, // 10
    clipesDaPeca: 50_000, // 6.276
    encaixesDoMovimento: 100, // 2
    registrosDoImf: 20_000, // 456 por camada
    tempoDaAcao: 10_000, // 9,5
    // Por gesto de um personagem montado. Passar daqui recusa só o gesto.
    quadrosDaAcao: 500, // 84
    pixelsDaAcao: 2 ** 26, // 16.592.569, somando clipes e quadros
    ladoDoQuadro: 4096 // 3.119, numa peça com um clipe perdido longe
});

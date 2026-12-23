// Regra de tempo do personagem: quanto dura cada quadro e que movimento cada chapéu mostra nele.
// É o único lugar com essa conta. A divisão do tempo da cabeça entre os subquadros do chapéu
// é uma dedução do ro-sprites, ainda sem confirmação no jogo original.

const TEMPO_AUSENTE = 4;

function duracao(tempo, unidadeMs) {
    return tempo === null ? TEMPO_AUSENTE * unidadeMs : Math.max(1, tempo * unidadeMs);
}

// base e cabeca são ações {tempo, movimentos}. chapeus é um Map de vaga para ação. cabeca pode faltar.
// Todas já têm o movimento pedido, exceto que a base sempre o tem. Devolve [{ms, chapeus: Map de vaga para índice}].
export function intervalos({base, cabeca, chapeus}, movimento, unidadeMs) {
    const razoes = new Map();
    if (cabeca)
        for (const [vaga, acao] of chapeus) {
            const razao = acao.movimentos.length / cabeca.movimentos.length;
            if (razao > 1 && Number.isInteger(razao))
                razoes.set(vaga, razao);
        }
    // Frações inteiras [n, d], para que ⅓ + ⅙ seja exatamente ½.
    const cortes = [[0, 1], [1, 1]];
    for (const razao of new Set(razoes.values()))
        for (let i = 1; i < razao; i++)
            if (!cortes.some(([n, d]) => n * razao === i * d))
                cortes.push([i, razao]);
    cortes.sort(([a, b], [c, d]) => a * d - c * b);
    const tempo = duracao((razoes.size ? cabeca : base).tempo, unidadeMs);
    return cortes.slice(1).map(([n, d], i) => {
        const [n0, d0] = cortes[i];
        const indices = new Map();
        for (const vaga of chapeus.keys()) {
            const razao = razoes.get(vaga) ?? 1;
            indices.set(vaga, movimento * razao + Math.floor(n0 * razao / d0));
        }
        return {ms: (n * d0 - n0 * d) / (d * d0) * tempo, chapeus: indices};
    });
}

// A regra de tempo com que o ro-sprites montou os quadros de referência: o tempo de cada movimento da cabeça dividido entre
// os subquadros do chapéu. Ela deixa os chapéus rápidos demais, e por isso o painel e o arquivo da placa usam a de
// modulos/relogio.js. Fica aqui só para a montagem continuar comparável com aquelas referências, que não foram refeitas.
// Quem usa: conferir_referencias.mjs e os testes que comparam com elas (garantido por tests/relogio.test.mjs).

const TEMPO_AUSENTE = 4;

// Tem a mesma forma de linhaDoTempo. O modo não importa: a referência traz todos os movimentos, na ordem.
export function linhaAntiga({base, cabeca, chapeus}, modo, unidadeMs) {
    return base.movimentos.flatMap((_, movimento) => {
        const tem = acao => acao && movimento < acao.movimentos.length, razoes = new Map(), vagas = [...chapeus].filter(([, a]) => tem(a));
        if (tem(cabeca))
            for (const [vaga, acao] of vagas) {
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
        const {tempo} = razoes.size ? cabeca : base, ms = tempo === null ? TEMPO_AUSENTE * unidadeMs : Math.max(1, tempo * unidadeMs);
        return cortes.slice(1).map(([n, d], i) => {
            const [n0, d0] = cortes[i];
            return {ms: (n * d0 - n0 * d) / (d * d0) * ms, movimento, chapeus: new Map(vagas.map(([vaga]) => {
                const razao = razoes.get(vaga) ?? 1;
                return [vaga, movimento * razao + Math.floor(n0 * razao / d0)];
            }))};
        });
    });
}

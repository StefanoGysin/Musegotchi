// Regra de tempo do personagem: que movimento o corpo e cada chapéu mostram, e por quanto tempo.
// É o único lugar com essa conta. O palco e o arquivo da placa usam a mesma.
//
// O corpo segue no tempo da ação dele. O chapéu com N vezes os movimentos da cabeça, N inteiro e maior que 1, tem relógio
// próprio: em cada movimento do corpo ele percorre os N quadros daquele movimento, no tempo declarado pela ação dele e
// contado desde o começo do gesto. Os outros chapéus seguem o corpo. A regra vem de um cliente aberto que documenta o
// original (roBrowserLegacy, commit 76c0977, consultado em 24/12/2026) e do tempo declarado nas peças. Não foi conferida
// diretamente no jogo.

const TEMPO_AUSENTE = 4;
// Quanto dura uma pose parada num momento curto da placa, em microssegundos.
const TEMPO_DA_POSE = 1_000_000;

// O tempo vira microssegundo inteiro, para os ciclos fecharem sem sobra de arredondamento.
const emMicros = ms => Math.round(ms * 1000);
const tempoDoCorpo = (tempo, unidadeMs) => emMicros(tempo === null ? TEMPO_AUSENTE * unidadeMs : Math.max(1, tempo * unidadeMs));
const tempoDoChapeu = (tempo, unidadeMs) => emMicros((Math.trunc(tempo ?? 0) > 0 ? Math.trunc(tempo) : TEMPO_AUSENTE) * unidadeMs);

const mdc = (a, b) => b ? mdc(b, a % b) : a;
function mmc(a, b) {
    const m = a / mdc(a, b) * b;
    return m <= Number.MAX_SAFE_INTEGER ? m : Infinity;
}

// Os instantes em que algo muda, de zero até antes do fim. Devolve null se passarem do máximo.
function mudancas(passos, fim, maximo) {
    const instantes = [];
    for (let t = 0; t < fim; t = Math.min(...passos.map(p => (Math.floor(t / p) + 1) * p)))
        if (instantes.push(t) > maximo)
            return null;
    return instantes;
}

// Quanto falta para o ciclo do chapéu fechar em t, para o lado mais perto, em quadros dele.
const salto = ({n, passo}, t) => Math.min(t % (n * passo), n * passo - t % (n * passo)) / passo;

// O fim do ciclo: onde o corpo e todos os chapéus voltam juntos ao começo. Se isso pedir mais quadros que o máximo,
// é cortado onde o corpo fecha (corpo é o ciclo dele, ou 0 se ele está parado) e o maior salto dos chapéus é o menor.
function fimDoCiclo(corpo, animados, passos, maximo) {
    const voltas = animados.map(a => a.n * a.passo), exato = voltas.reduce(mmc, corpo || voltas[0]);
    if (mudancas(passos, exato, maximo))
        return exato;
    let melhor = corpo || Math.min(...voltas), nota = [Infinity];
    for (const volta of corpo ? [corpo] : voltas)
        for (let fim = volta; mudancas(passos, fim, maximo); fim += volta) {
            const saltos = animados.map(a => salto(a, fim)), esta = [Math.max(...saltos), saltos.reduce((s, x) => s + x, 0), fim];
            const k = esta.findIndex((v, i) => v !== nota[i]);
            if (k >= 0 && !(esta[k] > nota[k]))
                [melhor, nota] = [fim, esta];
        }
    return melhor;
}

// base e cabeca são ações {tempo, movimentos}, e chapeus é um Map de vaga para ação. cabeca pode faltar.
// modo é o de GESTOS, em ragnarok.js. umaVez e ultimo vão do começo ao fim do corpo. repetir devolve um ciclo que se
// emenda. olhar devolve um ciclo para cada movimento do corpo, que fica parado nele, e pose, só o do primeiro.
// posar fica 1 segundo no primeiro movimento e acaba, sem precisar fechar ciclo nenhum.
// maximo é o teto de quadros do gesto. Só passa dele o que toca uma vez e o corpo que já passa sozinho.
// Devolve [{ms, movimento, chapeus: Map de vaga para índice}]. A peça sem o movimento fica por conta de quem monta.
export function linhaDoTempo({base, cabeca, chapeus}, modo, unidadeMs, maximo = 10_000) {
    const corpo = tempoDoCorpo(base.tempo, unidadeMs), movimentos = base.movimentos.length, animados = new Map();
    for (const [vaga, {tempo, movimentos: {length}}] of chapeus) {
        const n = length / (cabeca?.movimentos.length ?? Infinity);
        if (n > 1 && Number.isInteger(n))
            animados.set(vaga, {n, passo: tempoDoChapeu(tempo, unidadeMs)});
    }
    const passos = [...animados.values()].map(a => a.passo);

    // Um trecho começa sempre no zero do relógio do gesto. movimentoEm(t) diz onde o corpo está.
    const trecho = (fim, marcas, movimentoEm) => mudancas(marcas, fim, Infinity).map((t, i, todos) => {
        const movimento = movimentoEm(t), indices = new Map();
        for (const vaga of chapeus.keys()) {
            const a = movimento < cabeca?.movimentos.length ? animados.get(vaga) : undefined;
            indices.set(vaga, a ? a.n * movimento + Math.floor(t / a.passo) % a.n : movimento);
        }
        return {ms: ((todos[i + 1] ?? fim) - t) / 1000, movimento, chapeus: indices};
    });

    if (modo === 'posar')
        return trecho(TEMPO_DA_POSE, passos.length ? passos : [TEMPO_DA_POSE], () => 0);
    if (modo === 'olhar' || modo === 'pose') {
        const poses = modo === 'pose' ? 1 : movimentos;
        const fim = passos.length ? fimDoCiclo(0, [...animados.values()], passos, Math.floor(maximo / poses)) : corpo;
        return Array.from({length: poses}, (_, m) => trecho(fim, passos.length ? passos : [corpo], () => m)).flat();
    }
    const marcas = [corpo, ...passos], volta = corpo * movimentos;
    const fim = modo === 'repetir' && passos.length ? fimDoCiclo(volta, [...animados.values()], marcas, maximo) : volta;
    return trecho(fim, marcas, t => Math.floor(t / corpo) % movimentos);
}

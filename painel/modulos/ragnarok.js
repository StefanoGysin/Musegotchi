// O que só vale para personagens de Ragnarok: tipos de peça, gestos, direções e avisos do pacote.
// O palco e o leitor não conhecem nada disto.

export const TIPOS = {corpos: 'Corpo', montarias: 'Montaria', cabecas: 'Cabeça', chapeus: 'Chapéu'};
export const VAGAS = ['alto', 'meio', 'baixo'];
export const DIRECOES = ['Sul', 'Sudoeste', 'Oeste', 'Noroeste', 'Norte', 'Nordeste', 'Leste', 'Sudeste'];

// Na ordem dos grupos do ACT. O modo diz ao palco como a sequência toca:
// olhar repete só a pose escolhida da cabeça, repetir não para, umaVez volta para parado,
// pose deixa o corpo no primeiro movimento e ultimo segura o final.
export const GESTOS = [
    {chave: 'parado', nome: 'Parado', modo: 'olhar'}, {chave: 'andar', nome: 'Andar', modo: 'repetir'},
    {chave: 'sentar', nome: 'Sentar', modo: 'olhar'}, {chave: 'pegar', nome: 'Pegar', modo: 'umaVez'},
    {chave: 'preparar', nome: 'Preparar', modo: 'repetir'}, {chave: 'ataque1', nome: 'Ataque 1', modo: 'umaVez'},
    {chave: 'dano', nome: 'Dano', modo: 'umaVez'}, {chave: 'imovel1', nome: 'Imóvel 1', modo: 'pose'},
    {chave: 'morrer', nome: 'Morrer', modo: 'ultimo'}, {chave: 'imovel2', nome: 'Imóvel 2', modo: 'pose'},
    {chave: 'ataque2', nome: 'Ataque 2', modo: 'umaVez'}, {chave: 'ataque3', nome: 'Ataque 3', modo: 'umaVez'},
    {chave: 'conjurar', nome: 'Conjurar', modo: 'umaVez'}
];
export const MODOS = Object.fromEntries(GESTOS.map(g => [g.chave, g.modo]));

export const indiceDaAcao = (gesto, direcao) => GESTOS.findIndex(g => g.chave === gesto) * 8 + direcao;

// O que a placa guarda no arquivo do personagem: todos os gestos em todas as direções.
export const GESTOS_DA_PLACA = GESTOS.flatMap(({chave, modo}, g) => DIRECOES.map((_, direcao) => ({nome: chave, direcao, acao: g * 8 + direcao, modo})));

// Os momentos da placa, na ordem em que o painel os mostra, com o gesto de quem não escolheu outro. O longo dura enquanto a
// situação durar. O curto toca uma vez e volta ao gesto de parado.
export const MOMENTOS = [
    {chave: 'parado', nome: 'Parado', longo: true, gesto: 'parado'}, {chave: 'descanso', nome: 'Descanso', longo: true, gesto: 'sentar'},
    {chave: 'ouvindo', nome: 'Ouvindo', longo: true, gesto: 'preparar'}, {chave: 'pensando', nome: 'Pensando', longo: true, gesto: 'conjurar'},
    {chave: 'respondendo', nome: 'Respondendo', longo: true, gesto: 'andar'}, {chave: 'erro', nome: 'Erro', longo: false, gesto: 'dano'},
    {chave: 'desligando', nome: 'Desligando', longo: false, gesto: 'morrer'}, {chave: 'toque', nome: 'Toque', longo: false, gesto: 'pegar'},
    {chave: 'toqueDuplo', nome: 'Toque duplo', longo: false, gesto: 'ataque1'}
];

// Como um gesto toca num momento. No longo, o que acaba se repete, e a pose fica. No curto, o contínuo dá uma volta e a pose
// fica 1 segundo. Desligando não volta ao parado: segura o fim até a tela apagar.
export function modoNoMomento(momento, gesto) {
    const {longo} = MOMENTOS.find(m => m.chave === momento), modo = MODOS[gesto], parada = modo === 'olhar' || modo === 'pose';
    if (longo)
        return parada ? modo : 'repetir';
    if (momento === 'desligando')
        return parada ? modo : 'ultimo';
    return parada ? 'posar' : 'umaVez';
}

// As ações com que o palco mostra um momento da placa, como 'andar:umaVez', e o jeito de ele tocar cada uma.
export const acaoDoMomento = (momento, gesto) => `${gesto}:${modoNoMomento(momento, gesto)}`;
export const MODOS_DO_PALCO = {...MODOS, ...Object.fromEntries(GESTOS.flatMap(({chave: gesto}) => MOMENTOS.map(({chave}) => {
    const modo = modoNoMomento(chave, gesto);
    return [`${gesto}:${modo}`, modo === 'posar' ? 'umaVez' : modo];
})))};
// O gesto e o modo do relógio de uma ação do palco.
export function lerAcao(acao) {
    const [gesto, modo = MODOS[gesto]] = acao.split(':');
    return {gesto, modo};
}

// O gesto de cada momento, sempre de frente, como gerarArquivo pede. escolhidos traz só os trocados: {toque: 'ataque2'}.
export const momentosDaPlaca = (escolhidos = {}) => Object.fromEntries(MOMENTOS.map(({chave, gesto: padrao}) => {
    const gesto = escolhidos[chave] ?? padrao;
    return [chave, {gesto, modo: modoNoMomento(chave, gesto)}];
}));

// As ações que o palco toca, o modo e quantos movimentos de cada uma ele chega a mostrar.
export const POSES = GESTOS.flatMap(({modo}, g) => DIRECOES.map((_, d) =>
    ({acao: g * 8 + d, modo, movimentos: modo === 'olhar' ? 3 : modo === 'pose' ? 1 : Infinity})));

export function direcaoMaisProxima(dx, dy) {
    // Y cresce para baixo.
    return (Math.round(Math.atan2(-dx, dy) * 4 / Math.PI) + 8) % 8;
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function gestosDe(acoes) {
    const nomes = new Set(acoes.map(a => GESTOS[Math.floor(a / 8)]?.nome).filter(Boolean));
    return nomes.size === GESTOS.length ? 'todos os gestos' : [...nomes].join(', ');
}

const FRASES = {
    rle: l => `${plural(l.length, 'imagem veio incompleta', 'imagens vieram incompletas')} do arquivo original.`,
    acoes_ausentes: l => `Some em: ${gestosDe(l)}. O original não tem esses gestos em todas as direções.`,
    acao_vazia: l => `Sem movimento em: ${gestosDe(l)}.`,
    base_sem_imagem: l => `Sem imagem em: ${gestosDe(l)}.`,
    acao_curta: l => `Pisca ou some no meio de: ${gestosDe(l)}. O original tem menos quadros que o corpo.`,
    versao_sem_tempos: () => 'O original não traz os tempos. O painel usa 100 ms por quadro.',
    tempo_ausente: l => `Falta o tempo de ${plural(l.length, 'ação', 'ações')}. Nelas o painel usa 100 ms por quadro.`,
    tempo_nao_positivo: l => `Tempo zero ou negativo em: ${gestosDe(l)}.`,
    referencia_de_imagem: l => `${plural(l.length, 'pedaço aponta', 'pedaços apontam')} para uma imagem que não existe e não aparece.`,
    contagens_imf: () => 'A ordem de corpo e cabeça tem contagens diferentes no original.',
    prioridade_incompleta: () => 'Falta a ordem de corpo e cabeça em alguns quadros. Neles o corpo vai atrás.'
};
// Sem efeito no desenho: a vaga se escolhe na tela, o som não toca e o grupo extra não tem gesto no palco.
const SEM_FRASE = new Set(['vaga_manual', 'som_sem_evento', 'grupo_incompleto']);

export function frasesDeAviso(avisos) {
    return Object.entries(avisos).filter(([chave, l]) => l.length && !SEM_FRASE.has(chave))
        .map(([chave, l]) => Object.hasOwn(FRASES, chave) ? FRASES[chave](l) : `Aviso do pacote que o painel não conhece: ${chave}.`);
}

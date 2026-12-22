// Monta os quadros de um personagem a partir das peças abertas do pacote, só com cálculo.
// Um personagem é {base, cabeca, chapeus: {alto, meio, baixo}}. A cabeça e cada chapéu podem faltar.
// Não usa página nem canvas, para poder rodar em segundo plano.
import {compor, transformar} from './pixels.js';
import {intervalos} from './relogio.js';

const VAGAS = ['alto', 'meio', 'baixo'];
const PARADO = [0, 0];

function cabecaPrimeiro(imf, acao, movimento) {
    const prioridade = camada => imf?.camadas[camada]?.[acao]?.[movimento]?.[0];
    return prioridade(0) === 0 && prioridade(1) === 1;
}

// Só o primeiro encaixe de cada movimento participa.
function encaixe(fixo, movel, compararAtributo = true) {
    const a = fixo?.encaixes[0], b = movel?.encaixes[0];
    if (!a || !b || (compararAtributo && a.atributo !== b.atributo))
        return PARADO;
    return [a.x - b.x, a.y - b.y];
}

export function desenharClipes(peca, clipes) {
    const partes = [];
    for (const c of clipes) {
        const indice = c.idx + (c.tipo === 1 ? peca.indexadas : 0);
        // Referências além da lista ficam sem desenho, como no ro-sprites. O pacote as declara em avisos.
        if (c.idx < 0 || indice >= peca.imagens.length)
            continue;
        const imagem = transformar(peca.imagens[indice], c);
        partes.push({imagem, x: c.x - Math.floor(imagem.w / 2), y: c.y - Math.floor(imagem.h / 2)});
    }
    return compor(partes);
}

// Produz {imagem, origem, duracao, movimento, invertido}. O intervalo transparente conserva a duração
// e o movimento da base, com imagem e origem nulas.
export function* montar({base, cabeca, chapeus}, acao, unidadeMs) {
    if (!base.acoes[acao])
        throw new Error('A base não tem este gesto nesta direção.');
    const pecas = new Map([['base', base], ['cabeca', cabeca], ...VAGAS.map(v => [v, chapeus[v]])].filter(([, p]) => p));
    for (let m = 0; m < base.acoes[acao].movimentos.length; m++) {
        // Uma peça sem a ação, ou com menos movimentos que a base, fica de fora neste instante.
        const ativas = new Map([...pecas].map(([c, p]) => [c, p.acoes[acao]]).filter(([, a]) => a && m < a.movimentos.length));
        const invertido = cabecaPrimeiro(base.imf, acao, m);
        const ordem = invertido ? ['cabeca', 'meio', 'base', 'alto', 'baixo'] : ['base', 'cabeca', 'meio', 'alto', 'baixo'];
        const partesDoTempo = intervalos({
            base: ativas.get('base'), cabeca: ativas.get('cabeca'),
            chapeus: new Map(VAGAS.filter(v => ativas.has(v)).map(v => [v, ativas.get(v)]))
        }, m, unidadeMs);
        for (const {ms, chapeus: indices} of partesDoTempo) {
            const movimentos = new Map([...ativas].map(([c, a]) => [c, a.movimentos[indices.get(c) ?? m]]));
            const daCabeca = encaixe(movimentos.get('base'), movimentos.get('cabeca'));
            const partes = [];
            for (const camada of ordem) {
                const movimento = movimentos.get(camada);
                if (!movimento)
                    continue;
                let [dx, dy] = camada === 'cabeca' ? daCabeca : PARADO;
                if (VAGAS.includes(camada)) {
                    if (cabeca) {
                        const [x, y] = encaixe(movimentos.get('cabeca'), movimento);
                        [dx, dy] = [daCabeca[0] + x, daCabeca[1] + y];
                    } else {
                        [dx, dy] = encaixe(movimentos.get('base'), movimento, false);
                    }
                }
                // Na cabeça vale só o segundo clipe. Os outros são sobras do desenho original.
                const clipes = camada === 'cabeca' ? movimento.clipes.slice(1, 2) : movimento.clipes;
                const {imagem, origem} = desenharClipes(pecas.get(camada), clipes);
                if (imagem)
                    partes.push({imagem, x: dx - origem[0], y: dy - origem[1]});
            }
            yield {...compor(partes), duracao: ms, movimento: m, invertido};
        }
    }
}

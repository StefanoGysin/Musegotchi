// Monta os quadros de um personagem a partir das peças abertas do pacote, só com cálculo.
// Um personagem é {base, cabeca, chapeus: {alto, meio, baixo}}. A cabeça e cada chapéu podem faltar.
// Não usa página nem canvas, para poder rodar em segundo plano.
import {LIMITES} from './limites.js';
import {ErroDoPacote, indiceDaImagem} from './pacote.js';
import {compor, medir, transformar} from './pixels.js';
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

// Pares de clipe e imagem que serão desenhados. Uma referência que não existe fica sem desenho,
// nunca com outra imagem no lugar. O pacote só a aceita quando a declara em avisos.
function visiveis(peca, clipes) {
    return clipes.map(c => [c, peca.imagens[indiceDaImagem(peca, c)]]).filter(([, imagem]) => imagem);
}

export function desenharClipes(peca, clipes) {
    return compor(visiveis(peca, clipes).map(([c, original]) => {
        const imagem = transformar(original, c);
        return {imagem, x: c.x - Math.floor(imagem.w / 2), y: c.y - Math.floor(imagem.h / 2)};
    }));
}

// Descreve cada quadro da ação sem desenhar: {ms, movimento, invertido, partes: [{peca, clipes, dx, dy}]}.
export function* planejar({base, cabeca, chapeus}, acao, unidadeMs) {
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
                partes.push({peca: pecas.get(camada), clipes: camada === 'cabeca' ? movimento.clipes.slice(1, 2) : movimento.clipes, dx, dy});
            }
            yield {ms, movimento: m, invertido, partes};
        }
    }
}

// Acrescenta um quadro ao trabalho somado e recusa quando passa do teto. repeticoes(peca) conta os movimentos dela.
function somar(total, partes, repeticoes) {
    const caixas = [];
    for (const {peca, clipes, dx, dy} of partes)
        for (const [c, imagem] of visiveis(peca, clipes)) {
            const [w, h] = medir(imagem, c), x = dx + c.x - Math.floor(w / 2), y = dy + c.y - Math.floor(h / 2);
            caixas.push({peca, area: w * h, x0: x, y0: y, x1: x + w, y1: y + h});
        }
    const menor = k => Math.min(...caixas.map(c => c[k])), maior = k => Math.max(...caixas.map(c => c[k]));
    const largura = caixas.length ? maior('x1') - menor('x0') : 0, altura = caixas.length ? maior('y1') - menor('y0') : 0;
    total.quadros++;
    total.pixels += largura * altura + caixas.reduce((s, c) => s + c.area, 0);
    total.lado = Math.max(total.lado, largura, altura);
    const excesso = total.quadros > LIMITES.quadrosDaAcao ? 'quadros' : total.lado > LIMITES.ladoDoQuadro ? 'espaço' :
        total.pixels > LIMITES.pixelsDaAcao ? 'pixels' : null;
    if (!excesso)
        return;
    // A culpa é de quem repete mais movimentos, ou de quem é maior ou se estende para mais longe do centro.
    const alcance = c => Math.max(c.area, ...[c.x0, c.y0, c.x1, c.y1].map(Math.abs));
    const {peca} = excesso === 'quadros' ? partes.reduce((a, b) => repeticoes(b.peca) > repeticoes(a.peca) ? b : a) :
        caixas.reduce((a, b) => alcance(b) > alcance(a) ? b : a);
    throw new ErroDoPacote(`Peça ${peca.id}: este gesto pede ${excesso} demais para o painel e não aparece.`);
}

// Soma o trabalho da ação inteira antes de desenhar. Devolve {quadros, pixels, lado}.
export function medirAcao(personagem, acao, unidadeMs) {
    const total = {quadros: 0, pixels: 0, lado: 0};
    for (const {partes} of planejar(personagem, acao, unidadeMs))
        somar(total, partes, p => p.acoes[acao].movimentos.length);
    return total;
}

// Diz se ao menos uma das poses deixa algum pixel à vista. poses é [{acao, movimentos}], como POSES de ragnarok.js,
// e alcance é a maior distância do pé que o palco mostra. Um gesto que não dá para montar só não conta.
export function aparece(personagem, poses, alcance, unidadeMs) {
    const vistos = new Set();
    let resto = LIMITES.pixelsDaAcao;
    for (const {acao, movimentos} of poses) {
        try {
            medirAcao(personagem, acao, unidadeMs);
        } catch {
            continue;
        }
        for (const {movimento, partes} of planejar(personagem, acao, unidadeMs)) {
            if (movimento >= movimentos)
                break;
            for (const {peca, clipes, dx, dy} of partes)
                for (const [c, original] of visiveis(peca, clipes)) {
                    const [w, h] = medir(original, c), x = dx + c.x - Math.floor(w / 2), y = dy + c.y - Math.floor(h / 2);
                    if (vistos.has(c) || x >= alcance || y >= alcance || x + w <= -alcance || y + h <= -alcance)
                        continue;
                    vistos.add(c);
                    // O trabalho tem teto, como o de um gesto. Quem o esgota sem mostrar nada não aparece.
                    resto -= w * h;
                    if (resto < 0)
                        return false;
                    if (desenharClipes(peca, [c]).imagem)
                        return true;
                }
        }
    }
    return false;
}

// Um movimento de uma peça sozinha, para miniaturas.
export function desenharSozinha(peca, clipes) {
    somar({quadros: 0, pixels: 0, lado: 0}, [{peca, clipes, dx: 0, dy: 0}], () => 0);
    return desenharClipes(peca, clipes);
}

// Produz {imagem, origem, duracao, movimento, invertido}. O intervalo transparente conserva a duração
// e o movimento da base, com imagem e origem nulas.
export function* montar(personagem, acao, unidadeMs) {
    medirAcao(personagem, acao, unidadeMs);
    for (const {ms, movimento, invertido, partes} of planejar(personagem, acao, unidadeMs)) {
        const desenhos = [];
        for (const {peca, clipes, dx, dy} of partes) {
            const {imagem, origem} = desenharClipes(peca, clipes);
            if (imagem)
                desenhos.push({imagem, x: dx - origem[0], y: dy - origem[1]});
        }
        yield {...compor(desenhos), duracao: ms, movimento, invertido};
    }
}

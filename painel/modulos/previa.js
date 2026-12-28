// A prévia da tela redonda da placa: o que o personagem ocupa nela em cada momento, os avisos e os pixels de um quadro.
// Só cálculo. O lugar e a ampliação são os de tamanho.js, que a placa repete. onde é {decimos, x, y}, como nas escolhas.
import {LADO_DA_TELA, comecoDe, lugarNaTela, origemDe} from './tamanho.js';

// Os textos da tela inicial da 1.75C, em pixels dela, como [esquerda, topo, direita, base], sem o fim.
// Em cima, o Wi-Fi com a bateria e o estado, como “Ready”. Embaixo, as duas linhas da legenda. Medidos em 27/12/2026, em
// capturas da tela e em muse_ui.c.
export const TEXTOS = {alto: [[170, 22, 304, 34], [188, 40, 278, 62]], legenda: [[105, 376, 361, 412]]};

// Junta num desenho só tudo que os quadros de um momento mostram: {x, y, w, h, cheio}, com 1 onde há pixel.
export function silhueta(quadros) {
    // A mesma peça no mesmo lugar aparece em muitos quadros e só conta uma vez.
    const vistos = new Map();
    for (const {imagem, x, y} of quadros.flat()) {
        const lugares = vistos.get(imagem) ?? new Map();
        vistos.set(imagem, lugares.set(`${x} ${y}`, [x, y]));
    }
    const todos = [...vistos].flatMap(([imagem, lugares]) => [...lugares.values()].map(([x, y]) => ({imagem, x, y})));
    // Uma pose pode não ter imagem mesmo quando as outras do gesto têm.
    if (!todos.length)
        return {x: 0, y: 0, w: 0, h: 0, cheio: new Uint8Array()};
    const x = Math.min(...todos.map(d => d.x)), y = Math.min(...todos.map(d => d.y));
    const w = Math.max(...todos.map(d => d.x + d.imagem.w)) - x, h = Math.max(...todos.map(d => d.y + d.imagem.h)) - y;
    const cheio = new Uint8Array(w * h);
    for (const {imagem, x: dx, y: dy} of todos)
        for (let i = 0; i < imagem.w * imagem.h; i++)
            if (imagem.px[i * 4 + 3])
                cheio[(dy - y + Math.floor(i / imagem.w)) * w + dx - x + i % imagem.w] = 1;
    return {x, y, w, h, cheio};
}

// Que momentos ficam cortados e quais encostam nos textos: {cortado: [], alto: [], legenda: []}, com as chaves de silhuetas.
export function conferirTela(caixa, silhuetas, onde) {
    const {decimos} = onde, lugar = lugarNaTela(caixa, onde), [jx, jy] = lugar.janela, achados = {cortado: [], alto: [], legenda: []};
    const meio = (LADO_DA_TELA - 1) / 2, raio = LADO_DA_TELA / 2;
    for (const [momento, s] of Object.entries(silhuetas)) {
        const tem = {cortado: false, alto: false, legenda: false};
        for (let i = 0; i < s.cheio.length; i++) {
            if (!s.cheio[i])
                continue;
            // O quadrado que este pixel do personagem ocupa na tela, com o fim incluído.
            const px = s.x + i % s.w - jx, py = s.y + Math.floor(i / s.w) - jy;
            const x0 = lugar.x + comecoDe(px, decimos), x1 = lugar.x + comecoDe(px + 1, decimos) - 1, y0 = lugar.y + comecoDe(py, decimos), y1 = lugar.y + comecoDe(py + 1, decimos) - 1;
            tem.cortado ||= x0 < 0 || y0 < 0 || x1 >= LADO_DA_TELA || y1 >= LADO_DA_TELA ||
                Math.hypot(Math.max(Math.abs(x0 - meio), Math.abs(x1 - meio)), Math.max(Math.abs(y0 - meio), Math.abs(y1 - meio))) > raio;
            for (const [texto, lugares] of Object.entries(TEXTOS))
                tem[texto] ||= lugares.some(([a, b, c, d]) => x1 >= a && x0 < c && y1 >= b && y0 < d);
        }
        for (const [aviso, sim] of Object.entries(tem))
            if (sim)
                achados[aviso].push(momento);
    }
    return achados;
}

// Os pixels da tela inteira com um quadro {imagem, origem} do montador, sobre preto, em RGBA.
export function pintarTela(caixa, {imagem, origem}, onde) {
    const {decimos} = onde, {janela: [jx, jy], x, y, w, h} = lugarNaTela(caixa, onde), tela = new Uint8ClampedArray(LADO_DA_TELA ** 2 * 4);
    for (let i = 3; i < tela.length; i += 4)
        tela[i] = 255;
    if (!imagem)
        return tela;
    for (let d = 0; d < h; d++) {
        const linha = jy + origemDe(d, decimos) + origem[1];
        if (linha < 0 || linha >= imagem.h)
            continue;
        for (let c = 0; c < w; c++) {
            const coluna = jx + origemDe(c, decimos) + origem[0], de = (linha * imagem.w + coluna) * 4;
            if (coluna < 0 || coluna >= imagem.w || !imagem.px[de + 3])
                continue;
            const para = ((y + d) * LADO_DA_TELA + x + c) * 4;
            for (let k = 0; k < 3; k++)
                tela[para + k] = imagem.px[de + k] * imagem.px[de + 3] / 255;
        }
    }
    return tela;
}

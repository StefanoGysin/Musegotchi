// O tamanho do personagem na tela da placa: que pedaço dele aparece, em que lugar, e que pixel dele cobre cada pixel da tela.
// É a mesma conta de esp32/components/personagem/personagem_tamanho.c. Os testes dos dois lados abrem a mesma lista,
// esp32/tests/vectors/personagem/tamanhos.txt: mudou aqui, mude lá.
// Os tamanhos vêm em décimos inteiros, de 10 a 40. Uma caixa é [esquerda, topo, direita, base], relativa ao pé, sem o fim.

export const LADO_DA_TELA = 466;
export const MENOR = 10, MAIOR = 40;
// O quanto o personagem pode sair do centro, para cada lado. Com este limite sempre sobra um pedaço dele à vista.
export const DESVIO_MAXIMO = 200;

// O pixel do personagem que cobre o pixel d da imagem ampliada.
export const origemDe = (d, decimos) => Math.floor(d * 10 / decimos);
// O primeiro pixel da imagem ampliada coberto pelo pixel i do personagem.
export const comecoDe = (i, decimos) => Math.floor((i * decimos + 9) / 10);

// Num dos lados da tela: os pixels do personagem de a até antes de b aparecem, com o primeiro em inicio, sempre par, como a
// placa pede.
function encaixar(c0, c1, decimos, desvio) {
    // Centrado, com o que cabe na tela. Como no C, a metade é arredondada na direção do zero.
    const n = Math.min(c1 - c0, origemDe(LADO_DA_TELA, decimos));
    let a = Math.trunc((c0 + c1 - n) / 2), inicio = LADO_DA_TELA / 2 - Math.floor(comecoDe(n, decimos) / 2);
    inicio += desvio - (inicio & 1);
    if (inicio < 0) {
        // Saem os pixels que passaram da borda, inclusive o que ficou pela metade.
        const saem = origemDe(-inicio - 1, decimos) + 1;
        a += saem;
        inicio += comecoDe(saem, decimos);
    } else {
        // Do outro lado, aparece o que o corte escondia.
        const entram = Math.min(a - c0, origemDe(inicio, decimos));
        a -= entram;
        inicio -= comecoDe(entram, decimos);
    }
    inicio -= inicio & 1;
    return {a, b: Math.min(c1, a + origemDe(LADO_DA_TELA - inicio, decimos)), inicio};
}

// O personagem fica centrado pela caixa e sai do centro pelos desvios x e y, em pixels da tela. O que passar dela é cortado.
// Devolve {janela, x, y, w, h}: o pedaço da caixa que aparece, sem ampliar, e onde a imagem ampliada fica na tela.
export function lugarNaTela([x0, y0, x1, y1], {decimos, x = 0, y = 0}) {
    const h = encaixar(x0, x1, decimos, x), v = encaixar(y0, y1, decimos, y);
    return {janela: [h.a, v.a, h.b, v.b], x: h.inicio, y: v.inicio, w: comecoDe(h.b - h.a, decimos), h: comecoDe(v.b - v.a, decimos)};
}

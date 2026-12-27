// O tamanho do personagem na tela da placa: que pedaço dele aparece, em que lugar, e que pixel dele cobre cada pixel da tela.
// É a mesma conta de esp32/components/personagem/personagem_tamanho.c. Os testes dos dois lados abrem a mesma lista,
// esp32/tests/vectors/personagem/tamanhos.txt: mudou aqui, mude lá.
// Os tamanhos vêm em décimos inteiros, de 10 a 40. Uma caixa é [esquerda, topo, direita, base], relativa ao pé, sem o fim.

export const LADO_DA_TELA = 466;
export const MENOR = 10, MAIOR = 40;

// O pixel do personagem que cobre o pixel d da imagem ampliada.
export const origemDe = (d, decimos) => Math.floor(d * 10 / decimos);
// O primeiro pixel da imagem ampliada coberto pelo pixel i do personagem.
export const comecoDe = (i, decimos) => Math.floor((i * decimos + 9) / 10);

// O canto da imagem num dos lados da tela, sempre em posição par, como a placa pede.
function canto(imagem) {
    const c = LADO_DA_TELA / 2 - Math.floor(imagem / 2);
    return c - (c & 1);
}

// O personagem fica centrado pela caixa, e o que passar da tela é cortado dos dois lados.
// Devolve {janela, x, y, w, h}: o pedaço da caixa que aparece, sem ampliar, e onde a imagem ampliada fica na tela.
export function lugarNaTela([x0, y0, x1, y1], decimos) {
    const cabe = origemDe(LADO_DA_TELA, decimos), largura = Math.min(x1 - x0, cabe), altura = Math.min(y1 - y0, cabe);
    // Como no C, a metade é arredondada na direção do zero.
    const esquerda = Math.trunc((x0 + x1 - largura) / 2), topo = Math.trunc((y0 + y1 - altura) / 2);
    const w = comecoDe(largura, decimos), h = comecoDe(altura, decimos);
    return {janela: [esquerda, topo, esquerda + largura, topo + altura], x: canto(w), y: canto(h), w, h};
}

// A conta do tamanho. Tudo em inteiros: o tamanho vem em décimos, e cada pixel do personagem cobre um pedaço da tela que
// começa em pers_comeco. Nos tamanhos quebrados, uns cobrem um pixel a mais que os outros, sem mistura de cores.
#include "personagem_tamanho.h"

static int menor(int a, int b) { return a < b ? a : b; }

static uint16_t trocar_bytes(uint16_t v) { return (uint16_t)(v << 8 | v >> 8); }

// O que aparece num dos lados da tela: os pixels do personagem de a até antes de b, com o primeiro em inicio.
typedef struct {
    int a, b, inicio;
} trecho_t;

// c0 e c1 são o começo e o fim da caixa neste lado. O início fica em posição par: o painel só aceita janelas pares, e assim,
// no 2×, cada pixel dobrado cai inteiro nelas. Nos outros tamanhos a placa cresce a janela até a borda par e redesenha o
// vizinho igual.
static trecho_t encaixar(int c0, int c1, int decimos, int desvio, int tela)
{
    // Centrado, com o que cabe na tela.
    const int n = menor(c1 - c0, pers_origem(tela, decimos));
    trecho_t t = {.a = (c0 + c1 - n) / 2};
    t.inicio = tela / 2 - pers_comeco(n, decimos) / 2;
    t.inicio += desvio - (t.inicio & 1);
    if (t.inicio < 0) {
        // Saem os pixels que passaram da borda, inclusive o que ficou pela metade.
        const int saem = pers_origem(-t.inicio - 1, decimos) + 1;
        t.a += saem;
        t.inicio += pers_comeco(saem, decimos);
    } else {
        // Do outro lado, aparece o que o corte escondia.
        const int entram = menor(t.a - c0, pers_origem(t.inicio, decimos));
        t.a -= entram;
        t.inicio -= pers_comeco(entram, decimos);
    }
    t.inicio -= t.inicio & 1;
    t.b = menor(c1, t.a + pers_origem(tela - t.inicio, decimos));
    return t;
}

pers_lugar_t pers_lugar(const pers_caixa_t *caixa, int decimos, int desvio_x, int desvio_y, int tela_largura, int tela_altura)
{
    const trecho_t h = encaixar(caixa->x0, caixa->x1, decimos, desvio_x, tela_largura), v = encaixar(caixa->y0, caixa->y1, decimos, desvio_y, tela_altura);
    return (pers_lugar_t){
        .janela = {(int16_t)h.a, (int16_t)v.a, (int16_t)h.b, (int16_t)v.b},
        .x = (int16_t)h.inicio,
        .y = (int16_t)v.inicio,
        .largura = (int16_t)pers_comeco(h.b - h.a, decimos),
        .altura = (int16_t)pers_comeco(v.b - v.a, decimos),
    };
}

void pers_ampliar(uint16_t *destino, const uint16_t *linha, int x, int w, int decimos)
{
    int i = 0, s = pers_origem(x, decimos);
    if (decimos == 20) {
        if (x & 1 && w > 0) {
            destino[i++] = trocar_bytes(linha[s++]);
        }
        // Dois pixels por escrita, quando o destino está alinhado.
        for (; !((uintptr_t)&destino[i] & 3) && i + 1 < w; i += 2) {
            const uint32_t v = trocar_bytes(linha[s++]);
            *(uint32_t *)&destino[i] = v << 16 | v;
        }
    }
    for (; i < w; s++) {
        const uint16_t v = trocar_bytes(linha[s]);
        for (const int fim = menor(pers_comeco(s + 1, decimos) - x, w); i < fim; i++) {
            destino[i] = v;
        }
    }
}

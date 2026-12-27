// A conta do tamanho. Tudo em inteiros: o tamanho vem em décimos, e cada pixel do personagem cobre um pedaço da tela que
// começa em pers_comeco. Nos tamanhos quebrados, uns cobrem um pixel a mais que os outros, sem mistura de cores.
#include "personagem_tamanho.h"

static int menor(int a, int b) { return a < b ? a : b; }

static uint16_t trocar_bytes(uint16_t v) { return (uint16_t)(v << 8 | v >> 8); }

// O canto da imagem num dos lados da tela. Fica em posição par: o painel só aceita janelas pares, e assim, no 2×, cada pixel
// dobrado cai inteiro nelas. Nos outros tamanhos a placa cresce a janela até a borda par e redesenha o vizinho igual.
static int16_t canto(int tela, int imagem)
{
    const int c = tela / 2 - imagem / 2;
    return (int16_t)(c - (c & 1));
}

pers_lugar_t pers_lugar(const pers_caixa_t *caixa, int decimos, int tela_largura, int tela_altura)
{
    const int w = menor(caixa->x1 - caixa->x0, pers_origem(tela_largura, decimos)), h = menor(caixa->y1 - caixa->y0, pers_origem(tela_altura, decimos));
    const int x0 = (caixa->x0 + caixa->x1 - w) / 2, y0 = (caixa->y0 + caixa->y1 - h) / 2;
    const int largura = pers_comeco(w, decimos), altura = pers_comeco(h, decimos);
    return (pers_lugar_t){
        .janela = {(int16_t)x0, (int16_t)y0, (int16_t)(x0 + w), (int16_t)(y0 + h)},
        .x = canto(tela_largura, largura),
        .y = canto(tela_altura, altura),
        .largura = (int16_t)largura,
        .altura = (int16_t)altura,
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

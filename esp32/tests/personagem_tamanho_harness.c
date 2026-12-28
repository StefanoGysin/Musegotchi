// A conta do tamanho na tela contra a do painel, e a garantia do desenho: um pedaço redesenhado sai igual ao inteiro, em
// qualquer tamanho e posição, e o que mudou no personagem cai todo dentro da área que a placa manda redesenhar.
// Uso: harness <tamanhos.txt>
#include "personagem_tamanho.h"

#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define TELA 466

static uint16_t trocar(uint16_t v) { return (uint16_t)(v << 8 | v >> 8); }

// Uma linha em que cada pixel é o próprio número, para ver de onde veio cada um. Tem o tamanho exato, e o sanitizador
// acusa quem ler fora dela.
static uint16_t *linha_numerada(int n)
{
    uint16_t *linha = malloc((size_t)n * 2);
    assert(linha);
    for (int i = 0; i < n; i++) {
        linha[i] = trocar((uint16_t)i);
    }
    return linha;
}

static uint16_t *ampliar(const uint16_t *linha, int x, int w, int decimos)
{
    uint16_t *d = malloc((size_t)w * 2);
    assert(d);
    pers_ampliar(d, linha, x, w, decimos);
    return d;
}

static uint32_t crc_dos_pixels(int n, int ampliado, int decimos)
{
    uint16_t *linha = linha_numerada(n), *d = ampliar(linha, 0, ampliado, decimos);
    const uint32_t crc = pers_crc32(0, d, (size_t)ampliado * 2);
    for (int i = 0; i < ampliado; i++) {
        assert(d[i] == pers_origem(i, decimos));   // as linhas da tela usam esta conta, sem passar por pers_ampliar
    }
    free(d);
    free(linha);
    return crc;
}

static void conferir_com_o_painel(const char *caminho)
{
    FILE *f = fopen(caminho, "r");
    assert(f);
    int c[4], j[4], decimos, dx, dy, x, y, w, h, linhas = 0, centrados = 0;
    unsigned crc_w, crc_h;
    while (fscanf(f, "%d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %x %x", &c[0], &c[1], &c[2], &c[3], &decimos, &dx, &dy, &j[0], &j[1], &j[2],
                  &j[3], &x, &y, &w, &h, &crc_w, &crc_h) == 17) {
        const pers_caixa_t caixa = {(int16_t)c[0], (int16_t)c[1], (int16_t)c[2], (int16_t)c[3]};
        const pers_lugar_t l = pers_lugar(&caixa, decimos, dx, dy, TELA, TELA);
        if (l.janela.x0 != j[0] || l.janela.y0 != j[1] || l.janela.x1 != j[2] || l.janela.y1 != j[3] || l.x != x || l.y != y || l.largura != w ||
            l.altura != h) {
            printf("caixa %d %d %d %d em %d décimos, a %d %d do centro: o painel e a placa põem em lugares diferentes\n", c[0], c[1], c[2], c[3], decimos, dx,
                   dy);
            exit(1);
        }
        assert(x >= 0 && y >= 0 && x % 2 == 0 && y % 2 == 0 && x + w <= TELA && y + h <= TELA);
        assert(crc_dos_pixels(j[2] - j[0], w, decimos) == crc_w && crc_dos_pixels(j[3] - j[1], h, decimos) == crc_h);
        linhas++;
        centrados += !dx && !dy;
    }
    assert(feof(f) && centrados == 8 * (PERS_DECIMOS_MAXIMO - PERS_DECIMOS_MINIMO + 1) && linhas > 2 * centrados);
    fclose(f);
    printf("%d lugares iguais aos do painel\n", linhas);
}

// Em qualquer desvio aceito sobra personagem à vista, dentro da tela, e nada que caberia fica de fora.
static void conferir_desvios(void)
{
    static const pers_caixa_t caixas[] = {{0, 0, 1, 1}, {-42, -81, 42, 24}, {-72, -159, 74, 25}, {-300, -401, 201, 100}};
    for (size_t i = 0; i < sizeof(caixas) / sizeof(caixas[0]); i++) {
        const pers_caixa_t *c = &caixas[i];
        for (int decimos = PERS_DECIMOS_MINIMO; decimos <= PERS_DECIMOS_MAXIMO; decimos++) {
            for (int d = -PERS_DESVIO_MAXIMO; d <= PERS_DESVIO_MAXIMO; d++) {
                const pers_lugar_t l = pers_lugar(c, decimos, d, -d, TELA, TELA);
                const pers_caixa_t *j = &l.janela;
                assert(j->x0 < j->x1 && j->y0 < j->y1 && j->x0 >= c->x0 && j->y0 >= c->y0 && j->x1 <= c->x1 && j->y1 <= c->y1);
                assert(l.x >= 0 && l.y >= 0 && l.x % 2 == 0 && l.y % 2 == 0 && l.x + l.largura <= TELA && l.y + l.altura <= TELA);
                // Se a caixa continua de um lado, a imagem encosta na borda, a menos de um pixel do personagem e do ajuste par.
                const int folga = decimos / 10 + 2;
                assert((j->x0 == c->x0 || l.x <= folga) && (j->x1 == c->x1 || l.x + l.largura >= TELA - folga));
                assert((j->y0 == c->y0 || l.y <= folga) && (j->y1 == c->y1 || l.y + l.altura >= TELA - folga));
            }
        }
    }
}

static void conferir_pedacos(void)
{
    enum { N = 47 };
    uint16_t *linha = linha_numerada(N);
    for (int decimos = PERS_DECIMOS_MINIMO; decimos <= PERS_DECIMOS_MAXIMO; decimos++) {
        const int inteira = pers_comeco(N, decimos);
        uint16_t *tudo = ampliar(linha, 0, inteira, decimos);
        assert(tudo[0] == 0 && tudo[inteira - 1] == N - 1);
        for (int x = 0; x < inteira; x++) {
            for (int w = 1; x + w <= inteira; w += 1 + w / 9) {
                uint16_t *pedaco = ampliar(linha, x, w, decimos);
                assert(!memcmp(pedaco, tudo + x, (size_t)w * 2));
                free(pedaco);
            }
        }
        // O que mudou entre os pixels a e b do personagem ocupa exatamente de comeco(a) até antes de comeco(b).
        for (int a = 0; a < N; a++) {
            for (int b = a + 1; b <= N; b++) {
                for (int d = 0; d < inteira; d++) {
                    assert((tudo[d] >= a && tudo[d] < b) == (d >= pers_comeco(a, decimos) && d < pers_comeco(b, decimos)));
                }
            }
        }
        free(tudo);
    }
    free(linha);
}

int main(int argc, char **argv)
{
    assert(argc == 2);
    conferir_com_o_painel(argv[1]);
    conferir_desvios();
    conferir_pedacos();
    puts("PASSOU");
    return 0;
}

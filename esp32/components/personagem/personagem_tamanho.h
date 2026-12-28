// O tamanho do personagem na tela, em C puro: que pedaço dele aparece, em que lugar, e que pixel dele cobre cada pixel da
// tela. Não conhece o LVGL nem o arquivo. painel/modulos/tamanho.js faz a mesma conta para a prévia, e os testes dos dois
// lados abrem a mesma lista, esp32/tests/vectors/personagem/tamanhos.txt.
#pragma once

#include <stdint.h>

#include "personagem_formato.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    pers_caixa_t janela;       // o pedaço da caixa do personagem que cabe na tela, sem ampliar
    int16_t x, y;              // onde a imagem ampliada começa na tela
    int16_t largura, altura;   // o tamanho dela, ampliada
} pers_lugar_t;

// O personagem fica centrado pela caixa e sai do centro pelos desvios, em pixels da tela, de até PERS_DESVIO_MAXIMO. O que
// passar da tela é cortado. decimos é o tamanho vezes dez.
pers_lugar_t pers_lugar(const pers_caixa_t *caixa, int decimos, int desvio_x, int desvio_y, int tela_largura, int tela_altura);

// O pixel do personagem que cobre o pixel d da imagem ampliada. Só depende de d: um pedaço redesenhado sai igual ao inteiro.
static inline int pers_origem(int d, int decimos) { return d * 10 / decimos; }

// O primeiro pixel da imagem ampliada coberto pelo pixel i do personagem. Com i = largura, é o fim da imagem.
static inline int pers_comeco(int i, int decimos) { return (i * decimos + 9) / 10; }

// Amplia w pixels de uma linha de RGB565, a partir da coluna x da imagem ampliada, e troca os bytes para a ordem do painel.
void pers_ampliar(uint16_t *destino, const uint16_t *linha, int x, int w, int decimos);

#ifdef __cplusplus
}
#endif

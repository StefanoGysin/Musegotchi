// Leitor do arquivo de personagem (.mgp) em C puro: confere tudo antes de usar, monta um quadro e diz o que tocar.
// Não aloca, não conhece tela, flash nem relógio, e roda igual no computador. O formato está no README desta pasta.
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define PERS_CABECALHO 256
#define PERS_NOME 48         // com o zero do fim
#define PERS_PARTES 64       // peças por quadro, no máximo
#define PERS_DECIMOS_MINIMO 10
#define PERS_DECIMOS_MAXIMO 40
#define PERS_DESVIO_MAXIMO 200  // em pixels da tela, para cada lado do centro. Com ele, sempre sobra personagem à vista

// A ordem é a da tabela de momentos do arquivo. Um novo entra no fim.
typedef enum {
    PERS_PARADO,
    PERS_DESCANSO,
    PERS_OUVINDO,
    PERS_PENSANDO,
    PERS_RESPONDENDO,
    PERS_ERRO,
    PERS_DESLIGANDO,
    PERS_TOQUE,
    PERS_TOQUE_DUPLO,
    PERS_MOMENTOS,
} pers_momento_t;

typedef enum { PERS_REPETIR, PERS_UMA_VEZ, PERS_ULTIMO } pers_modo_t;

// Uma caixa relativa ao pé, que é o ponto (0, 0). O fim fica de fora.
typedef struct {
    int16_t x0, y0, x1, y1;
} pers_caixa_t;

// As linhas das tabelas, como estão no arquivo.
typedef struct {
    uint32_t cor;            // a primeira, em cores
    uint16_t n;
    uint16_t alfa_parcial;   // 1 se alguma cor não é opaca
} pers_paleta_t;

typedef struct {
    uint32_t inicio, bytes;  // nos pixels
    uint16_t largura, altura, paleta, reservado;
} pers_imagem_t;

typedef struct {
    uint32_t duracao_us, parte;
    uint16_t n, reservado;
} pers_quadro_t;

typedef struct {
    uint16_t imagem;
    uint16_t espelhada;
    int16_t x, y;            // o canto superior esquerdo, relativo ao pé
} pers_parte_t;

typedef struct {
    char nome[16];
    uint8_t direcao, modo;
    uint16_t n;
    uint32_t quadro;         // o primeiro
    uint16_t ciclo;          // quantos dos primeiros se repetem, no modo repetir
    uint16_t reservado;
} pers_gesto_t;

typedef struct {
    char nome[PERS_NOME];
    pers_caixa_t caixa;      // a do personagem. Um quadro pode ter peças fora dela, que não aparecem
    uint8_t decimos;         // o tamanho na tela vezes dez, de PERS_DECIMOS_MINIMO a PERS_DECIMOS_MAXIMO
    int16_t desvio_x, desvio_y;   // quanto sai do centro da tela, em pixels dela. Positivo é para a direita e para baixo
    uint16_t descanso_s;     // 0: nunca descansa
    uint32_t tamanho, crc;   // do arquivo inteiro e do corpo
    uint32_t paletas, cores, imagens, quadros, partes, gestos, momentos, pixels;
} pers_cabecalho_t;

typedef struct {
    pers_cabecalho_t cab;
    const pers_paleta_t *paletas;
    const uint32_t *cores;   // RGB565 embaixo e alfa em cima
    const pers_imagem_t *imagens;
    const pers_quadro_t *quadros;
    const pers_parte_t *partes;
    const pers_gesto_t *gestos;
    const uint8_t *momentos;
    const uint8_t *pixels;
} pers_t;

// CRC-32 do ZIP. Comece com 0 e passe o resultado para continuar.
uint32_t pers_crc32(uint32_t crc, const void *dados, size_t n);

// Confere só os PERS_CABECALHO bytes do começo. maximo é o espaço que o arquivo pode ocupar.
// Devolve NULL se serve, ou o motivo da recusa, em texto para o log.
const char *pers_ler_cabecalho(const void *bytes, uint32_t maximo, pers_cabecalho_t *cab);

// Confere o arquivo inteiro, alinhado a 4 bytes, e aponta p para dentro dele. NULL se serve, ou o motivo.
// Depois disso, nenhum índice do arquivo sai das tabelas e nenhum trecho sai da imagem.
const char *pers_abrir(const void *arquivo, size_t n, pers_t *p);

// O gesto de um momento e o jeito de tocar. Sem gesto para ele, vale o de parado, repetindo.
const pers_gesto_t *pers_gesto(const pers_t *p, pers_momento_t momento, pers_modo_t *modo);

// O quadro que vem depois do n-ésimo do gesto, ou -1 quando a sequência acaba ou para nele.
int pers_seguinte(const pers_gesto_t *gesto, pers_modo_t modo, int n);

pers_caixa_t pers_caixa_da_parte(const pers_t *p, const pers_parte_t *parte);

// Desenha as peças do quadro, na ordem, sobre o que já houver em tela, em RGB565. (pe_x, pe_y) é onde fica o pé nela.
// O que cai fora da tela é cortado.
void pers_montar(const pers_t *p, const pers_quadro_t *quadro, uint16_t *tela, int largura, int altura, int pe_x, int pe_y);

// Se duas faixas de endereços se cruzam.
bool pers_cruzam(uint32_t inicio_a, uint32_t bytes_a, uint32_t inicio_b, uint32_t bytes_b);

#ifdef __cplusplus
}
#endif

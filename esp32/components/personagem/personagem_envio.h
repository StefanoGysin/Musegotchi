// O envio de um personagem para a flash, em C puro: onde cabe, a ordem dos pedaços, o que apagar antes e quando desistir.
// Não conhece console, tela nem o ESP-IDF, e roda igual no computador. Quem chama dá as operações da flash e o relógio.
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "personagem_formato.h"

// Uma linha do console leva até 1.023 letras. Com o resto do comando, cabem 720 bytes em base64.
#define ENVIO_PEDACO 720
#define ENVIO_DESISTE_US 30000000    // sem notícia do computador por este tempo, o envio acaba

typedef struct {
    uint32_t inicio, bytes;
} envio_trecho_t;

// A faixa que guarda os personagens. Nada aqui apaga ou grava fora dela.
typedef struct {
    uint32_t inicio, bytes, bloco;
    bool (*apagar)(uint32_t onde, uint32_t bytes);
    bool (*gravar)(uint32_t onde, const void *dados, uint32_t bytes);
} envio_faixa_t;

typedef struct {
    bool aberto;
    uint32_t onde, tamanho;
    uint32_t recebido;               // quantos bytes do arquivo já estão na flash. O cabeçalho conta desde o começo
    uint32_t apagado;                // até onde a flash já foi apagada para ele
    int64_t ultimo_us;
} envio_t;

typedef enum {
    ENVIO_CERTO,
    ENVIO_SEM_ENVIO,                 // nenhum em andamento
    ENVIO_FORA_DE_ORDEM,             // falta um pedaço antes deste. recebido diz qual
    ENVIO_PEDACO_RUIM,               // passa do fim do arquivo ou não traz nada
    ENVIO_FLASH,                     // a flash recusou, e o envio acabou
} envio_resultado_t;

// O primeiro lugar onde bytes cabem, sem encostar nos ocupados, ou 0. Os ocupados podem vir em qualquer ordem.
uint32_t envio_lugar(const envio_faixa_t *f, const envio_trecho_t *ocupados, int n, uint32_t bytes);

// Quantos blocos estão livres e qual é a maior sequência deles.
void envio_espaco(const envio_faixa_t *f, const envio_trecho_t *ocupados, int n, uint32_t *livres, uint32_t *maior);

// Começa a receber o corpo de um arquivo. onde vem de envio_lugar.
void envio_comecar(envio_t *e, uint32_t onde, uint32_t tamanho, int64_t agora);

// Grava o pedaço que começa em pos. Um que já chegou é aceito sem gravar de novo.
envio_resultado_t envio_pedaco(envio_t *e, const envio_faixa_t *f, uint32_t pos, const void *dados, uint32_t n, int64_t agora);

bool envio_completo(const envio_t *e);
bool envio_venceu(const envio_t *e, int64_t agora);

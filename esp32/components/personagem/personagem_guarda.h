// A guarda dos personagens: a faixa de 16 a 32 MB da flash, por endereço, fora da tabela de partições.
// Só lê. Quem grava os arquivos é o computador. Também lembra, na nvs, qual personagem foi escolhido.
#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "personagem_formato.h"

#define GUARDA_INICIO 0x1000000u
#define GUARDA_BYTES 0x1000000u
#define GUARDA_BLOCO 0x10000u      // todo arquivo começa num bloco
#define GUARDA_ITENS 64

#define GUARDA_ROSTO (-1)          // o rosto do Muse, sem personagem
#define GUARDA_NENHUM (-2)

typedef struct {
    pers_cabecalho_t cab;
    uint32_t endereco;
    bool conferido;                // o CRC do conteúdo já bateu
    volatile bool serve;           // vira falso quando um defeito aparece
} guarda_item_t;

// Procura os personagens, sem ler o conteúdo deles. Devolve quantos achou, ou 0 se a faixa não puder ser usada.
int guarda_abrir(void);

int guarda_quantos(void);
const guarda_item_t *guarda_item(int i);

// Lê o arquivo inteiro para destino, com cab.tamanho bytes. NULL se leu, ou o motivo.
const char *guarda_ler(int i, void *destino);

// Tira de uso um arquivo com defeito e registra o motivo no log.
void guarda_recusar(int i, const char *motivo);

// Confere mais um pedaço dos arquivos que ainda não foram conferidos. Falso quando não falta nada.
bool guarda_conferir_mais(void);

// O personagem escolhido da última vez: o mesmo lugar e nome, ou o mesmo nome em outro lugar.
// GUARDA_ROSTO se a escolha foi o rosto do Muse, e GUARDA_NENHUM se não há escolha ou ela sumiu.
int guarda_escolhido(void);
void guarda_escolher(int i);

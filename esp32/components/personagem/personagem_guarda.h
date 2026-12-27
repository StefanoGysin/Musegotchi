// A guarda dos personagens: a faixa de 16 a 32 MB da flash, por endereço, fora da tabela de partições.
// Lê, reserva lugar, grava e retira, sempre dentro da faixa. Também lembra, na nvs, qual personagem foi escolhido.
//
// Cada personagem tem um item, com o mesmo número enquanto existir. Só a tarefa do personagem retira e confirma, e só a do
// cabo reserva. As outras leem por guarda_ver, que copia.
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
    bool ocupado;                  // o item existe, mesmo com defeito ou ainda chegando
    bool chegando;                 // reservado para um envio: o cabeçalho ainda não está na flash
    bool conferido;                // o CRC do conteúdo já bateu
    volatile bool serve;           // vira falso quando um defeito aparece
} guarda_item_t;

// Procura os personagens, sem ler o conteúdo deles. Falso se a faixa não puder ser usada.
bool guarda_abrir(void);
bool guarda_aberta(void);
// Se guarda_abrir já tentou, dando certo ou não.
bool guarda_pronta(void);

// Os itens ocupados, na ordem em que estão na flash. ordem tem GUARDA_ITENS lugares. Devolve quantos são.
int guarda_em_ordem(int *ordem);

// Copia o item. Falso se ele não existe mais.
bool guarda_ver(int i, guarda_item_t *copia);

// O item, sem copiar. Só na tarefa do personagem.
const guarda_item_t *guarda_item(int i);

// Lê o arquivo inteiro para destino, com cab.tamanho bytes. NULL se leu, ou o motivo.
const char *guarda_ler(int i, void *destino);

// Guarda lugar para um arquivo que vai chegar, com o cabeçalho dele já conferido. GUARDA_NENHUM se não há item ou espaço.
int guarda_reservar(const void *cabecalho, const pers_cabecalho_t *cab);

// Quantos blocos estão livres e a maior sequência deles.
void guarda_espaco(uint32_t *livres, uint32_t *maior);

// As duas operações da flash, recusadas fora da faixa.
bool guarda_apagar_flash(uint32_t onde, uint32_t bytes);
bool guarda_gravar_flash(uint32_t onde, const void *dados, uint32_t bytes);

// Grava o cabeçalho de um item que chegou inteiro. Só depois disso ele é um personagem.
bool guarda_confirmar(int i);

// Apaga o cabeçalho e libera o lugar. Um item que ainda estava chegando não tem o que apagar. Falso se a flash recusou.
bool guarda_retirar(int i);

// Tira de uso um arquivo com defeito e registra o motivo no log.
void guarda_recusar(int i, const char *motivo);

// Confere mais um pedaço dos arquivos que ainda não foram conferidos. Falso quando não falta nada.
bool guarda_conferir_mais(void);

// O personagem escolhido da última vez: o mesmo lugar e nome, ou o mesmo nome em outro lugar.
// GUARDA_ROSTO se a escolha foi o rosto do Muse, e GUARDA_NENHUM se não há escolha ou ela sumiu.
int guarda_escolhido(void);
// GUARDA_NENHUM apaga a escolha.
void guarda_escolher(int i);

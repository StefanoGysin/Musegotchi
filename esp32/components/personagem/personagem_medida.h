// Conta os quadros que chegam à tela no tempo e escreve no log, com o processador e a memória. Só com CONFIG_PERSONAGEM_MEDIR.
#pragma once

#include <stdint.h>

#include "lvgl.h"
#include "sdkconfig.h"

typedef enum {
    MEDIDA_NO_TEMPO,     // o último pixel saiu antes da hora do quadro seguinte
    MEDIDA_ATRASADO,
    MEDIDA_PULADO,       // não chegou a ser desenhado
    MEDIDA_DESTINOS,
} medida_destino_t;

#if CONFIG_PERSONAGEM_MEDIR
void medida_iniciar(lv_display_t *tela);
void medida_quadro(uint32_t duracao_us, medida_destino_t destino);
// O próximo desenho da tela mostra este quadro. Na tarefa do LVGL.
void medida_frente(int64_t devido, uint32_t duracao_us);
// O personagem passou a mostrar outro momento. NULL é nenhum.
void medida_momento(const char *gesto);
#else
static inline void medida_iniciar(lv_display_t *tela) { (void)tela; }
static inline void medida_quadro(uint32_t duracao_us, medida_destino_t destino) { (void)duracao_us, (void)destino; }
static inline void medida_frente(int64_t devido, uint32_t duracao_us) { (void)devido, (void)duracao_us; }
static inline void medida_momento(const char *gesto) { (void)gesto; }
#endif

// O personagem escolhido no lugar do rosto do Muse, na tela inicial: reage à conversa e ao toque, e segurar abre a lista.
// Sem personagem guardado, ou com o rosto do Muse escolhido, a tela fica como a Meta a fez.
#pragma once

#include <stdbool.h>

#include "lvgl.h"

// Uma vez, com a trava da tela, depois de criar a página do rosto. O resto acontece em segundo plano.
// legenda e resposta são os textos que passam por cima do personagem.
void personagem_iniciar(lv_display_t *tela, lv_obj_t *rosto, lv_obj_t *legenda, lv_obj_t *resposta);

// Se o personagem ocupa o lugar do rosto agora, e então o rosto não precisa ser calculado. Só na tarefa do LVGL.
bool personagem_no_lugar_do_rosto(void);

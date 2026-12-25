// A lista de personagens, por cima da página do rosto. Só na tarefa do LVGL.
#pragma once

#include <stdbool.h>

#include "lvgl.h"

// atual é o item marcado, ou GUARDA_ROSTO. ao_escolher recebe o item tocado, e não é chamado quando a pessoa volta.
void lista_abrir(lv_obj_t *pagina, int atual, void (*ao_escolher)(int item));
void lista_fechar(void);
bool lista_aberta(void);

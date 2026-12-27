// O personagem escolhido no lugar do rosto do Muse, na tela inicial: reage à conversa e ao toque, e segurar abre a lista.
// Sem personagem guardado, ou com o rosto do Muse escolhido, a tela fica como a Meta a fez.
#pragma once

#include <stdbool.h>

#include "lvgl.h"

#include "personagem_formato.h"

// Uma vez, com a trava da tela, depois de criar a página do rosto. O resto acontece em segundo plano.
// legenda e resposta são os textos que passam por cima do personagem.
void personagem_iniciar(lv_display_t *tela, lv_obj_t *rosto, lv_obj_t *legenda, lv_obj_t *resposta);

// Se o personagem ocupa o lugar do rosto agora, e então o rosto não precisa ser calculado. Só na tarefa do LVGL.
bool personagem_no_lugar_do_rosto(void);

// Os pedidos do cabo, um por vez e só da tarefa dele. Esperam terminar, e devolvem NULL ou o motivo da falha.
// instalar confere um item que acabou de chegar, grava o cabeçalho e o põe na tela. retirar mostra o seguinte, se era o da tela.
const char *personagem_mostrar(int item);
const char *personagem_instalar(int item);
const char *personagem_retirar(int item);

// O item na tela, ou GUARDA_ROSTO.
int personagem_na_tela(void);

// Se, no lugar do que está na tela, ele deixa livre a memória de que a conversa precisa.
bool personagem_cabe(const pers_cabecalho_t *cab);

// O aviso de um envio em andamento. Negativo o esconde.
void personagem_avisar_envio(int por_cento, bool pausa);

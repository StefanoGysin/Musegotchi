// Os comandos do painel pelo console da USB: listar, receber, mostrar e apagar personagens. O protocolo está no README.
#pragma once

#include <stdbool.h>

// Uma vez, por personagem_iniciar.
void cabo_iniciar(void);

// Uma linha do console, sem o ">". Verdadeiro se era daqui. Só o leitor da USB chama: pelo Bluetooth estes comandos não existem.
// Não espera a flash: a resposta sai de outra tarefa.
bool personagem_cabo(const char *linha);

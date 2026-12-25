// A flash só muda aqui dentro da faixa e dentro do lugar do próprio envio. O cabeçalho não passa por aqui: ele é gravado
// depois, por quem conferiu o arquivo inteiro, e sem ele o que foi recebido não é um personagem.
#include "personagem_envio.h"

#include <string.h>

static uint32_t blocos(const envio_faixa_t *f, uint32_t bytes)
{
    return bytes / f->bloco + (bytes % f->bloco != 0);
}

// Se o bloco está livre. Um ocupado leva o bloco inteiro em que termina.
static bool livre(const envio_faixa_t *f, const envio_trecho_t *ocupados, int n, uint32_t bloco)
{
    const uint32_t onde = f->inicio + bloco * f->bloco;
    for (int i = 0; i < n; i++) {
        if (pers_cruzam(onde, f->bloco, ocupados[i].inicio, blocos(f, ocupados[i].bytes) * f->bloco)) {
            return false;
        }
    }
    return true;
}

uint32_t envio_lugar(const envio_faixa_t *f, const envio_trecho_t *ocupados, int n, uint32_t bytes)
{
    const uint32_t todos = f->bytes / f->bloco, precisa = blocos(f, bytes);
    for (uint32_t b = 0, seguidos = 0; precisa && b < todos; b++) {
        seguidos = livre(f, ocupados, n, b) ? seguidos + 1 : 0;
        if (seguidos == precisa) {
            return f->inicio + (b + 1 - precisa) * f->bloco;
        }
    }
    return 0;
}

void envio_espaco(const envio_faixa_t *f, const envio_trecho_t *ocupados, int n, uint32_t *livres, uint32_t *maior)
{
    *livres = *maior = 0;
    for (uint32_t b = 0, seguidos = 0; b < f->bytes / f->bloco; b++) {
        const bool este = livre(f, ocupados, n, b);
        seguidos = este ? seguidos + 1 : 0;
        *livres += este;
        *maior = seguidos > *maior ? seguidos : *maior;
    }
}

void envio_comecar(envio_t *e, uint32_t onde, uint32_t tamanho, int64_t agora)
{
    *e = (envio_t){.aberto = true, .onde = onde, .tamanho = tamanho, .recebido = PERS_CABECALHO, .apagado = 0, .ultimo_us = agora};
}

envio_resultado_t envio_pedaco(envio_t *e, const envio_faixa_t *f, uint32_t pos, const void *dados, uint32_t n, int64_t agora)
{
    if (!e->aberto) {
        return ENVIO_SEM_ENVIO;
    }
    e->ultimo_us = agora;
    if (!n || n > ENVIO_PEDACO || pos < PERS_CABECALHO || pos > e->tamanho || n > e->tamanho - pos) {
        return ENVIO_PEDACO_RUIM;
    }
    if (pos > e->recebido) {
        return ENVIO_FORA_DE_ORDEM;
    }
    if (pos + n <= e->recebido) {
        return ENVIO_CERTO;
    }
    if (pos < e->recebido) {
        return ENVIO_FORA_DE_ORDEM;   // metade repetida: o computador recomeça de recebido
    }
    // Cada bloco é apagado quando o primeiro byte dele chega. Assim nenhuma espera é longa.
    while (e->apagado < pos + n) {
        const uint32_t onde = e->onde + e->apagado;
        if (onde < f->inicio || onde - f->inicio > f->bytes - f->bloco || !f->apagar(onde, f->bloco)) {
            e->aberto = false;
            return ENVIO_FLASH;
        }
        e->apagado += f->bloco;
    }
    if (!f->gravar(e->onde + pos, dados, n)) {
        e->aberto = false;
        return ENVIO_FLASH;
    }
    e->recebido = pos + n;
    return ENVIO_CERTO;
}

bool envio_completo(const envio_t *e)
{
    return e->aberto && e->recebido == e->tamanho;
}

bool envio_venceu(const envio_t *e, int64_t agora)
{
    return e->aberto && agora - e->ultimo_us > ENVIO_DESISTE_US;
}

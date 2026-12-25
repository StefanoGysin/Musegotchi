// O envio de um personagem contra uma flash de mentira, que só zera bits ao gravar e só os volta a 1 ao apagar.
// Cobre pedaços repetidos, pulados e errados, a queda no meio, a faixa cheia e a desistência. O que não é do envio não muda.
#include "personagem_envio.h"

#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define INICIO 0x1000000u
#define BLOCO 0x10000u
#define BLOCOS 8u
#define BYTES (BLOCO * BLOCOS)

static uint8_t flash[BYTES], antes[BYTES];
static int gravacoes, apagadas, falhar_em = -1, operacoes;

static bool apagar(uint32_t onde, uint32_t bytes)
{
    assert(onde >= INICIO && onde % BLOCO == 0 && bytes == BLOCO && onde - INICIO + bytes <= BYTES);
    if (operacoes++ == falhar_em) {
        return false;
    }
    memset(flash + onde - INICIO, 0xFF, bytes);
    apagadas++;
    return true;
}

static bool gravar(uint32_t onde, const void *dados, uint32_t bytes)
{
    assert(onde >= INICIO && onde - INICIO + bytes <= BYTES);
    if (operacoes++ == falhar_em) {
        return false;
    }
    for (uint32_t i = 0; i < bytes; i++) {
        flash[onde - INICIO + i] &= ((const uint8_t *)dados)[i];
    }
    gravacoes++;
    return true;
}

static const envio_faixa_t FAIXA = {INICIO, BYTES, BLOCO, apagar, gravar};

static uint8_t *arquivo(uint32_t n)
{
    uint8_t *b = malloc(n);
    assert(b);
    for (uint32_t i = 0; i < n; i++) {
        b[i] = (uint8_t)(i * 31 + i / 251);
    }
    return b;
}

static void sujar(void)
{
    for (uint32_t i = 0; i < BYTES; i++) {
        flash[i] = (uint8_t)(i * 7 + 3);
    }
    memcpy(antes, flash, BYTES);
}

static envio_resultado_t mandar(envio_t *e, const uint8_t *a, uint32_t pos, int64_t agora)
{
    const uint32_t n = e->tamanho - pos < ENVIO_PEDACO ? e->tamanho - pos : ENVIO_PEDACO;
    return envio_pedaco(e, &FAIXA, pos, a + pos, n, agora);
}

// Só o corpo do arquivo entrou, e fora dos blocos dele nada mudou.
static void conferir(const envio_t *e, const uint8_t *a)
{
    const uint32_t de = e->onde - INICIO, ate = de + (e->tamanho + BLOCO - 1) / BLOCO * BLOCO;
    assert(!memcmp(flash + de + PERS_CABECALHO, a + PERS_CABECALHO, e->tamanho - PERS_CABECALHO));
    for (uint32_t i = 0; i < PERS_CABECALHO; i++) {
        assert(flash[de + i] == 0xFF);
    }
    assert(!memcmp(flash, antes, de) && !memcmp(flash + ate, antes + ate, BYTES - ate));
}

static void inteiro(uint32_t tamanho)
{
    uint8_t *a = arquivo(tamanho);
    envio_t e;
    sujar();
    gravacoes = apagadas = 0;
    envio_comecar(&e, INICIO + 2 * BLOCO, tamanho, 0);
    while (!envio_completo(&e)) {
        const uint32_t pos = e.recebido;
        assert(mandar(&e, a, pos, 1) == ENVIO_CERTO);
        const int g = gravacoes;
        assert(mandar(&e, a, pos, 2) == ENVIO_CERTO && gravacoes == g);   // o mesmo de novo não grava
    }
    assert(apagadas == (int)((tamanho + BLOCO - 1) / BLOCO));
    conferir(&e, a);
    free(a);
}

static void fora_de_ordem(void)
{
    const uint32_t tamanho = BLOCO + 5000;
    uint8_t *a = arquivo(tamanho);
    envio_t e = {0};
    sujar();
    assert(mandar(&(envio_t){.tamanho = tamanho}, a, PERS_CABECALHO, 0) == ENVIO_SEM_ENVIO);
    assert(!memcmp(flash, antes, BYTES));
    envio_comecar(&e, INICIO, tamanho, 0);
    assert(mandar(&e, a, PERS_CABECALHO + ENVIO_PEDACO, 0) == ENVIO_FORA_DE_ORDEM && e.recebido == PERS_CABECALHO);
    assert(envio_pedaco(&e, &FAIXA, 0, a, 10, 0) == ENVIO_PEDACO_RUIM);                                // o cabeçalho não vem assim
    assert(envio_pedaco(&e, &FAIXA, PERS_CABECALHO, a, 0, 0) == ENVIO_PEDACO_RUIM);
    assert(envio_pedaco(&e, &FAIXA, PERS_CABECALHO, a, ENVIO_PEDACO + 1, 0) == ENVIO_PEDACO_RUIM);
    assert(envio_pedaco(&e, &FAIXA, tamanho - 5, a, 6, 0) == ENVIO_PEDACO_RUIM);
    assert(envio_pedaco(&e, &FAIXA, tamanho, a, 1, 0) == ENVIO_PEDACO_RUIM);
    assert(envio_pedaco(&e, &FAIXA, 0xFFFFFFFFu, a, 2, 0) == ENVIO_PEDACO_RUIM);
    assert(!memcmp(flash, antes, BYTES));
    assert(mandar(&e, a, PERS_CABECALHO, 0) == ENVIO_CERTO);
    assert(mandar(&e, a, PERS_CABECALHO + 100, 0) == ENVIO_FORA_DE_ORDEM);                             // metade repetida
    while (!envio_completo(&e)) {
        assert(mandar(&e, a, e.recebido, 0) == ENVIO_CERTO);
    }
    conferir(&e, a);
    free(a);
}

// A energia ou a flash falha em cada operação: nunca sobra cabeçalho, e os vizinhos ficam como estavam.
static void queda(void)
{
    const uint32_t tamanho = 2 * BLOCO + 900;
    uint8_t *a = arquivo(tamanho);
    int casos = 0;
    for (falhar_em = 0;; falhar_em++, casos++) {
        envio_t e;
        envio_resultado_t r = ENVIO_CERTO;
        sujar();
        operacoes = 0;
        envio_comecar(&e, INICIO + BLOCO, tamanho, 0);
        while (r == ENVIO_CERTO && !envio_completo(&e)) {
            r = mandar(&e, a, e.recebido, 0);
        }
        assert(!memcmp(flash, antes, BLOCO) && !memcmp(flash + 4 * BLOCO, antes + 4 * BLOCO, BYTES - 4 * BLOCO));
        if (r == ENVIO_CERTO) {
            break;
        }
        assert(r == ENVIO_FLASH && !e.aberto && mandar(&e, a, e.recebido, 0) == ENVIO_SEM_ENVIO);
        assert(falhar_em == 0 || flash[BLOCO] == 0xFF);
    }
    falhar_em = -1;
    assert(casos > 100);
    // Depois da queda, o mesmo lugar recebe de novo.
    envio_t e;
    envio_comecar(&e, INICIO + BLOCO, tamanho, 0);
    while (!envio_completo(&e)) {
        assert(mandar(&e, a, e.recebido, 0) == ENVIO_CERTO);
    }
    conferir(&e, a);
    free(a);
}

static void fora_da_faixa(void)
{
    uint8_t *a = arquivo(3 * BLOCO);
    const uint32_t ruins[] = {0, 0x20000, INICIO - BLOCO, INICIO + BYTES, 0xFFFF0000u};
    for (size_t i = 0; i < sizeof(ruins) / sizeof(*ruins); i++) {
        envio_t e;
        sujar();
        envio_comecar(&e, ruins[i], 3 * BLOCO, 0);
        assert(mandar(&e, a, PERS_CABECALHO, 0) == ENVIO_FLASH && !e.aberto && !memcmp(flash, antes, BYTES));
    }
    free(a);
}

static void lugares(void)
{
    uint32_t livres, maior;
    assert(envio_lugar(&FAIXA, NULL, 0, 1) == INICIO && envio_lugar(&FAIXA, NULL, 0, BYTES) == INICIO);
    assert(!envio_lugar(&FAIXA, NULL, 0, BYTES + 1) && !envio_lugar(&FAIXA, NULL, 0, 0) && !envio_lugar(&FAIXA, NULL, 0, 0xFFFFFFFFu));
    // Ocupados: bloco 5, blocos 0 e 1 (o segundo só por um byte) e bloco 3. Livres: 2, 4, 6 e 7.
    const envio_trecho_t o[] = {{INICIO + 5 * BLOCO, 10}, {INICIO, BLOCO + 1}, {INICIO + 3 * BLOCO, BLOCO}};
    assert(envio_lugar(&FAIXA, o, 3, BLOCO) == INICIO + 2 * BLOCO);
    assert(envio_lugar(&FAIXA, o, 3, BLOCO + 1) == INICIO + 6 * BLOCO);
    assert(!envio_lugar(&FAIXA, o, 3, 2 * BLOCO + 1));
    envio_espaco(&FAIXA, o, 3, &livres, &maior);
    assert(livres == 4 && maior == 2);
    const envio_trecho_t cheia = {INICIO, BYTES};
    envio_espaco(&FAIXA, &cheia, 1, &livres, &maior);
    assert(!livres && !maior && !envio_lugar(&FAIXA, &cheia, 1, 1));
}

static void desistencia(void)
{
    uint8_t *a = arquivo(5000);
    envio_t e;
    envio_comecar(&e, INICIO, 5000, 100);
    assert(!envio_venceu(&e, 100 + ENVIO_DESISTE_US) && envio_venceu(&e, 101 + ENVIO_DESISTE_US));
    assert(mandar(&e, a, PERS_CABECALHO, 1000) == ENVIO_CERTO && !envio_venceu(&e, 101 + ENVIO_DESISTE_US));
    assert(!envio_venceu(&(envio_t){0}, INT64_MAX));
    free(a);
}

int main(void)
{
    inteiro(PERS_CABECALHO + 1);
    inteiro(BLOCO);
    inteiro(BLOCO + 1);
    inteiro(6 * BLOCO);
    fora_de_ordem();
    queda();
    fora_da_faixa();
    lugares();
    desistencia();
    puts("PASSOU");
    return 0;
}

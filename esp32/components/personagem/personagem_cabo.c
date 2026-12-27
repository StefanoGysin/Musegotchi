// Entende as linhas do painel e responde. O leitor do console só copia o pedido, e a tarefa daqui, de prioridade baixa, grava
// e apaga. Medido em 25/12/2026 na 1.75C: apagar um bloco leva 0,11 s e gravar um pedaço, 1,5 ms, sem parar nenhum dos núcleos.
//
// Com o Muse fora do repouso, nada é gravado nem apagado: a resposta é "pausa", e o painel repete o pedido até passar.
#include "personagem_cabo.h"

#include <stdarg.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_app_desc.h"
#include "esp_attr.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/task.h"
#include "mbedtls/base64.h"

#include "muse_console.h"
#include "muse_state.h"
#include "muse_voice.h"
#include "personagem.h"
#include "personagem_envio.h"
#include "personagem_guarda.h"

#define PROTOCOLO 1
#define OLHAR_MS 1000                // com um envio aberto, de quanto em quanto tempo ver se o computador sumiu

static const char *TAG = "personagem";

typedef enum { LISTA, COMECAR, PEDACO, TERMINAR, CANCELAR, MOSTRAR, APAGAR, COMANDOS } comando_t;
static const char *const NOMES[COMANDOS] = {"lista", "comecar", "pedaco", "terminar", "cancelar", "mostrar", "apagar"};

/* Do leitor do console para a tarefa, um por vez. */
static struct {
    uint32_t numero;                 // o do painel, que volta na resposta
    comando_t comando;
    uint32_t valor, crc;
    size_t n;
    bool inteiro;                    // os dados vieram num texto válido
    uint8_t dados[ENVIO_PEDACO];     // na memória interna: da PSRAM, a gravação leva quase o dobro
} s_pedido;
static atomic_bool s_cheio;
static TaskHandle_t s_tarefa;

/* Da tarefa. */
static const envio_faixa_t FAIXA = {GUARDA_INICIO, GUARDA_BYTES, GUARDA_BLOCO, guarda_apagar_flash, guarda_gravar_flash};
static envio_t s_envio;
static int s_item = GUARDA_NENHUM;   // o que está chegando

// Cada linha sai de uma vez, para o log não entrar no meio dela. A quebra antes a separa de uma linha do log pela metade.
static void escrever(uint32_t numero, const char *formato, va_list valores)
{
    char s[240];
    int n = snprintf(s, sizeof(s), "\n@pers %u ", (unsigned)numero);
    n += vsnprintf(s + n, sizeof(s) - n - 1, formato, valores);
    n = n < (int)sizeof(s) - 1 ? n : (int)sizeof(s) - 2;
    s[n++] = '\n';
    for (int vez = 0; vez < 3 && !muse_console_write(s, n); vez++) {
    }
}

// A resposta da tarefa. A vez passa ao pedido seguinte antes de ela sair, porque ele pode chegar logo depois.
static void responder(uint32_t numero, const char *formato, ...) __attribute__((format(printf, 2, 3)));
static void responder(uint32_t numero, const char *formato, ...)
{
    va_list valores;
    atomic_store(&s_cheio, false);
    va_start(valores, formato);
    escrever(numero, formato, valores);
    va_end(valores);
}

// A do leitor do console, que não passou o pedido adiante.
static void recusar(uint32_t numero, const char *formato, ...) __attribute__((format(printf, 2, 3)));
static void recusar(uint32_t numero, const char *formato, ...)
{
    va_list valores;
    va_start(valores, formato);
    escrever(numero, formato, valores);
    va_end(valores);
}

static bool em_repouso(void)
{
    return muse_state_mode(NULL) == MUSE_MODE_IDLE && !muse_voice_in_call();
}

static void acordar_a_tela(void)
{
    muse_state_poke();
    muse_state_set_asleep(false);
    muse_state_nudge();
}

// O número do item que começa em onde, ou GUARDA_NENHUM. O que ainda está chegando não conta.
static int item_em(uint32_t onde, guarda_item_t *g)
{
    int ordem[GUARDA_ITENS];
    for (int n = guarda_em_ordem(ordem); n; n--) {
        if (guarda_ver(ordem[n - 1], g) && !g->chegando && g->endereco == onde) {
            return ordem[n - 1];
        }
    }
    return GUARDA_NENHUM;
}

// Outro item com o mesmo nome de i, ou GUARDA_NENHUM.
static int de_mesmo_nome(const char *nome, int i)
{
    int ordem[GUARDA_ITENS];
    guarda_item_t g;
    for (int n = guarda_em_ordem(ordem); n; n--) {
        if (ordem[n - 1] != i && guarda_ver(ordem[n - 1], &g) && !g.chegando && !strncmp(g.cab.nome, nome, PERS_NOME)) {
            return ordem[n - 1];
        }
    }
    return GUARDA_NENHUM;
}

// Encerra o envio. O que ele gravou fica sem cabeçalho, e o lugar volta a ser livre.
static void largar(void)
{
    if (s_item >= 0) {
        personagem_retirar(s_item);
        s_item = GUARDA_NENHUM;
    }
    s_envio.aberto = false;
    personagem_avisar_envio(-1, false);
}

static void avisar(bool pausa)
{
    personagem_avisar_envio((int)((uint64_t)s_envio.recebido * 100 / s_envio.tamanho), pausa);
}

static void listar(uint32_t numero)
{
    int ordem[GUARDA_ITENS];
    guarda_item_t g;
    uint32_t livres, maior, tela = 0;
    const int n = guarda_em_ordem(ordem), atual = personagem_na_tela();
    guarda_espaco(&livres, &maior);
    if (atual >= 0 && guarda_ver(atual, &g)) {
        tela = g.endereco;
    }
    const int quantos = n - (s_item >= 0);
    responder(numero, "{\"protocolo\":%d,\"firmware\":\"%.31s\",\"bloco\":%u,\"blocos\":%u,\"livres\":%u,\"maior\":%u,\"tela\":%u,\"quantos\":%d}", PROTOCOLO,
              esp_app_get_description()->version, (unsigned)GUARDA_BLOCO, (unsigned)(GUARDA_BYTES / GUARDA_BLOCO), (unsigned)livres, (unsigned)maior,
              (unsigned)tela, quantos);
    for (int k = 0, i = 0; k < n; k++) {
        if (ordem[k] == s_item || !guarda_ver(ordem[k], &g)) {
            continue;
        }
        unsigned char nome[4 * PERS_NOME / 3 + 5];
        size_t tamanho = 0;
        mbedtls_base64_encode(nome, sizeof(nome), &tamanho, (const unsigned char *)g.cab.nome, strnlen(g.cab.nome, PERS_NOME));
        responder(numero, "{\"i\":%d,\"onde\":%u,\"bytes\":%u,\"serve\":%s,\"nome\":\"%.*s\"}", i++, (unsigned)g.endereco, (unsigned)g.cab.tamanho,
                  g.serve ? "true" : "false", (int)tamanho, nome);
    }
}

static void comecar(uint32_t numero, bool substituir)
{
    pers_cabecalho_t cab;
    largar();
    const char *motivo = s_pedido.inteiro && s_pedido.n == PERS_CABECALHO ? pers_ler_cabecalho(s_pedido.dados, GUARDA_BYTES, &cab) : "cabeçalho incompleto";
    if (motivo) {
        responder(numero, "{\"erro\":\"recusado\",\"motivo\":\"%s\"}", motivo);
    } else if (!substituir && de_mesmo_nome(cab.nome, GUARDA_NENHUM) >= 0) {
        responder(numero, "{\"erro\":\"existe\"}");
    } else if (!personagem_cabe(&cab)) {
        responder(numero, "{\"erro\":\"grande\"}");
    } else if ((s_item = guarda_reservar(s_pedido.dados, &cab)) < 0) {
        uint32_t livres, maior;
        guarda_espaco(&livres, &maior);
        responder(numero, "{\"erro\":\"espaco\",\"livres\":%u,\"maior\":%u}", (unsigned)livres, (unsigned)maior);
    } else {
        guarda_item_t g;
        guarda_ver(s_item, &g);
        envio_comecar(&s_envio, g.endereco, cab.tamanho, esp_timer_get_time());
        ESP_LOGI(TAG, "recebendo “%s” em 0x%x, com %u bytes", cab.nome, (unsigned)g.endereco, (unsigned)cab.tamanho);
        acordar_a_tela();
        avisar(false);
        responder(numero, "{\"onde\":%u,\"recebido\":%u}", (unsigned)s_envio.onde, (unsigned)s_envio.recebido);
    }
}

static void receber(uint32_t numero, uint32_t pos)
{
    if (s_envio.aberto && (!s_pedido.inteiro || pers_crc32(0, s_pedido.dados, s_pedido.n) != s_pedido.crc)) {
        s_envio.ultimo_us = esp_timer_get_time();
        responder(numero, "{\"erro\":\"pedaco\",\"recebido\":%u}", (unsigned)s_envio.recebido);
        return;
    }
    const envio_resultado_t r = envio_pedaco(&s_envio, &FAIXA, pos, s_pedido.dados, s_pedido.n, esp_timer_get_time());
    switch (r) {
    case ENVIO_CERTO:
        avisar(false);
        responder(numero, "{\"recebido\":%u}", (unsigned)s_envio.recebido);
        break;
    case ENVIO_SEM_ENVIO:
        responder(numero, "{\"erro\":\"sem_envio\"}");
        break;
    case ENVIO_FLASH:
        largar();
        responder(numero, "{\"erro\":\"flash\"}");
        break;
    default:
        responder(numero, "{\"erro\":\"%s\",\"recebido\":%u}", r == ENVIO_FORA_DE_ORDEM ? "ordem" : "pedaco", (unsigned)s_envio.recebido);
        break;
    }
}

static void terminar(uint32_t numero, uint32_t onde)
{
    guarda_item_t g;
    if (!s_envio.aberto) {
        // A resposta de antes pode ter se perdido no cabo.
        const int i = item_em(onde, &g);
        responder(numero, i >= 0 && i == personagem_na_tela() ? "{\"onde\":%u}" : "{\"erro\":\"sem_envio\",\"onde\":%u}", (unsigned)onde);
        return;
    }
    if (!envio_completo(&s_envio)) {
        responder(numero, "{\"erro\":\"ordem\",\"recebido\":%u}", (unsigned)s_envio.recebido);
        return;
    }
    acordar_a_tela();
    const char *motivo = personagem_instalar(s_item);
    if (motivo) {
        largar();
        responder(numero, "{\"erro\":\"recusado\",\"motivo\":\"%s\"}", motivo);
        return;
    }
    // Só agora o antigo sai. Se a energia cair antes, ficam os dois, inteiros.
    guarda_ver(s_item, &g);
    for (int velho; (velho = de_mesmo_nome(g.cab.nome, s_item)) >= 0 && !personagem_retirar(velho);) {
    }
    s_item = GUARDA_NENHUM;
    s_envio.aberto = false;
    personagem_avisar_envio(-1, false);
    responder(numero, "{\"onde\":%u}", (unsigned)g.endereco);
}

static void mostrar_ou_apagar(uint32_t numero, comando_t comando, uint32_t onde)
{
    guarda_item_t g;
    const int i = item_em(onde, &g);
    if (i < 0) {
        responder(numero, "{\"erro\":\"nao_achei\"}");
        return;
    }
    if (comando == MOSTRAR) {
        acordar_a_tela();
    }
    const char *motivo = comando == MOSTRAR ? personagem_mostrar(i) : personagem_retirar(i);
    if (motivo) {
        responder(numero, "{\"erro\":\"recusado\",\"motivo\":\"%s\"}", motivo);
    } else {
        responder(numero, "{\"onde\":%u}", (unsigned)onde);
    }
}

// Todo caminho responde, e só depois da resposta s_pedido pode mudar.
static void atender(void)
{
    const uint32_t numero = s_pedido.numero, valor = s_pedido.valor;
    const comando_t comando = s_pedido.comando;
    if (!guarda_aberta()) {
        // Logo depois de ligar, a guarda ainda não foi lida: o painel insiste.
        responder(numero, guarda_pronta() ? "{\"erro\":\"guarda\"}" : "{\"erro\":\"ocupada\"}");
        return;
    }
    if (comando != LISTA && comando != CANCELAR && !em_repouso()) {
        if (s_envio.aberto) {
            s_envio.ultimo_us = esp_timer_get_time();
            avisar(true);
        }
        responder(numero, "{\"pausa\":true}");
        return;
    }
    switch (comando) {
    case LISTA:
        listar(numero);
        break;
    case COMECAR:
        comecar(numero, valor);
        break;
    case PEDACO:
        receber(numero, valor);
        break;
    case TERMINAR:
        terminar(numero, valor);
        break;
    case CANCELAR:
        largar();
        responder(numero, "{}");
        break;
    default:
        mostrar_ou_apagar(numero, comando, valor);
        break;
    }
}

static void tarefa(void *arg)
{
    (void)arg;
    for (;;) {
        ulTaskNotifyTake(pdTRUE, s_envio.aberto ? pdMS_TO_TICKS(OLHAR_MS) : portMAX_DELAY);
        if (atomic_load(&s_cheio)) {
            atender();
        } else if (envio_venceu(&s_envio, esp_timer_get_time())) {
            ESP_LOGW(TAG, "o computador sumiu no meio do envio: desisti dele");
            largar();
        }
    }
}

// Os dados vêm em base64, com oito letras trocadas. Fora de um comando, o console da Meta trata "a", "d", "m", "p", "s", "u", "w"
// e "z" como teclas, e "d" abre o microfone. Se o começo de uma linha se perder, o resto dela não pode apertar nada.
static bool decodificar(const char *texto)
{
    static const char TROCADAS[] = "!#$%&*-.", LETRAS[] = "admpsuwz";
    static EXT_RAM_BSS_ATTR char s[4 * ENVIO_PEDACO / 3 + 1];
    const size_t n = strlen(texto);
    if (n >= sizeof(s)) {
        return false;
    }
    for (size_t i = 0; i < n; i++) {
        const char *t = strchr(TROCADAS, texto[i]);
        s[i] = t ? LETRAS[t - TROCADAS] : texto[i];
    }
    return !mbedtls_base64_decode(s_pedido.dados, sizeof(s_pedido.dados), &s_pedido.n, (const unsigned char *)s, n);
}

// "pers <número> <comando> [valor] [crc] [dados]"
bool personagem_cabo(const char *linha)
{
    if (strncmp(linha, "pers ", 5)) {
        return false;
    }
    char *p;
    const uint32_t numero = strtoul(linha + 5, &p, 10);
    int comando = 0;
    size_t letras = 0;
    if (*p == ' ') {
        p++;
        letras = strcspn(p, " ");
        while (comando < COMANDOS && (strlen(NOMES[comando]) != letras || strncmp(p, NOMES[comando], letras))) {
            comando++;
        }
    }
    if (!letras || comando == COMANDOS) {
        recusar(numero, "{\"erro\":\"comando\"}");
        return true;
    }
    if (!s_tarefa || atomic_load(&s_cheio)) {
        recusar(numero, "{\"erro\":\"ocupada\"}");
        return true;
    }
    p += letras;
    s_pedido.numero = numero;
    s_pedido.comando = comando;
    s_pedido.valor = strtoul(p, &p, 10);
    s_pedido.crc = comando == PEDACO ? strtoul(p, &p, 16) : 0;
    s_pedido.n = 0;
    p += strspn(p, " ");
    s_pedido.inteiro = decodificar(p);
    atomic_store(&s_cheio, true);
    xTaskNotifyGive(s_tarefa);
    return true;
}

void cabo_iniciar(void)
{
    if (xTaskCreatePinnedToCoreWithCaps(tarefa, "pers_cabo", 5120, NULL, 1, &s_tarefa, tskNO_AFFINITY, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT) != pdPASS) {
        ESP_LOGE(TAG, "sem memória para atender o painel pelo cabo");
    }
}

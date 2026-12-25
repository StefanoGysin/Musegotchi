// Leitura da guarda por endereço, com esp_flash_read: a faixa fica acima dos 16 MB que dá para mapear na memória.
// Cada bloco de 64 KB pode começar um arquivo, e não há índice: o que vale é o cabeçalho, gravado por último.
#include "personagem_guarda.h"

#include <string.h>

#include "esp_flash.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_partition.h"
#include "nvs.h"

#define NA_PSRAM (MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)
#define PEDACO (16 * 1024)

static const char *TAG = "personagem";

static guarda_item_t *s_itens;
static int s_quantos;

// A escolha salva. endereco 0 é o rosto do Muse.
typedef struct {
    uint32_t endereco;
    char nome[PERS_NOME];
} escolha_t;

// Se a faixa é mesmo deste componente: a flash chega lá e nenhuma partição entra nela.
static bool faixa_livre(void)
{
    uint32_t flash = 0;
    if (esp_flash_get_physical_size(NULL, &flash) != ESP_OK || flash < GUARDA_INICIO + GUARDA_BYTES) {
        ESP_LOGW(TAG, "guarda desativada: a flash tem %u bytes e a faixa vai até 0x%x", (unsigned)flash, (unsigned)(GUARDA_INICIO + GUARDA_BYTES));
        return false;
    }
    bool livre = true;
    for (esp_partition_iterator_t it = esp_partition_find(ESP_PARTITION_TYPE_ANY, ESP_PARTITION_SUBTYPE_ANY, NULL); it; it = esp_partition_next(it)) {
        const esp_partition_t *p = esp_partition_get(it);
        if (pers_cruzam(p->address, p->size, GUARDA_INICIO, GUARDA_BYTES)) {
            ESP_LOGE(TAG, "guarda desativada: a partição %s, em 0x%x, entra na faixa dos personagens", p->label, (unsigned)p->address);
            livre = false;
        }
    }
    return livre;
}

int guarda_abrir(void)
{
    s_itens = heap_caps_calloc(GUARDA_ITENS, sizeof(*s_itens), NA_PSRAM);
    if (!s_itens || !faixa_livre()) {
        return 0;
    }
    uint32_t cabecalho[PERS_CABECALHO / 4];
    for (uint32_t onde = GUARDA_INICIO; onde < GUARDA_INICIO + GUARDA_BYTES && s_quantos < GUARDA_ITENS; onde += GUARDA_BLOCO) {
        guarda_item_t *g = &s_itens[s_quantos];
        if (esp_flash_read(NULL, cabecalho, onde, sizeof(cabecalho)) != ESP_OK) {
            ESP_LOGE(TAG, "não consegui ler a flash em 0x%x", (unsigned)onde);
            continue;
        }
        const char *motivo = pers_ler_cabecalho(cabecalho, GUARDA_INICIO + GUARDA_BYTES - onde, &g->cab);
        if (motivo) {
            // O meio de um arquivo e os blocos vazios não têm a assinatura. Só um cabeçalho estragado merece aviso.
            if (!memcmp(cabecalho, "MGPC", 4)) {
                ESP_LOGW(TAG, "arquivo em 0x%x recusado: %s", (unsigned)onde, motivo);
            }
            continue;
        }
        if (s_quantos && g[-1].endereco + g[-1].cab.tamanho > onde) {
            guarda_recusar(s_quantos - 1, "outro personagem foi gravado por cima");
        }
        g->endereco = onde;
        g->serve = true;
        ESP_LOGI(TAG, "achei “%s” em 0x%x, com %u bytes", g->cab.nome, (unsigned)onde, (unsigned)g->cab.tamanho);
        s_quantos++;
    }
    return s_quantos;
}

int guarda_quantos(void)
{
    return s_quantos;
}

const guarda_item_t *guarda_item(int i)
{
    return &s_itens[i];
}

const char *guarda_ler(int i, void *destino)
{
    return esp_flash_read(NULL, destino, s_itens[i].endereco, s_itens[i].cab.tamanho) == ESP_OK ? NULL : "a flash não respondeu";
}

void guarda_recusar(int i, const char *motivo)
{
    s_itens[i].serve = false;
    ESP_LOGW(TAG, "“%s”, em 0x%x, recusado: %s", s_itens[i].cab.nome, (unsigned)s_itens[i].endereco, motivo);
}

bool guarda_conferir_mais(void)
{
    static int item;
    static uint32_t feito, crc;
    static uint8_t *pedaco;
    while (item < s_quantos && (!s_itens[item].serve || s_itens[item].conferido)) {
        item++;
        feito = 0;
    }
    if (item >= s_quantos || (!pedaco && !(pedaco = heap_caps_malloc(PEDACO, NA_PSRAM)))) {
        heap_caps_free(pedaco);
        pedaco = NULL;
        return false;
    }
    guarda_item_t *g = &s_itens[item];
    if (!feito) {
        feito = PERS_CABECALHO;
        crc = 0;
    }
    const uint32_t n = g->cab.tamanho - feito < PEDACO ? g->cab.tamanho - feito : PEDACO;
    if (esp_flash_read(NULL, pedaco, g->endereco + feito, n) != ESP_OK) {
        guarda_recusar(item, "a flash não respondeu");
        return true;
    }
    crc = pers_crc32(crc, pedaco, n);
    feito += n;
    if (feito == g->cab.tamanho) {
        if (crc == g->cab.crc) {
            g->conferido = true;
        } else {
            guarda_recusar(item, "conteúdo danificado (CRC)");
        }
    }
    return true;
}

int guarda_escolhido(void)
{
    escolha_t e = {0};
    size_t n = sizeof(e);
    nvs_handle_t nvs;
    if (nvs_open("personagem", NVS_READONLY, &nvs) != ESP_OK) {
        return GUARDA_NENHUM;
    }
    const bool leu = nvs_get_blob(nvs, "escolha", &e, &n) == ESP_OK && n == sizeof(e);
    nvs_close(nvs);
    if (!leu) {
        return GUARDA_NENHUM;
    }
    if (!e.endereco) {
        return GUARDA_ROSTO;
    }
    int mesmo_nome = GUARDA_NENHUM;
    for (int i = 0; i < s_quantos; i++) {
        if (s_itens[i].serve && !strncmp(s_itens[i].cab.nome, e.nome, PERS_NOME)) {
            if (s_itens[i].endereco == e.endereco) {
                return i;
            }
            mesmo_nome = mesmo_nome < 0 ? i : mesmo_nome;
        }
    }
    if (mesmo_nome < 0) {
        ESP_LOGW(TAG, "o personagem escolhido, “%.*s”, não está mais na placa", PERS_NOME - 1, e.nome);
    }
    return mesmo_nome;
}

void guarda_escolher(int i)
{
    escolha_t e = {0};
    if (i >= 0) {
        e.endereco = s_itens[i].endereco;
        memcpy(e.nome, s_itens[i].cab.nome, PERS_NOME);
    }
    nvs_handle_t nvs;
    esp_err_t erro = nvs_open("personagem", NVS_READWRITE, &nvs);
    if (erro == ESP_OK) {
        erro = nvs_set_blob(nvs, "escolha", &e, sizeof(e));
        erro = erro == ESP_OK ? nvs_commit(nvs) : erro;
        nvs_close(nvs);
    }
    if (erro != ESP_OK) {
        ESP_LOGE(TAG, "não consegui salvar a escolha: %s", esp_err_to_name(erro));
    }
}

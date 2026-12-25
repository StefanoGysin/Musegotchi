// A guarda por endereço, com esp_flash_*: a faixa fica acima dos 16 MB que dá para mapear na memória.
// Cada bloco de 64 KB pode começar um arquivo, e não há índice: o que vale é o cabeçalho, gravado por último.
#include "personagem_guarda.h"

#include <stdatomic.h>
#include <string.h>

#include "esp_flash.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_partition.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "nvs.h"

#include "personagem_envio.h"

#define NA_PSRAM (MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)
#define PEDACO (16 * 1024)
#define SETOR 4096                   // o menor pedaço que a flash apaga

static const char *TAG = "personagem";

static guarda_item_t *s_itens;
static SemaphoreHandle_t s_trava;             // protege ocupado e o conteúdo de um item que nasce ou some
static atomic_bool s_aberta, s_pronta;
static uint32_t s_cabecalho[PERS_CABECALHO / 4];   // o do item que está chegando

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

static void travar(void) { xSemaphoreTake(s_trava, portMAX_DELAY); }
static void soltar(void) { xSemaphoreGive(s_trava); }

bool guarda_abrir(void)
{
    s_trava = xSemaphoreCreateMutex();
    s_itens = heap_caps_calloc(GUARDA_ITENS, sizeof(*s_itens), NA_PSRAM);
    if (!s_trava || !s_itens || !faixa_livre()) {
        s_pronta = true;
        return false;
    }
    uint32_t cabecalho[PERS_CABECALHO / 4];
    int n = 0;
    for (uint32_t onde = GUARDA_INICIO; onde < GUARDA_INICIO + GUARDA_BYTES && n < GUARDA_ITENS; onde += GUARDA_BLOCO) {
        guarda_item_t *g = &s_itens[n];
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
        if (n && g[-1].endereco + g[-1].cab.tamanho > onde) {
            guarda_recusar(n - 1, "outro personagem foi gravado por cima");
        }
        g->endereco = onde;
        g->ocupado = g->serve = true;
        ESP_LOGI(TAG, "achei “%s” em 0x%x, com %u bytes", g->cab.nome, (unsigned)onde, (unsigned)g->cab.tamanho);
        n++;
    }
    s_aberta = s_pronta = true;
    return true;
}

bool guarda_aberta(void)
{
    return s_aberta;
}

bool guarda_pronta(void)
{
    return s_pronta;
}

int guarda_em_ordem(int *ordem)
{
    int n = 0;
    if (!s_aberta) {
        return 0;
    }
    travar();
    for (int i = 0; i < GUARDA_ITENS; i++) {
        if (s_itens[i].ocupado) {
            int k = n++;
            for (; k && s_itens[ordem[k - 1]].endereco > s_itens[i].endereco; k--) {
                ordem[k] = ordem[k - 1];
            }
            ordem[k] = i;
        }
    }
    soltar();
    return n;
}

bool guarda_ver(int i, guarda_item_t *copia)
{
    travar();
    *copia = s_itens[i];
    soltar();
    return copia->ocupado;
}

const guarda_item_t *guarda_item(int i)
{
    return &s_itens[i];
}

/* ---- gravar e retirar ---- */

static bool na_faixa(uint32_t onde, uint32_t bytes)
{
    return s_aberta && onde >= GUARDA_INICIO && bytes <= GUARDA_BYTES && onde - GUARDA_INICIO <= GUARDA_BYTES - bytes;
}

bool guarda_apagar_flash(uint32_t onde, uint32_t bytes)
{
    const esp_err_t erro = na_faixa(onde, bytes) ? esp_flash_erase_region(NULL, onde, bytes) : ESP_ERR_INVALID_ARG;
    if (erro != ESP_OK) {
        ESP_LOGE(TAG, "não consegui apagar a flash em 0x%x: %s", (unsigned)onde, esp_err_to_name(erro));
    }
    return erro == ESP_OK;
}

bool guarda_gravar_flash(uint32_t onde, const void *dados, uint32_t bytes)
{
    const esp_err_t erro = na_faixa(onde, bytes) ? esp_flash_write(NULL, dados, onde, bytes) : ESP_ERR_INVALID_ARG;
    if (erro != ESP_OK) {
        ESP_LOGE(TAG, "não consegui gravar a flash em 0x%x: %s", (unsigned)onde, esp_err_to_name(erro));
    }
    return erro == ESP_OK;
}

static const envio_faixa_t FAIXA = {.inicio = GUARDA_INICIO, .bytes = GUARDA_BYTES, .bloco = GUARDA_BLOCO};

// Um personagem com defeito continua ocupando o lugar dele até ser retirado. Com a trava.
static int ocupados(envio_trecho_t *o)
{
    int n = 0;
    for (int i = 0; i < GUARDA_ITENS; i++) {
        if (s_itens[i].ocupado) {
            o[n++] = (envio_trecho_t){s_itens[i].endereco, s_itens[i].cab.tamanho};
        }
    }
    return n;
}

int guarda_reservar(const void *cabecalho, const pers_cabecalho_t *cab)
{
    envio_trecho_t o[GUARDA_ITENS];
    int item = GUARDA_NENHUM;
    travar();
    const uint32_t onde = envio_lugar(&FAIXA, o, ocupados(o), cab->tamanho);
    for (int i = 0; i < GUARDA_ITENS && onde && item < 0; i++) {
        if (!s_itens[i].ocupado) {
            item = i;
            s_itens[i] = (guarda_item_t){.cab = *cab, .endereco = onde, .ocupado = true, .chegando = true};
            memcpy(s_cabecalho, cabecalho, sizeof(s_cabecalho));
        }
    }
    soltar();
    return item;
}

void guarda_espaco(uint32_t *livres, uint32_t *maior)
{
    envio_trecho_t o[GUARDA_ITENS];
    travar();
    const int n = ocupados(o);
    soltar();
    envio_espaco(&FAIXA, o, n, livres, maior);
}

bool guarda_confirmar(int i)
{
    guarda_item_t *g = &s_itens[i];
    uint32_t relido[PERS_CABECALHO / 4];
    if (!guarda_gravar_flash(g->endereco, s_cabecalho, sizeof(s_cabecalho)) ||
        esp_flash_read(NULL, relido, g->endereco, sizeof(relido)) != ESP_OK || memcmp(relido, s_cabecalho, sizeof(relido))) {
        guarda_apagar_flash(g->endereco, SETOR);   // um cabeçalho pela metade não pode sobrar
        return false;
    }
    travar();
    g->chegando = false;
    g->conferido = g->serve = true;
    soltar();
    ESP_LOGI(TAG, "gravei “%s” em 0x%x, com %u bytes", g->cab.nome, (unsigned)g->endereco, (unsigned)g->cab.tamanho);
    return true;
}

bool guarda_retirar(int i)
{
    guarda_item_t *g = &s_itens[i];
    if (!g->chegando && !guarda_apagar_flash(g->endereco, SETOR)) {
        return false;
    }
    ESP_LOGI(TAG, "%s “%s”, em 0x%x", g->chegando ? "deixei de receber" : "retirei", g->cab.nome, (unsigned)g->endereco);
    travar();
    g->ocupado = g->serve = g->chegando = false;
    soltar();
    return true;
}

const char *guarda_ler(int i, void *destino)
{
    if (esp_flash_read(NULL, destino, s_itens[i].endereco, s_itens[i].cab.tamanho) != ESP_OK) {
        return "a flash não respondeu";
    }
    if (s_itens[i].chegando) {
        memcpy(destino, s_cabecalho, sizeof(s_cabecalho));
    }
    return NULL;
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
    while (s_aberta && item < GUARDA_ITENS && (!s_itens[item].serve || s_itens[item].conferido)) {
        item++;
        feito = 0;
    }
    if (!s_aberta || item >= GUARDA_ITENS || (!pedaco && !(pedaco = heap_caps_malloc(PEDACO, NA_PSRAM)))) {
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
    for (int i = 0; s_aberta && i < GUARDA_ITENS; i++) {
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
        erro = i == GUARDA_NENHUM ? nvs_erase_key(nvs, "escolha") : nvs_set_blob(nvs, "escolha", &e, sizeof(e));
        erro = erro == ESP_OK || erro == ESP_ERR_NVS_NOT_FOUND ? nvs_commit(nvs) : erro;
        nvs_close(nvs);
    }
    if (erro != ESP_OK) {
        ESP_LOGE(TAG, "não consegui salvar a escolha: %s", esp_err_to_name(erro));
    }
}

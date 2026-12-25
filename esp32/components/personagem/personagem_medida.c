// Um quadro só conta quando o último pixel dele saiu para o painel. Quem sabe disso é a tarefa que envia as faixas da tela,
// então a medida espera a vez dela.
#include "personagem_medida.h"

#include <string.h>

#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "muse_state.h"

#define JANELA_US 5000000
#define CURTO_US 20000             // abaixo disso o quadro dura uma atualização do painel, de 16,8 ms
#define AMOSTRA_MS 20

// De boards/muse_lcd_bands.h, que pede o cabeçalho do adaptador da tela: roda fn na tarefa que envia as faixas, depois das que
// já estão na fila.
void muse_lcd_bands_run(void (*fn)(void *arg), void *arg);

static const char *TAG = "personagem";
static const char *const NOME_MODO[MUSE_MODE_COUNT] = {"boot", "parado", "ouvindo", "pensando", "falando", "erro", "desligando"};

typedef struct {
    int64_t devido;
    uint32_t duracao;
} quadro_t;

typedef struct {
    uint32_t destino[2][MEDIDA_DESTINOS];
    uint32_t ocioso[2];
    int64_t inicio;
    size_t interna, psram, psram_maior;
} janela_t;

static janela_t s_janela, s_total;
static quadro_t s_proximo, s_desenhando;
static QueueHandle_t s_desenhados;
static portMUX_TYPE s_trava = portMUX_INITIALIZER_UNLOCKED;

void medida_quadro(uint32_t duracao_us, medida_destino_t destino)
{
    const int curto = duracao_us < CURTO_US;
    taskENTER_CRITICAL(&s_trava);
    s_janela.destino[curto][destino]++;
    s_total.destino[curto][destino]++;
    taskEXIT_CRITICAL(&s_trava);
}

void medida_frente(int64_t devido, uint32_t duracao_us)
{
    if (s_proximo.duracao) {
        medida_quadro(s_proximo.duracao, MEDIDA_PULADO);
    }
    s_proximo = (quadro_t){devido, duracao_us};
}

void medida_momento(const char *gesto)
{
    ESP_LOGI(TAG, "MED momento gesto=%s psram=%u maior=%u interna=%u", gesto ? gesto : "nenhum", (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM),
             (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM), (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));
}

static void ao_desenhar(lv_event_t *e)
{
    if (lv_event_get_code(e) == LV_EVENT_REFR_START) {
        s_desenhando = s_proximo;
        s_proximo.duracao = 0;
    } else if (s_desenhando.duracao) {
        xQueueSend(s_desenhados, &s_desenhando, 0);
        s_desenhando.duracao = 0;
    }
}

static void anotar(void *arg)
{
    *(int64_t *)arg = esp_timer_get_time();
}

static void recomecar(janela_t *j)
{
    memset(j, 0, sizeof(*j));
    j->inicio = esp_timer_get_time();
    for (int n = 0; n < 2; n++) {
        j->ocioso[n] = (uint32_t)ulTaskGetIdleRunTimeCounterForCore(n);
    }
    j->interna = j->psram = j->psram_maior = SIZE_MAX;
}

static unsigned uso(const janela_t *j, int nucleo, int64_t agora)
{
    const uint32_t parado = (uint32_t)ulTaskGetIdleRunTimeCounterForCore(nucleo) - j->ocioso[nucleo];
    const uint32_t p = (uint32_t)((uint64_t)parado * 1000 / (uint64_t)(agora - j->inicio));
    return p > 1000 ? 0 : 1000 - p;
}

static void escrever(const char *qual, janela_t *j)
{
    const int64_t agora = esp_timer_get_time();
    const uint32_t *l = j->destino[0], *c = j->destino[1];
    ESP_LOGI(TAG, "MED %s modo=%s longos=%u/%u/%u curtos=%u/%u/%u cpu0=%u.%u cpu1=%u.%u interna_min=%u psram_min=%u bloco_min=%u", qual,
             NOME_MODO[muse_state_mode(NULL)], (unsigned)l[0], (unsigned)l[1], (unsigned)l[2], (unsigned)c[0], (unsigned)c[1], (unsigned)c[2],
             uso(j, 0, agora) / 10, uso(j, 0, agora) % 10, uso(j, 1, agora) / 10, uso(j, 1, agora) % 10, (unsigned)j->interna, (unsigned)j->psram,
             (unsigned)j->psram_maior);
}

static void medidor(void *arg)
{
    (void)arg;
    muse_mode_t modo = MUSE_MODE_BOOT;
    recomecar(&s_janela);
    recomecar(&s_total);
    for (;;) {
        quadro_t q;
        if (xQueueReceive(s_desenhados, &q, pdMS_TO_TICKS(AMOSTRA_MS)) == pdTRUE) {
            int64_t no_painel;
            muse_lcd_bands_run(anotar, &no_painel);
            medida_quadro(q.duracao, no_painel < q.devido + q.duracao ? MEDIDA_NO_TEMPO : MEDIDA_ATRASADO);
        }
        const size_t interna = heap_caps_get_free_size(MALLOC_CAP_INTERNAL), psram = heap_caps_get_free_size(MALLOC_CAP_SPIRAM);
        s_janela.interna = LV_MIN(s_janela.interna, interna);
        s_janela.psram = LV_MIN(s_janela.psram, psram);
        // Cada modo da conversa tem a sua janela, para dar para separar fala, espera e resposta.
        const muse_mode_t agora = muse_state_mode(NULL);
        if (agora != modo || esp_timer_get_time() - s_janela.inicio > JANELA_US) {
            s_janela.psram_maior = heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM);
            if (agora != modo) {
                ESP_LOGI(TAG, "MED modo de=%s para=%s", NOME_MODO[modo], NOME_MODO[agora]);
                modo = agora;
            }
            s_total.interna = LV_MIN(s_total.interna, s_janela.interna);
            s_total.psram = LV_MIN(s_total.psram, s_janela.psram);
            s_total.psram_maior = LV_MIN(s_total.psram_maior, s_janela.psram_maior);
            escrever("janela", &s_janela);
            escrever("total", &s_total);
            recomecar(&s_janela);
        }
    }
}

void medida_iniciar(lv_display_t *tela)
{
    s_desenhados = xQueueCreate(8, sizeof(quadro_t));
    lv_display_add_event_cb(tela, ao_desenhar, LV_EVENT_REFR_START, NULL);
    lv_display_add_event_cb(tela, ao_desenhar, LV_EVENT_REFR_READY, NULL);
    if (!s_desenhados ||
        xTaskCreatePinnedToCoreWithCaps(medidor, "pers_mede", 4096, NULL, 7, NULL, tskNO_AFFINITY, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT) != pdPASS) {
        ESP_LOGE(TAG, "sem memória para medir");
    }
}

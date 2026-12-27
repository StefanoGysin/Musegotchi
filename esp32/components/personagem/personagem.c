// O personagem na tela inicial: carrega o escolhido, monta os quadros adiantados, decide o gesto e atende o toque.
//
// Duas tarefas dividem o trabalho. A do personagem, de prioridade baixa, lê a flash e monta cada quadro numa tela livre. É
// ela também que põe, instala e retira personagens, a pedido da lista ou do cabo.
// A do LVGL põe a tela na frente quando chega a hora do quadro, e só lê telas prontas, nunca o arquivo. Se faltar
// processador, a conversa segue e o personagem pula quadros.
#include "personagem.h"

#include <stdatomic.h>
#include <string.h>

#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "src/image/lv_image_decoder_private.h"

#include "muse_state.h"
#include "muse_ui.h"
#include "muse_voice.h"
#include "muse_wifi.h"
#include "personagem_cabo.h"
#include "personagem_formato.h"
#include "personagem_guarda.h"
#include "personagem_lista.h"
#include "personagem_medida.h"

#define NA_PSRAM (MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)
// O que precisa sobrar de PSRAM. Numa conversa, a gravação da fala pega 480 mil bytes de uma vez e a conexão, uns 435 mil
// (medido em 24/12/2026).
#define PSRAM_LIVRE (1200 * 1024)
// O que o Wi-Fi e o resto do Muse ainda vão pegar quando o personagem carrega antes deles, no boot (medido em 24/12/2026).
#define PSRAM_DO_BOOT (700 * 1024)
#define TELAS 3                      // uma na frente e duas adiantadas
#define FAIXAS LV_DRAW_SW_DRAW_UNIT_CNT
#define FAIXA_LINHAS 16
#define PASSO_MS 5                   // de quanto em quanto tempo o relógio olha a fila, com uma sequência andando
#define PASSO_PARADO_MS 30
#define PASSO_LONGE_MS 100           // sem personagem à vista
#define TOQUE_DUPLO_US 400000
#define LISTA_ABERTA_MS 20000        // a lista fecha sozinha sem toque

static const char *TAG = "personagem";

typedef struct {
    pers_parte_t parte;
    pers_caixa_t caixa;
} peca_t;

typedef struct {
    uint16_t *px;                    // RGB565, do tamanho da janela, sem ampliar
    int64_t devido;                  // quando deve aparecer
    uint32_t duracao;
    uint32_t pedido;                 // o valor de s_pedido para o qual foi montada
    pers_modo_t modo;
    bool ultima;                     // a sequência para nela
    int n;
    peca_t pecas[PERS_PARTES];
} tela_t;

typedef enum { CARREGOU, NAO_CABE, COM_DEFEITO } carga_t;
enum { SEM_PERSONAGEM, PRONTO, NA_TELA, SOLTANDO };
#define SEM_TROCA (-9)
#define SEM_AVISO (-1)

/* Entre as duas tarefas. */
static TaskHandle_t s_tarefa;
static atomic_int s_fase;                      // quem carrega e solta é a tarefa do personagem; quem mostra e esconde, a do LVGL
static atomic_uint s_pedido;                   // contador em cima e momento + 1 nos 8 bits de baixo. Zero embaixo: nada a montar
static atomic_int s_troca = SEM_TROCA;         // o item que a lista pediu
static atomic_int s_atual = GUARDA_ROSTO;
static atomic_bool s_guarda_lida;
static atomic_uint s_ocupa;                    // PSRAM do personagem carregado
static atomic_int s_aviso = SEM_AVISO;         // quantos por cento de um envio já chegaram
static atomic_bool s_aviso_pausa;
static atomic_bool s_lista_mudou;
static atomic_bool s_trocando = true;          // outro personagem está a caminho: o rosto da Meta não aparece no intervalo
static QueueHandle_t s_livres, s_prontas;
static SemaphoreHandle_t s_soltou;
static tela_t *s_telas;
static pers_caixa_t s_janela;                  // o pedaço da caixa do personagem que cabe na tela
static int s_ampliacao;
static uint32_t s_descanso_s;

/* Um pedido do cabo por vez. Quem pede espera a resposta. */
static const char *(*s_servico)(int item);
static int s_servico_item;
static const char *s_servico_resposta;
static atomic_bool s_servico_pedido;
static SemaphoreHandle_t s_servico_feito;

/* Da tarefa do personagem. */
static const char *s_motivo;                   // por que o último personagem não carregou
static uint8_t *s_arquivo;
static pers_t s_p;
static struct {
    uint32_t pedido;
    const pers_gesto_t *gesto;                 // NULL quando não há o que montar
    pers_modo_t modo;
    int n;
    int64_t devido;
} s_seq;

/* Da tarefa do LVGL. */
static lv_display_t *s_tela;
static lv_obj_t *s_rosto, *s_pagina, *s_img, *s_textos[2], *s_envio;
static lv_timer_t *s_relogio;
static lv_image_dsc_t s_fonte;
static lv_draw_buf_t *s_faixas[FAIXAS];
static bool s_faixa_ocupada[FAIXAS];
static bool s_ligado, s_a_vista;
static int s_frente = -1;
static pers_momento_t s_momento, s_reacao;     // s_reacao só vale com o Muse parado. PERS_PARADO é nenhuma
static bool s_acabou;                          // o momento atual já tocou a sua vez
static int64_t s_conversa, s_toque;

/* ---- a tarefa: carregar, montar e conferir ---- */

static int largura(void) { return s_janela.x1 - s_janela.x0; }
static int altura(void) { return s_janela.y1 - s_janela.y0; }

static void limpar_memoria(void)
{
    for (int i = 0; i < TELAS; i++) {
        heap_caps_free(s_telas[i].px);
        s_telas[i].px = NULL;
        s_telas[i].n = 0;
    }
    heap_caps_free(s_arquivo);
    s_arquivo = NULL;
    atomic_store(&s_ocupa, 0);
    memset(&s_seq, 0, sizeof(s_seq));
}

// O quanto da caixa do personagem cabe na tela, sem ampliar.
static int largura_na_tela(const pers_cabecalho_t *c) { return LV_MIN(c->caixa.x1 - c->caixa.x0, lv_display_get_horizontal_resolution(s_tela) / c->ampliacao); }
static int altura_na_tela(const pers_cabecalho_t *c) { return LV_MIN(c->caixa.y1 - c->caixa.y0, lv_display_get_vertical_resolution(s_tela) / c->ampliacao); }
static size_t memoria_de(const pers_cabecalho_t *c) { return c->tamanho + TELAS * (size_t)largura_na_tela(c) * altura_na_tela(c) * 2; }

bool personagem_cabe(const pers_cabecalho_t *c)
{
    return heap_caps_get_free_size(MALLOC_CAP_SPIRAM) + atomic_load(&s_ocupa) >= memoria_de(c) + PSRAM_LIVRE;
}

static carga_t carregar(int item)
{
    const pers_cabecalho_t *c = &guarda_item(item)->cab;
    const int64_t inicio = esp_timer_get_time();
    // O personagem fica centrado, e o que passar da tela é cortado dos dois lados.
    const int w = largura_na_tela(c), h = altura_na_tela(c);
    s_janela.x0 = (int16_t)((c->caixa.x0 + c->caixa.x1 - w) / 2);
    s_janela.y0 = (int16_t)((c->caixa.y0 + c->caixa.y1 - h) / 2);
    s_janela.x1 = (int16_t)(s_janela.x0 + w);
    s_janela.y1 = (int16_t)(s_janela.y0 + h);
    s_ampliacao = c->ampliacao;
    s_descanso_s = c->descanso_s;

    const size_t livre = heap_caps_get_free_size(MALLOC_CAP_SPIRAM), telas = TELAS * (size_t)w * h * 2;
    const size_t fica = PSRAM_LIVRE + (muse_wifi_connected() ? 0 : PSRAM_DO_BOOT);
    bool coube = livre >= c->tamanho + telas + fica;
    if (coube) {
        s_arquivo = heap_caps_malloc(c->tamanho, NA_PSRAM);
        coube = s_arquivo;
        for (int i = 0; i < TELAS && coube; i++) {
            s_telas[i].px = heap_caps_calloc((size_t)w * h, 2, NA_PSRAM);
            coube = s_telas[i].px;
        }
    }
    if (!coube) {
        ESP_LOGW(TAG, "“%s” não carregou: precisa de %u bytes de PSRAM, com %u livres depois, e há %u", c->nome, (unsigned)(c->tamanho + telas),
                 (unsigned)fica, (unsigned)livre);
        limpar_memoria();
        s_motivo = "grande demais para a memória da placa";
        return NAO_CABE;
    }
    const char *motivo = guarda_ler(item, s_arquivo);
    motivo = motivo ? motivo : pers_abrir(s_arquivo, c->tamanho, &s_p);
    if (motivo) {
        guarda_recusar(item, motivo);
        limpar_memoria();
        s_motivo = motivo;
        return COM_DEFEITO;
    }
    xQueueReset(s_livres);
    xQueueReset(s_prontas);
    for (uint8_t i = 0; i < TELAS; i++) {
        xQueueSend(s_livres, &i, 0);
    }
    ESP_LOGI(TAG, "carregou “%s” em %u ms: %u bytes e telas de %u, com %u de PSRAM livres", c->nome,
             (unsigned)((esp_timer_get_time() - inicio) / 1000), (unsigned)c->tamanho, (unsigned)telas,
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
    atomic_store(&s_ocupa, c->tamanho + telas);
    atomic_store(&s_atual, item);
    atomic_store(&s_fase, PRONTO);
    return CARREGOU;
}

static void soltar(void)
{
    if (atomic_load(&s_fase) != SEM_PERSONAGEM) {
        atomic_store(&s_fase, SOLTANDO);
        xSemaphoreTake(s_soltou, portMAX_DELAY);
        limpar_memoria();
    }
    atomic_store(&s_atual, GUARDA_ROSTO);
}

static carga_t carregar_avisando(int item)
{
    const carga_t r = carregar(item);
    if (r == NAO_CABE) {
        muse_state_set_hint("Personagem grande demais");
    }
    return r;
}

// O primeiro que servir, a partir de um endereço e dando a volta. Devolve o item que está na tela.
static int carregar_o_primeiro(uint32_t desde)
{
    int ordem[GUARDA_ITENS];
    const int n = guarda_em_ordem(ordem);
    for (int volta = 0; volta < 2; volta++) {
        for (int k = 0; k < n; k++) {
            const guarda_item_t *g = guarda_item(ordem[k]);
            if (g->serve && (g->endereco < desde) == volta && carregar_avisando(ordem[k]) != COM_DEFEITO) {
                return atomic_load(&s_atual);
            }
        }
    }
    return GUARDA_ROSTO;
}

// O escolhido da última vez. Sem ele, o primeiro que servir.
static void carregar_o_escolhido(void)
{
    const int escolhido = guarda_escolhido();
    if (escolhido == GUARDA_ROSTO || (escolhido >= 0 && carregar_avisando(escolhido) != COM_DEFEITO)) {
        return;
    }
    carregar_o_primeiro(0);
}

// Troca pelo item que a pessoa tocou. O anterior é solto antes, para os dois nunca ficarem na memória juntos.
static void trocar(int item)
{
    const int anterior = atomic_load(&s_atual);
    if (item == anterior || (item >= 0 && !guarda_item(item)->serve)) {
        return;
    }
    atomic_store(&s_trocando, item != GUARDA_ROSTO);
    soltar();
    const carga_t r = item == GUARDA_ROSTO ? CARREGOU : carregar_avisando(item);
    if (r == CARREGOU) {
        guarda_escolher(item);
    } else if (r == COM_DEFEITO) {
        muse_state_set_hint("Personagem com defeito");
        if (anterior >= 0) {
            carregar(anterior);
        }
    }
    atomic_store(&s_trocando, false);
}

/* ---- os pedidos do cabo ---- */

static const char *mostrar(int item)
{
    s_motivo = "o personagem não está mais na placa";
    trocar(item);
    atomic_store(&s_lista_mudou, true);
    return atomic_load(&s_atual) == item ? NULL : s_motivo;
}

// O leitor confere o arquivo relido da flash, e só então o cabeçalho entra. Se algo falhar, volta o que estava na tela.
static const char *instalar(int item)
{
    const int anterior = atomic_load(&s_atual);
    if (anterior == item && !guarda_item(item)->chegando) {
        return NULL;
    }
    atomic_store(&s_trocando, true);
    soltar();
    s_motivo = NULL;
    if (carregar(item) == CARREGOU) {
        if (guarda_confirmar(item)) {
            guarda_escolher(item);
        } else {
            s_motivo = "a flash não aceitou o cabeçalho";
            soltar();
        }
    }
    if (s_motivo && anterior >= 0) {
        const char *motivo = s_motivo;
        carregar(anterior);
        s_motivo = motivo;
    }
    atomic_store(&s_trocando, false);
    atomic_store(&s_lista_mudou, true);
    return s_motivo;
}

static const char *retirar(int item)
{
    const uint32_t endereco = guarda_item(item)->endereco;
    const bool na_tela = atomic_load(&s_atual) == item;
    if (na_tela) {
        atomic_store(&s_trocando, true);
        soltar();
    }
    const bool saiu = guarda_retirar(item);
    if (na_tela) {
        const int novo = saiu ? carregar_o_primeiro(endereco) : (carregar(item), item);
        if (saiu) {
            guarda_escolher(novo == GUARDA_ROSTO ? GUARDA_NENHUM : novo);
        }
        atomic_store(&s_trocando, false);
    }
    atomic_store(&s_lista_mudou, true);
    return saiu ? NULL : "a flash não aceitou apagar";
}

static const char *pedir_servico(const char *(*servico)(int item), int item)
{
    s_servico = servico;
    s_servico_item = item;
    atomic_store(&s_servico_pedido, true);
    xTaskNotifyGive(s_tarefa);
    xSemaphoreTake(s_servico_feito, portMAX_DELAY);
    return s_servico_resposta;
}

const char *personagem_mostrar(int item) { return pedir_servico(mostrar, item); }
const char *personagem_instalar(int item) { return pedir_servico(instalar, item); }
const char *personagem_retirar(int item) { return pedir_servico(retirar, item); }

int personagem_na_tela(void)
{
    return atomic_load(&s_atual);
}

void personagem_avisar_envio(int por_cento, bool pausa)
{
    atomic_store(&s_aviso_pausa, pausa);
    atomic_store(&s_aviso, por_cento);
}

static void montar(tela_t *t, const pers_quadro_t *q)
{
    // Só o que a tela tinha é limpo.
    for (int i = 0; i < t->n; i++) {
        const pers_caixa_t *c = &t->pecas[i].caixa;
        const int x0 = LV_MAX(c->x0, s_janela.x0), x1 = LV_MIN(c->x1, s_janela.x1);
        for (int y = LV_MAX(c->y0, s_janela.y0); y < LV_MIN(c->y1, s_janela.y1) && x0 < x1; y++) {
            memset(t->px + (y - s_janela.y0) * largura() + x0 - s_janela.x0, 0, (size_t)(x1 - x0) * 2);
        }
    }
    t->n = q->n;
    for (int i = 0; i < q->n; i++) {
        t->pecas[i].parte = s_p.partes[q->parte + i];
        t->pecas[i].caixa = pers_caixa_da_parte(&s_p, &t->pecas[i].parte);
    }
    pers_montar(&s_p, q, t->px, largura(), altura(), -s_janela.x0, -s_janela.y0);
}

// Monta o próximo quadro da sequência pedida. Falso quando não há o que montar ou onde.
static bool montar_mais(void)
{
    const uint32_t pedido = atomic_load(&s_pedido);
    if (pedido != s_seq.pedido) {
        s_seq.pedido = pedido;
        s_seq.gesto = pedido & 0xFF ? pers_gesto(&s_p, (pers_momento_t)((pedido & 0xFF) - 1), &s_seq.modo) : NULL;
        s_seq.n = 0;
        s_seq.devido = esp_timer_get_time();
        medida_momento(s_seq.gesto ? s_seq.gesto->nome : NULL);
    }
    uint8_t i;
    if (!s_seq.gesto || xQueueReceive(s_livres, &i, 0) != pdTRUE) {
        return false;
    }
    const pers_quadro_t *q = &s_p.quadros[s_seq.gesto->quadro + s_seq.n];
    int seguinte = pers_seguinte(s_seq.gesto, s_seq.modo, s_seq.n);
    // Quem já passou da hora nem é montado, menos o último, que fica na tela.
    while (seguinte >= 0 && s_seq.devido + q->duracao_us <= esp_timer_get_time()) {
        medida_quadro(q->duracao_us, MEDIDA_PULADO);
        s_seq.devido += q->duracao_us;
        s_seq.n = seguinte;
        q = &s_p.quadros[s_seq.gesto->quadro + s_seq.n];
        seguinte = pers_seguinte(s_seq.gesto, s_seq.modo, s_seq.n);
    }
    tela_t *t = &s_telas[i];
    montar(t, q);
    t->devido = s_seq.devido;
    t->duracao = q->duracao_us;
    t->pedido = s_seq.pedido;
    t->modo = s_seq.modo;
    t->ultima = seguinte < 0;
    xQueueSend(s_prontas, &i, 0);
    s_seq.devido += q->duracao_us;
    s_seq.n = seguinte;
    if (seguinte < 0) {
        s_seq.gesto = NULL;
    }
    return true;
}

static void tarefa(void *arg)
{
    (void)arg;
    guarda_abrir();
    carregar_o_escolhido();
    atomic_store(&s_trocando, false);
    atomic_store(&s_guarda_lida, true);
    for (;;) {
        const int item = atomic_exchange(&s_troca, SEM_TROCA);
        if (item != SEM_TROCA) {
            trocar(item);
        } else if (atomic_exchange(&s_servico_pedido, false)) {
            s_servico_resposta = s_servico(s_servico_item);
            xSemaphoreGive(s_servico_feito);
        } else if (!(s_arquivo && montar_mais()) && !guarda_conferir_mais()) {
            ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        }
    }
}

/* ---- no LVGL: o momento, a hora de cada quadro e o toque ---- */

bool personagem_no_lugar_do_rosto(void)
{
    return s_ligado;
}

static void pedir(uint32_t momento_mais_um)
{
    static uint32_t numero;
    atomic_store(&s_pedido, ++numero << 8 | momento_mais_um);
    xTaskNotifyGive(s_tarefa);
}

static void devolver(int tela)
{
    const uint8_t i = (uint8_t)tela;
    xQueueSend(s_livres, &i, 0);
    xTaskNotifyGive(s_tarefa);
}

// A página do rosto inteira, sem nada por cima e parada: a Meta também só anima o rosto dela assim.
static bool pagina_a_vista(void)
{
    return muse_ui_face_active() && !muse_ui_dark() && lv_obj_get_scroll_x(lv_obj_get_parent(s_pagina)) == lv_obj_get_x(s_pagina);
}

static void ficar_a_vista(bool a_vista)
{
    s_a_vista = a_vista;
    // O LVGL desenha quando o relógio manda, e não no passo dele: assim o quadro sai na hora.
    lv_timer_set_period(lv_display_get_refr_timer(s_tela), a_vista ? 1 : LV_DEF_REFR_PERIOD);
    pedir(a_vista ? s_momento + 1 : 0);
}

// Escondido, o rosto da Meta fica no lugar sem ser desenhado, para continuar recebendo o toque.
static void mostrar_rosto(bool mostrar)
{
    static bool escondido;
    if (mostrar == escondido) {
        escondido = !mostrar;
        lv_obj_set_style_image_opa(s_rosto, mostrar ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
    }
}

static void ligar(void)
{
    s_fonte.header.w = s_ampliacao * largura();
    s_fonte.header.h = s_ampliacao * altura();
    s_fonte.header.stride = s_fonte.header.w * 2;
    lv_image_set_src(s_img, &s_fonte);
    lv_obj_align(s_img, LV_ALIGN_CENTER, 0, 0);
    lv_obj_update_layout(s_img);
    lv_area_t a;
    lv_obj_get_coords(s_img, &a);
    // O painel só aceita janelas pares: com a imagem numa posição par, cada pixel dobrado cai inteiro nelas.
    lv_obj_align(s_img, LV_ALIGN_CENTER, -(a.x1 & 1), -(a.y1 & 1));
    lv_obj_set_hidden(s_img, false);
    s_momento = s_reacao = PERS_PARADO;
    s_acabou = false;
    s_conversa = esp_timer_get_time();
    s_ligado = true;
    atomic_store(&s_fase, NA_TELA);
}

static void desligar(void)
{
    if (s_ligado) {
        ficar_a_vista(false);
        lv_obj_set_hidden(s_img, true);
        for (int i = 0; i < 2; i++) {
            lv_obj_set_style_bg_opa(s_textos[i], LV_OPA_TRANSP, 0);
        }
        s_frente = -1;
        s_ligado = false;
    }
    atomic_store(&s_fase, SEM_PERSONAGEM);
    xSemaphoreGive(s_soltou);
}

// O que o Muse está fazendo decide o momento. Parado, vale a reação ao toque e depois o descanso.
static pers_momento_t momento_do_muse(int64_t agora)
{
    const muse_mode_t modo = muse_state_mode(NULL);
    if (modo != MUSE_MODE_IDLE) {
        s_conversa = agora;
        s_reacao = PERS_PARADO;
    }
    switch (modo) {
    case MUSE_MODE_LISTENING:
        return PERS_OUVINDO;
    case MUSE_MODE_THINKING:
        return PERS_PENSANDO;
    case MUSE_MODE_SPEAKING:
        return muse_voice_reply_waiting() ? PERS_PARADO : PERS_RESPONDENDO;   // como o rosto da Meta
    case MUSE_MODE_ERROR:
        return PERS_ERRO;
    case MUSE_MODE_OFF:
        return PERS_DESLIGANDO;
    default:
        break;
    }
    if (s_reacao != PERS_PARADO) {
        return s_reacao;
    }
    const bool descansa = s_descanso_s && muse_state_idle_secs() >= s_descanso_s && agora - s_conversa >= s_descanso_s * 1000000LL;
    return descansa ? PERS_DESCANSO : PERS_PARADO;
}

static void mudar_momento(pers_momento_t momento)
{
    s_momento = momento;
    pedir(s_a_vista ? momento + 1 : 0);
}

// Marca para redesenhar o que difere entre a tela da frente e a nova. Falso se nada mudou.
// As peças são comparadas pela posição na receita: trocar a ordem conta como mudança, e o resultado continua certo.
static bool invalidar_troca(const tela_t *de, const tela_t *para)
{
    pers_caixa_t c = {INT16_MAX, INT16_MAX, INT16_MIN, INT16_MIN};
    const int n = de ? de->n : 0;
    for (int i = 0; i < LV_MAX(n, para->n); i++) {
        const peca_t *a = i < n ? &de->pecas[i] : NULL, *b = i < para->n ? &para->pecas[i] : NULL;
        if (a && b && !memcmp(&a->parte, &b->parte, sizeof(a->parte))) {
            continue;
        }
        for (int k = 0; k < 2; k++) {
            const peca_t *p = k ? b : a;
            if (p) {
                c.x0 = LV_MIN(c.x0, p->caixa.x0);
                c.y0 = LV_MIN(c.y0, p->caixa.y0);
                c.x1 = LV_MAX(c.x1, p->caixa.x1);
                c.y1 = LV_MAX(c.y1, p->caixa.y1);
            }
        }
    }
    if (c.x0 >= c.x1) {
        return false;
    }
    lv_area_t o;
    lv_obj_get_coords(s_img, &o);
    const lv_area_t alvo = {o.x1 + s_ampliacao * (c.x0 - s_janela.x0), o.y1 + s_ampliacao * (c.y0 - s_janela.y0),
                            o.x1 + s_ampliacao * (c.x1 - s_janela.x0) - 1, o.y1 + s_ampliacao * (c.y1 - s_janela.y0) - 1};
    lv_obj_invalidate_area(s_img, &alvo);
    return true;
}

// Põe na frente a tela mais nova que já venceu. As que foram montadas para um momento que passou voltam sem aparecer.
static void avancar(int64_t agora)
{
    const uint32_t pedido = atomic_load(&s_pedido);
    int nova = -1;
    uint8_t i;
    while (xQueuePeek(s_prontas, &i, 0) == pdTRUE && (s_telas[i].pedido != pedido || s_telas[i].devido <= agora)) {
        xQueueReceive(s_prontas, &i, 0);
        if (s_telas[i].pedido != pedido) {
            devolver(i);
            continue;
        }
        if (nova >= 0) {
            medida_quadro(s_telas[nova].duracao, MEDIDA_PULADO);
            devolver(nova);
        }
        nova = i;
    }
    if (nova < 0) {
        return;
    }
    const tela_t *t = &s_telas[nova];
    const int velha = s_frente;
    const bool mudou = invalidar_troca(velha >= 0 ? &s_telas[velha] : NULL, t);
    s_frente = nova;
    if (mudou) {
        medida_frente(t->devido, t->duracao);
    } else {
        medida_quadro(t->duracao, agora < t->devido + t->duracao ? MEDIDA_NO_TEMPO : MEDIDA_ATRASADO);
    }
    if (velha >= 0) {
        devolver(velha);
    }
}

// Um fundo escuro atrás do texto que passa por cima do personagem, só enquanto há texto.
static void vestir_textos(void)
{
    static bool escuro[2];
    for (int i = 0; i < 2; i++) {
        const bool tem = lv_label_get_text(s_textos[i])[0] && !lv_obj_is_hidden(s_textos[i]);
        if (tem != escuro[i] || (tem && lv_obj_get_style_bg_opa(s_textos[i], 0) == LV_OPA_TRANSP)) {
            escuro[i] = tem;
            lv_obj_set_style_bg_opa(s_textos[i], tem ? LV_OPA_70 : LV_OPA_TRANSP, 0);
        }
    }
}

// Quanto falta de um envio pelo cabo, no canto livre entre a legenda e o personagem.
static void mostrar_aviso(void)
{
    static int antes = SEM_AVISO;
    const int por_cento = atomic_load(&s_aviso), agora = por_cento < 0 ? SEM_AVISO : por_cento * 2 + atomic_load(&s_aviso_pausa);
    if (agora == antes) {
        return;
    }
    antes = agora;
    lv_obj_set_hidden(s_envio, por_cento < 0);
    if (por_cento >= 0) {
        lv_label_set_text_fmt(s_envio, "%s %d%%", agora & 1 ? LV_SYMBOL_PAUSE : LV_SYMBOL_DOWNLOAD, por_cento);
    }
}

static uint32_t proximo_passo(int64_t agora)
{
    uint8_t i;
    if (!s_ligado || !s_a_vista) {
        return PASSO_LONGE_MS;
    }
    if (xQueuePeek(s_prontas, &i, 0) == pdTRUE) {
        return (uint32_t)LV_CLAMP(1, (s_telas[i].devido - agora + 999) / 1000, PASSO_MS);
    }
    return s_frente >= 0 && s_telas[s_frente].ultima && s_telas[s_frente].modo != PERS_UMA_VEZ ? PASSO_PARADO_MS : PASSO_MS;
}

static bool tem_personagem(void);
static void ao_escolher(int item);

static void relogio(lv_timer_t *timer)
{
    const int fase = atomic_load(&s_fase);
    if (fase == PRONTO) {
        ligar();
    } else if (fase == SOLTANDO) {
        desligar();
    }
    mostrar_rosto(!s_ligado && !atomic_load(&s_trocando));
    const int64_t agora = esp_timer_get_time();
    const bool pagina = pagina_a_vista();
    if (lista_aberta() && (!pagina || muse_state_mode(NULL) != MUSE_MODE_IDLE || lv_display_get_inactive_time(s_tela) > LISTA_ABERTA_MS)) {
        lista_fechar();
    }
    if (!atomic_load(&s_trocando) && atomic_exchange(&s_lista_mudou, false) && lista_aberta()) {
        if (tem_personagem()) {
            lista_abrir(s_pagina, atomic_load(&s_atual), ao_escolher);
        } else {
            lista_fechar();
        }
    }
    mostrar_aviso();
    if (s_ligado) {
        const tela_t *t = s_frente >= 0 ? &s_telas[s_frente] : NULL;
        if (t && t->ultima && t->modo == PERS_UMA_VEZ && t->pedido == atomic_load(&s_pedido) && agora >= t->devido + t->duracao) {
            s_acabou = true;
            s_reacao = PERS_PARADO;
        }
        const pers_momento_t momento = momento_do_muse(agora);
        static pers_momento_t antes;
        if (momento != antes) {
            antes = momento;
            s_acabou = false;
        }
        const bool a_vista = pagina && !lista_aberta();
        const pers_momento_t mostrar = s_acabou ? PERS_PARADO : momento;
        if (mostrar != s_momento) {
            mudar_momento(mostrar);
        }
        if (a_vista != s_a_vista) {
            ficar_a_vista(a_vista);
        }
        if (a_vista) {
            avancar(agora);
        }
        vestir_textos();
    }
    lv_timer_set_period(timer, proximo_passo(agora));
}

static void ao_escolher(int item)
{
    atomic_store(&s_troca, item);
    xTaskNotifyGive(s_tarefa);
}

static bool tem_personagem(void)
{
    int ordem[GUARDA_ITENS];
    for (int n = guarda_em_ordem(ordem); n; n--) {
        guarda_item_t g;
        if (guarda_ver(ordem[n - 1], &g) && g.serve) {
            return true;
        }
    }
    return false;
}

// O volume e os deslizes entre páginas são da Meta: ela não deixa chegar aqui o toque que virou arrasto.
static void ao_tocar(lv_event_t *e)
{
    if (lv_event_get_target(e) != lv_event_get_current_target(e) || muse_state_mode(NULL) != MUSE_MODE_IDLE || !pagina_a_vista() || lista_aberta()) {
        return;
    }
    if (lv_event_get_code(e) == LV_EVENT_LONG_PRESSED) {
        if (atomic_load(&s_guarda_lida) && tem_personagem()) {
            lista_abrir(s_pagina, atomic_load(&s_atual), ao_escolher);
            lv_indev_wait_release(lv_indev_active());   // soltar o dedo não escolhe a linha que apareceu embaixo dele
        }
        return;
    }
    if (!s_ligado) {
        return;
    }
    const int64_t agora = esp_timer_get_time();
    const bool segundo = s_toque && agora - s_toque < TOQUE_DUPLO_US;
    s_toque = segundo ? 0 : agora;
    s_reacao = segundo ? PERS_TOQUE_DUPLO : PERS_TOQUE;
    s_acabou = false;
    mudar_momento(s_reacao);
    lv_timer_ready(s_relogio);
}

/* ---- a imagem: o LVGL pede em faixas, de duas tarefas ao mesmo tempo, cada uma com a sua. Durante um desenho a frente não muda ---- */

static lv_result_t dec_info(lv_image_decoder_t *dec, lv_image_decoder_dsc_t *dsc, lv_image_header_t *header)
{
    (void)dec;
    if (dsc->src != &s_fonte) {
        return LV_RESULT_INVALID;
    }
    *header = s_fonte.header;
    return LV_RESULT_OK;
}

static lv_result_t dec_abrir(lv_image_decoder_t *dec, lv_image_decoder_dsc_t *dsc)
{
    (void)dec;
    for (int i = 0; i < FAIXAS; i++) {
        if (!s_faixa_ocupada[i]) {
            s_faixa_ocupada[i] = true;
            dsc->user_data = s_faixas[i];
            return LV_RESULT_OK;
        }
    }
    return LV_RESULT_INVALID;
}

static void dec_fechar(lv_image_decoder_t *dec, lv_image_decoder_dsc_t *dsc)
{
    (void)dec;
    for (int i = 0; i < FAIXAS; i++) {
        if (s_faixas[i] == dsc->user_data) {
            s_faixa_ocupada[i] = false;
        }
    }
}

// Amplia uma linha de RGB565 para a ordem de bytes do painel, a partir da coluna x da imagem ampliada.
static void ampliar(uint16_t *d, const uint16_t *s, int x, int w)
{
    const int vezes = s_ampliacao;
    int i = 0, falta = vezes - x % vezes;
    s += x / vezes;
    if (vezes == 2) {
        if (falta == 1) {
            d[i++] = __builtin_bswap16(*s++);
        }
        // Dois pixels por escrita, quando o destino está alinhado.
        for (; !((uintptr_t)&d[i] & 3) && i + 1 < w; i += 2) {
            const uint32_t v = __builtin_bswap16(*s++);
            *(uint32_t *)&d[i] = v << 16 | v;
        }
        falta = 2;
    }
    for (; i < w; s++, falta = vezes) {
        const uint16_t v = __builtin_bswap16(*s);
        for (; falta && i < w; falta--) {
            d[i++] = v;
        }
    }
}

static lv_result_t dec_faixa(lv_image_decoder_t *dec, lv_image_decoder_dsc_t *dsc, const lv_area_t *tudo, lv_area_t *pedaco)
{
    (void)dec;
    const int32_t y1 = pedaco->y1 == LV_COORD_MIN ? tudo->y1 : pedaco->y2 + 1;
    if (y1 > tudo->y2) {
        return LV_RESULT_INVALID;
    }
    const int32_t y2 = LV_MIN(y1 + FAIXA_LINHAS - 1, tudo->y2), w = lv_area_get_width(tudo);
    lv_draw_buf_t *buf = lv_draw_buf_reshape(dsc->user_data, LV_COLOR_FORMAT_RGB565_SWAPPED, w, y2 - y1 + 1, LV_STRIDE_AUTO);
    if (!buf) {
        return LV_RESULT_INVALID;
    }
    uint8_t *d = buf->data;
    for (int32_t y = y1; y <= y2; y++, d += buf->header.stride) {
        if (s_frente < 0) {
            memset(d, 0, w * 2);
        } else if (y > y1 && y % s_ampliacao) {
            memcpy(d, d - buf->header.stride, w * 2);
        } else {
            ampliar((uint16_t *)d, s_telas[s_frente].px + y / s_ampliacao * largura(), tudo->x1, w);
        }
    }
    *pedaco = (lv_area_t){tudo->x1, y1, tudo->x2, y2};
    dsc->decoded = buf;
    return LV_RESULT_OK;
}

void personagem_iniciar(lv_display_t *tela, lv_obj_t *rosto, lv_obj_t *legenda, lv_obj_t *resposta)
{
    s_tela = tela;
    s_rosto = rosto;
    s_pagina = lv_obj_get_parent(rosto);
    s_textos[0] = legenda;
    s_textos[1] = resposta;
    s_livres = xQueueCreate(TELAS, 1);
    s_prontas = xQueueCreate(TELAS, 1);
    s_soltou = xSemaphoreCreateBinary();
    s_servico_feito = xSemaphoreCreateBinary();
    s_telas = heap_caps_calloc(TELAS, sizeof(*s_telas), NA_PSRAM);
    lv_image_decoder_t *dec = lv_image_decoder_create();
    bool certo = s_livres && s_prontas && s_soltou && s_servico_feito && s_telas && dec;
    for (int i = 0; i < FAIXAS && certo; i++) {
        s_faixas[i] = lv_draw_buf_create(lv_display_get_horizontal_resolution(tela), FAIXA_LINHAS, LV_COLOR_FORMAT_RGB565_SWAPPED, LV_STRIDE_AUTO);
        certo = s_faixas[i];
    }
    if (!certo || xTaskCreatePinnedToCoreWithCaps(tarefa, "personagem", 6144, NULL, 1, &s_tarefa, tskNO_AFFINITY, NA_PSRAM) != pdPASS) {
        ESP_LOGE(TAG, "sem memória para começar: fica o rosto do Muse");
        return;
    }
    s_fonte.header.magic = LV_IMAGE_HEADER_MAGIC;
    s_fonte.header.cf = LV_COLOR_FORMAT_RGB565_SWAPPED;
    s_fonte.header.w = s_fonte.header.h = 2;
    s_fonte.header.stride = 4;
    s_fonte.data = (const uint8_t *)&s_fonte;   // o LVGL ignora fonte sem dados
    lv_image_decoder_set_info_cb(dec, dec_info);
    lv_image_decoder_set_open_cb(dec, dec_abrir);
    lv_image_decoder_set_get_area_cb(dec, dec_faixa);
    lv_image_decoder_set_close_cb(dec, dec_fechar);

    s_img = lv_image_create(s_pagina);
    lv_obj_set_clickable(s_img, false);
    lv_obj_set_hidden(s_img, true);
    lv_obj_move_to_index(s_img, lv_obj_get_index(rosto) + 1);   // acima do rosto, abaixo dos textos e do anel
    for (int i = 0; i < 2; i++) {
        lv_obj_set_style_bg_color(s_textos[i], lv_color_black(), 0);
        lv_obj_set_style_radius(s_textos[i], 12, 0);
    }
    lv_obj_t *const tocaveis[] = {rosto, s_pagina};
    for (int i = 0; i < 2; i++) {
        lv_obj_add_event_cb(tocaveis[i], ao_tocar, LV_EVENT_SHORT_CLICKED, NULL);
        lv_obj_add_event_cb(tocaveis[i], ao_tocar, LV_EVENT_LONG_PRESSED, NULL);
    }
    // Do lado oposto ao do botão de desligar, onde não há ícone nem legenda.
    s_envio = lv_label_create(s_pagina);
    lv_obj_set_style_text_font(s_envio, &lv_font_montserrat_16, 0);
    lv_obj_set_style_text_color(s_envio, lv_color_hex(0xf2efff), 0);
    lv_obj_align(s_envio, LV_ALIGN_CENTER, -130, 125);
    lv_obj_set_hidden(s_envio, true);
    medida_iniciar(tela);
    cabo_iniciar();
    s_relogio = lv_timer_create(relogio, PASSO_LONGE_MS, NULL);
}

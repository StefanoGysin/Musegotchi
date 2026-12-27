// Monta a lista a cada abertura, com os personagens que servem naquela hora. Quem a deixa aberta a abre de novo se eles mudarem. Quem decide quando ela pode abrir e quando
// precisa fechar é personagem.c.
#include "personagem_lista.h"

#include "personagem_guarda.h"

#define VOLTAR (-3)
#define COR_TEXTO 0xf2efff
#define COR_TITULO 0x8b84a8
#define COR_LINHA 0x1d1733
#define COR_ATUAL 0x4b3787
#define COR_APERTADA 0x7a5cd0

LV_FONT_DECLARE(muse_font_pt_20)

static lv_obj_t *s_lista;
static void (*s_ao_escolher)(int item);
static lv_font_t s_fonte;

bool lista_aberta(void)
{
    return s_lista;
}

void lista_fechar(void)
{
    if (s_lista) {
        // O toque que fecha ainda está sendo atendido por uma linha dela.
        lv_obj_set_hidden(s_lista, true);
        lv_obj_delete_async(s_lista);
        s_lista = NULL;
    }
}

static void ao_tocar(lv_event_t *e)
{
    const int item = (int)(intptr_t)lv_event_get_user_data(e);
    if (!s_lista) {
        return;
    }
    lista_fechar();
    if (item != VOLTAR) {
        s_ao_escolher(item);
    }
}

static lv_obj_t *botao(lv_obj_t *onde, const char *texto, int item, bool atual)
{
    lv_obj_t *b = lv_obj_create(onde);
    lv_obj_remove_style_all(b);
    lv_obj_set_scrollable(b, false);
    lv_obj_set_size(b, LV_PCT(100), 62);
    lv_obj_set_style_radius(b, 18, 0);
    lv_obj_set_style_pad_hor(b, 20, 0);
    lv_obj_set_style_bg_opa(b, LV_OPA_COVER, 0);
    lv_obj_set_style_bg_color(b, lv_color_hex(atual ? COR_ATUAL : COR_LINHA), 0);
    lv_obj_set_style_bg_color(b, lv_color_hex(COR_APERTADA), LV_STATE_PRESSED);
    lv_obj_add_event_cb(b, ao_tocar, LV_EVENT_SHORT_CLICKED, (void *)(intptr_t)item);
    if (atual) {
        lv_obj_t *marca = lv_label_create(b);
        lv_obj_set_style_text_font(marca, &s_fonte, 0);
        lv_obj_set_style_text_color(marca, lv_color_hex(COR_TEXTO), 0);
        lv_label_set_text_static(marca, LV_SYMBOL_OK);
        lv_obj_align(marca, LV_ALIGN_RIGHT_MID, 0, 0);
    }
    lv_obj_t *t = lv_label_create(b);
    lv_obj_set_style_text_font(t, &s_fonte, 0);
    lv_obj_set_style_text_color(t, lv_color_hex(COR_TEXTO), 0);
    lv_label_set_long_mode(t, LV_LABEL_LONG_MODE_DOTS);
    lv_obj_set_width(t, LV_PCT(atual ? 86 : 100));
    lv_obj_set_height(t, lv_font_get_line_height(&s_fonte));
    lv_label_set_text(t, texto);
    lv_obj_align(t, LV_ALIGN_LEFT_MID, 0, 0);
    return b;
}

void lista_abrir(lv_obj_t *pagina, int atual, void (*ao_escolher)(int item))
{
    lista_fechar();
    s_ao_escolher = ao_escolher;
    s_fonte = lv_font_montserrat_20;
    s_fonte.fallback = &muse_font_pt_20;   // os nomes podem ter acento

    s_lista = lv_obj_create(pagina);
    lv_obj_remove_style_all(s_lista);
    lv_obj_set_scrollable(s_lista, false);
    lv_obj_set_size(s_lista, LV_PCT(100), LV_PCT(100));
    lv_obj_set_style_bg_color(s_lista, lv_color_black(), 0);
    lv_obj_set_style_bg_opa(s_lista, LV_OPA_COVER, 0);

    lv_obj_t *titulo = lv_label_create(s_lista);
    lv_obj_set_style_text_font(titulo, &s_fonte, 0);
    lv_obj_set_style_text_color(titulo, lv_color_hex(COR_TITULO), 0);
    lv_label_set_text_static(titulo, "Personagens");
    lv_obj_align(titulo, LV_ALIGN_TOP_MID, 0, 42);

    // As medidas cabem no círculo de 466 pixels da 1.75C, acima das bolinhas que mostram a página.
    lv_obj_t *rolo = lv_obj_create(s_lista);
    lv_obj_remove_style_all(rolo);
    lv_obj_set_size(rolo, 348, 278);
    lv_obj_set_style_pad_hor(rolo, 14, 0);
    lv_obj_align(rolo, LV_ALIGN_TOP_MID, 0, 80);
    lv_obj_set_flex_flow(rolo, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(rolo, 10, 0);
    lv_obj_set_scroll_dir(rolo, LV_DIR_VER);
    lv_obj_set_style_width(rolo, 5, LV_PART_SCROLLBAR);
    lv_obj_set_style_radius(rolo, 3, LV_PART_SCROLLBAR);
    lv_obj_set_style_bg_opa(rolo, LV_OPA_COVER, LV_PART_SCROLLBAR);
    lv_obj_set_style_bg_color(rolo, lv_color_hex(COR_APERTADA), LV_PART_SCROLLBAR);

    lv_obj_t *marcada = NULL;
    int ordem[GUARDA_ITENS];
    const int n = guarda_em_ordem(ordem);
    for (int k = 0; k < n; k++) {
        const int i = ordem[k];
        guarda_item_t g;
        if (guarda_ver(i, &g) && g.serve) {
            lv_obj_t *b = botao(rolo, g.cab.nome, i, i == atual);
            marcada = i == atual ? b : marcada;
        }
    }
    lv_obj_t *rosto = botao(rolo, "Rosto do Muse", GUARDA_ROSTO, atual == GUARDA_ROSTO);
    lv_obj_update_layout(s_lista);
    // A barra fica sempre à vista quando há mais linhas do que cabem.
    lv_obj_set_scrollbar_mode(rolo, lv_obj_get_scroll_bottom(rolo) > 0 ? LV_SCROLLBAR_MODE_ON : LV_SCROLLBAR_MODE_OFF);
    lv_obj_scroll_to_view(marcada ? marcada : rosto, LV_ANIM_OFF);

    lv_obj_t *voltar = botao(s_lista, "Voltar", VOLTAR, false);
    lv_obj_set_size(voltar, 130, 48);
    lv_obj_align(voltar, LV_ALIGN_TOP_MID, 0, 374);
    lv_obj_t *texto = lv_obj_get_child(voltar, 0);
    lv_obj_set_style_text_align(texto, LV_TEXT_ALIGN_CENTER, 0);
}

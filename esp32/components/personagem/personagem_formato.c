// Conferência e montagem do arquivo de personagem. O arquivo pode vir cortado, trocado ou gravado por outra versão:
// aqui se decide se ele serve, e quem usa pers_montar não precisa conferir mais nada.
#include "personagem_formato.h"

#include <string.h>

// O arquivo é little-endian e as tabelas são usadas no lugar, como todos os alvos e computadores daqui permitem.
#define CONFERIR_TAMANHO(tipo, bytes) _Static_assert(sizeof(tipo) == (bytes), "a linha da tabela é usada como está no arquivo")
CONFERIR_TAMANHO(pers_paleta_t, 8);
CONFERIR_TAMANHO(pers_imagem_t, 16);
CONFERIR_TAMANHO(pers_quadro_t, 12);
CONFERIR_TAMANHO(pers_parte_t, 8);
CONFERIR_TAMANHO(pers_gesto_t, 28);

#define VERSAO 1
#define LADO_DA_IMAGEM 510           // com mais, os trechos de uma linha podem não caber num byte
#define LONGE 4096                   // nenhuma posição passa disso, e as somas cabem em int16_t
#define DURACAO_MINIMA_US 1000
#define DURACAO_MAXIMA_US 60000000
#define NENHUM 0xFFFF
#define DO_GESTO 0xFF

uint32_t pers_crc32(uint32_t crc, const void *dados, size_t n)
{
    static const uint32_t meio[16] = {
        0x00000000, 0x1db71064, 0x3b6e20c8, 0x26d930ac, 0x76dc4190, 0x6b6b51f4, 0x4db26158, 0x5005713c,
        0xedb88320, 0xf00f9344, 0xd6d6a3e8, 0xcb61b38c, 0x9b64c2b0, 0x86d3d2d4, 0xa00ae278, 0xbdbdf21c,
    };
    const uint8_t *b = dados;
    crc = ~crc;
    while (n--) {
        crc ^= *b++;
        crc = crc >> 4 ^ meio[crc & 15];
        crc = crc >> 4 ^ meio[crc & 15];
    }
    return ~crc;
}

static uint16_t u16(const uint8_t *b, int onde)
{
    uint16_t v;
    memcpy(&v, b + onde, sizeof(v));
    return v;
}

static uint32_t u32(const uint8_t *b, int onde)
{
    uint32_t v;
    memcpy(&v, b + onde, sizeof(v));
    return v;
}

// O tamanho do arquivo sai das contagens. Em 64 bits, nenhuma soma dá a volta.
static uint64_t tamanho_de(const pers_cabecalho_t *c)
{
    return PERS_CABECALHO + (uint64_t)c->paletas * sizeof(pers_paleta_t) + (uint64_t)c->cores * 4 + (uint64_t)c->imagens * sizeof(pers_imagem_t) +
           (uint64_t)c->quadros * sizeof(pers_quadro_t) + (uint64_t)c->partes * sizeof(pers_parte_t) + (uint64_t)c->gestos * sizeof(pers_gesto_t) +
           (uint64_t)c->momentos * 4 + c->pixels;
}

const char *pers_ler_cabecalho(const void *bytes, uint32_t maximo, pers_cabecalho_t *cab)
{
    const uint8_t *b = bytes;
    if (memcmp(b, "MGPC", 4)) {
        return "não é um arquivo de personagem";
    }
    if (u16(b, 4) != VERSAO || u16(b, 6) != PERS_CABECALHO) {
        return "versão que este firmware não conhece";
    }
    if (u32(b, PERS_CABECALHO - 4) != pers_crc32(0, b, PERS_CABECALHO - 4)) {
        return "cabeçalho danificado (CRC)";
    }
    memset(cab, 0, sizeof(*cab));
    cab->tamanho = u32(b, 8);
    cab->crc = u32(b, 12);
    memcpy(cab->nome, b + 16, PERS_NOME);
    memcpy(&cab->caixa, b + 64, sizeof(cab->caixa));
    // A parte inteira e os décimos. O arquivo de antes dos décimos tem zero neles.
    const int decimos = b[72] * 10 + b[73];
    cab->descanso_s = u16(b, 74);
    cab->desvio_x = (int16_t)u16(b, 100);
    cab->desvio_y = (int16_t)u16(b, 102);
    cab->paletas = u16(b, 76);
    cab->imagens = u16(b, 78);
    cab->gestos = u16(b, 80);
    cab->momentos = u16(b, 82);
    cab->cores = u32(b, 84);
    cab->quadros = u32(b, 88);
    cab->partes = u32(b, 92);
    cab->pixels = u32(b, 96);
    if (!cab->nome[0] || cab->nome[PERS_NOME - 1]) {
        return "nome inválido";
    }
    const pers_caixa_t *c = &cab->caixa;
    if (c->x0 < -LONGE || c->y0 < -LONGE || c->x1 > LONGE || c->y1 > LONGE || c->x0 >= c->x1 || c->y0 >= c->y1 || b[73] > 9 ||
        decimos < PERS_DECIMOS_MINIMO || decimos > PERS_DECIMOS_MAXIMO ||
        cab->desvio_x < -PERS_DESVIO_MAXIMO || cab->desvio_x > PERS_DESVIO_MAXIMO || cab->desvio_y < -PERS_DESVIO_MAXIMO || cab->desvio_y > PERS_DESVIO_MAXIMO) {
        return "medidas fora do limite";
    }
    cab->decimos = (uint8_t)decimos;
    if (tamanho_de(cab) != cab->tamanho) {
        return "tamanho não bate com as contagens";
    }
    if (cab->tamanho > maximo) {
        return "não cabe no espaço em que está";
    }
    return NULL;
}

// Cada linha diz quantos trechos tem. Cada trecho diz quanto pular, quantos pixels vêm e o índice deles na paleta.
static bool imagem_serve(const uint8_t *p, const uint8_t *fim, const pers_imagem_t *im, uint32_t n_cores)
{
    for (int y = 0; y < im->altura; y++) {
        if (p == fim) {
            return false;
        }
        uint32_t x = 0;
        for (int trechos = *p++; trechos; trechos--) {
            if (fim - p < 2) {
                return false;
            }
            const uint32_t n = p[1];
            x += p[0] + n;
            p += 2;
            if (x > im->largura || (uint32_t)(fim - p) < n) {
                return false;
            }
            for (uint32_t i = 0; i < n; i++) {
                if (p[i] >= n_cores) {
                    return false;
                }
            }
            p += n;
        }
    }
    return p == fim;
}

const char *pers_abrir(const void *arquivo, size_t n, pers_t *p)
{
    memset(p, 0, sizeof(*p));
    if ((uintptr_t)arquivo % 4) {
        return "fora do alinhamento de 4 bytes";
    }
    if (n < PERS_CABECALHO) {
        return "menor que o cabeçalho";
    }
    const char *motivo = pers_ler_cabecalho(arquivo, n > UINT32_MAX ? UINT32_MAX : (uint32_t)n, &p->cab);
    if (motivo) {
        return motivo;
    }
    const pers_cabecalho_t *c = &p->cab;
    const uint8_t *b = (const uint8_t *)arquivo + PERS_CABECALHO;
    if (pers_crc32(0, b, c->tamanho - PERS_CABECALHO) != c->crc) {
        return "conteúdo danificado (CRC)";
    }
    p->paletas = (const pers_paleta_t *)b;
    b += c->paletas * sizeof(pers_paleta_t);
    p->cores = (const uint32_t *)b;
    b += c->cores * 4;
    p->imagens = (const pers_imagem_t *)b;
    b += c->imagens * sizeof(pers_imagem_t);
    p->quadros = (const pers_quadro_t *)b;
    b += c->quadros * sizeof(pers_quadro_t);
    p->partes = (const pers_parte_t *)b;
    b += c->partes * sizeof(pers_parte_t);
    p->gestos = (const pers_gesto_t *)b;
    b += c->gestos * sizeof(pers_gesto_t);
    p->momentos = b;
    b += c->momentos * 4;
    p->pixels = b;

    for (uint32_t i = 0; i < c->paletas; i++) {
        const pers_paleta_t *pal = &p->paletas[i];
        if (!pal->n || pal->n > 256 || pal->cor > c->cores || pal->n > c->cores - pal->cor) {
            return "paleta fora da tabela de cores";
        }
        for (uint32_t k = 0; k < pal->n && !pal->alfa_parcial; k++) {
            if (p->cores[pal->cor + k] >> 16 != 255) {
                return "paleta opaca com cor transparente";
            }
        }
    }
    for (uint32_t i = 0; i < c->imagens; i++) {
        const pers_imagem_t *im = &p->imagens[i];
        if (!im->largura || !im->altura || im->largura > LADO_DA_IMAGEM || im->altura > LADO_DA_IMAGEM || im->paleta >= c->paletas) {
            return "imagem com medida ou paleta inválida";
        }
        if (im->inicio > c->pixels || im->bytes > c->pixels - im->inicio ||
            !imagem_serve(p->pixels + im->inicio, p->pixels + im->inicio + im->bytes, im, p->paletas[im->paleta].n)) {
            return "imagem com trechos inválidos";
        }
    }
    for (uint32_t i = 0; i < c->partes; i++) {
        const pers_parte_t *r = &p->partes[i];
        if (r->imagem >= c->imagens || r->x < -LONGE || r->x > LONGE || r->y < -LONGE || r->y > LONGE) {
            return "receita com imagem ou posição inválida";
        }
    }
    for (uint32_t i = 0; i < c->quadros; i++) {
        const pers_quadro_t *q = &p->quadros[i];
        if (q->duracao_us < DURACAO_MINIMA_US || q->duracao_us > DURACAO_MAXIMA_US || q->n > PERS_PARTES || q->parte > c->partes ||
            q->n > c->partes - q->parte) {
            return "quadro com duração ou peças inválidas";
        }
    }
    for (uint32_t i = 0; i < c->gestos; i++) {
        const pers_gesto_t *g = &p->gestos[i];
        if (!g->n || !g->ciclo || g->ciclo > g->n || g->quadro > c->quadros || g->n > c->quadros - g->quadro || g->modo > PERS_ULTIMO ||
            g->nome[sizeof(g->nome) - 1]) {
            return "gesto inválido";
        }
    }
    for (uint32_t i = 0; i < c->momentos; i++) {
        const uint16_t gesto = u16(p->momentos, i * 4);
        const uint8_t modo = p->momentos[i * 4 + 2];
        if ((gesto != NENHUM && gesto >= c->gestos) || (modo != DO_GESTO && modo > PERS_ULTIMO)) {
            return "momento com gesto inválido";
        }
    }
    if (!c->momentos || u16(p->momentos, 0) == NENHUM) {
        return "falta o gesto de parado";
    }
    return NULL;
}

const pers_gesto_t *pers_gesto(const pers_t *p, pers_momento_t momento, pers_modo_t *modo)
{
    const bool tem = (uint32_t)momento < p->cab.momentos && u16(p->momentos, momento * 4) != NENHUM;
    const uint8_t *linha = p->momentos + (tem ? momento * 4 : 0);
    const pers_gesto_t *g = &p->gestos[u16(linha, 0)];
    *modo = !tem ? PERS_REPETIR : linha[2] == DO_GESTO ? (pers_modo_t)g->modo : (pers_modo_t)linha[2];
    return g;
}

int pers_seguinte(const pers_gesto_t *gesto, pers_modo_t modo, int n)
{
    if (modo == PERS_REPETIR) {
        return gesto->ciclo == 1 ? -1 : (n + 1) % gesto->ciclo;
    }
    return n + 1 < gesto->n ? n + 1 : -1;
}

pers_caixa_t pers_caixa_da_parte(const pers_t *p, const pers_parte_t *parte)
{
    const pers_imagem_t *im = &p->imagens[parte->imagem];
    return (pers_caixa_t){parte->x, parte->y, (int16_t)(parte->x + im->largura), (int16_t)(parte->y + im->altura)};
}

static inline uint32_t misturar_canal(uint32_t frente, uint32_t fundo, uint32_t alfa)
{
    const uint32_t v = frente * alfa + fundo * (255 - alfa) + 128;
    return (v + (v >> 8)) >> 8;
}

static uint16_t misturar(uint32_t cor, uint32_t fundo)
{
    const uint32_t alfa = cor >> 16;
    return (uint16_t)(misturar_canal(cor >> 11 & 31, fundo >> 11, alfa) << 11 | misturar_canal(cor >> 5 & 63, fundo >> 5 & 63, alfa) << 5 |
                      misturar_canal(cor & 31, fundo & 31, alfa));
}

static void montar_parte(const pers_t *p, const pers_parte_t *r, uint16_t *tela, int largura, int altura, int px, int py)
{
    const pers_imagem_t *im = &p->imagens[r->imagem];
    const pers_paleta_t *pal = &p->paletas[im->paleta];
    const uint32_t *cores = p->cores + pal->cor;
    const uint8_t *b = p->pixels + im->inicio;
    const int passo = r->espelhada ? -1 : 1, borda = r->espelhada ? px + im->largura - 1 : px;
    // A peça inteira dentro da tela dispensa conferir cada pixel.
    const bool dentro = px >= 0 && px + im->largura <= largura;
    for (int y = py; y < py + im->altura && y < altura; y++) {
        const bool visivel = y >= 0;
        uint16_t *linha = tela + (visivel ? (ptrdiff_t)y * largura : 0);
        int x = borda;
        for (int trechos = *b++; trechos; trechos--) {
            x += *b++ * passo;
            const int n = *b++;
            if (!visivel) {
                b += n;
                continue;
            }
            if (dentro && !pal->alfa_parcial) {
                for (int i = 0; i < n; i++, x += passo) {
                    linha[x] = (uint16_t)cores[*b++];
                }
                continue;
            }
            for (int i = 0; i < n; i++, x += passo) {
                const uint32_t cor = cores[*b++];
                if (x >= 0 && x < largura) {
                    linha[x] = cor >> 16 == 255 ? (uint16_t)cor : misturar(cor, linha[x]);
                }
            }
        }
    }
}

void pers_montar(const pers_t *p, const pers_quadro_t *quadro, uint16_t *tela, int largura, int altura, int pe_x, int pe_y)
{
    for (int i = 0; i < quadro->n; i++) {
        const pers_parte_t *r = &p->partes[quadro->parte + i];
        montar_parte(p, r, tela, largura, altura, pe_x + r->x, pe_y + r->y);
    }
}

bool pers_cruzam(uint32_t inicio_a, uint32_t bytes_a, uint32_t inicio_b, uint32_t bytes_b)
{
    return (uint64_t)inicio_a + bytes_a > inicio_b && (uint64_t)inicio_b + bytes_b > inicio_a;
}

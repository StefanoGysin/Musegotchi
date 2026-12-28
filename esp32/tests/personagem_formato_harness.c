// Abre a amostra de personagem inteira e estragada de todo jeito. O que é inválido tem que ser recusado, e o que passa
// tem que ser montado sem escrever fora da tela: as telas têm o tamanho exato, e o sanitizador acusa o resto.
// Uso: harness <arquivo.mgp> <quadros.txt>
#include "personagem_formato.h"

#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static uint8_t *original;
static size_t tamanho;

static uint32_t ler32(const uint8_t *b, size_t onde) { uint32_t v; memcpy(&v, b + onde, 4); return v; }
static uint32_t ler16(const uint8_t *b, size_t onde) { uint16_t v; memcpy(&v, b + onde, 2); return v; }

static void refazer_crcs(uint8_t *b)
{
    uint32_t crc = pers_crc32(0, b + PERS_CABECALHO, tamanho - PERS_CABECALHO);
    memcpy(b + 12, &crc, 4);
    crc = pers_crc32(0, b, PERS_CABECALHO - 4);
    memcpy(b + PERS_CABECALHO - 4, &crc, 4);
}

static uint8_t *copiar(size_t n)
{
    uint8_t *b = malloc(n ? n : 1);
    assert(b);
    memcpy(b, original, n);
    return b;
}

static uint16_t *montar(const pers_t *p, const pers_quadro_t *q, int largura, int altura, int pe_x, int pe_y)
{
    uint16_t *tela = calloc((size_t)largura * altura, sizeof(*tela));
    assert(tela);
    pers_montar(p, q, tela, largura, altura, pe_x, pe_y);
    return tela;
}

static void conferir_quadros(const pers_t *p, const char *caminho)
{
    const int largura = p->cab.caixa.x1 - p->cab.caixa.x0, altura = p->cab.caixa.y1 - p->cab.caixa.y0;
    FILE *f = fopen(caminho, "r");
    assert(f);
    uint32_t quadros = 0;
    for (uint32_t g = 0; g < p->cab.gestos; g++) {
        for (int k = 0; k < p->gestos[g].n; k++, quadros++) {
            char nome[16];
            unsigned direcao, numero, duracao, crc;
            assert(fscanf(f, "%15s %u %u %u %x", nome, &direcao, &numero, &duracao, &crc) == 5);
            const pers_quadro_t *q = &p->quadros[p->gestos[g].quadro + k];
            assert(!strcmp(nome, p->gestos[g].nome) && direcao == p->gestos[g].direcao && numero == (unsigned)k && duracao == q->duracao_us);
            uint16_t *tela = montar(p, q, largura, altura, -p->cab.caixa.x0, -p->cab.caixa.y0);
            assert(pers_crc32(0, tela, (size_t)largura * altura * 2) == crc);
            free(tela);
            for (int i = 0; i < q->n; i++) {
                const pers_caixa_t c = pers_caixa_da_parte(p, &p->partes[q->parte + i]);
                assert(c.x0 >= p->cab.caixa.x0 && c.y0 >= p->cab.caixa.y0 && c.x1 <= p->cab.caixa.x1 && c.y1 <= p->cab.caixa.y1);
            }
        }
    }
    assert(quadros == p->cab.quadros && fgetc(f) != EOF && fgetc(f) == EOF);
    fclose(f);
    printf("%u quadros iguais aos do painel\n", (unsigned)quadros);
}

// Uma tela menor mostra o mesmo pedaço que a inteira.
static void conferir_corte(const pers_t *p)
{
    const int largura = p->cab.caixa.x1 - p->cab.caixa.x0, altura = p->cab.caixa.y1 - p->cab.caixa.y0;
    const pers_quadro_t *q = &p->quadros[p->cab.quadros - 1];
    uint16_t *inteira = montar(p, q, largura, altura, -p->cab.caixa.x0, -p->cab.caixa.y0);
    const int w = largura / 2, h = altura / 2;
    for (int dy = 0; dy <= altura - h; dy++) {
        for (int dx = 0; dx <= largura - w; dx++) {
            uint16_t *pedaco = montar(p, q, w, h, -p->cab.caixa.x0 - dx, -p->cab.caixa.y0 - dy);
            for (int y = 0; y < h; y++) {
                assert(!memcmp(pedaco + y * w, inteira + (y + dy) * largura + dx, (size_t)w * 2));
            }
            free(pedaco);
        }
    }
    free(inteira);
}

static void recusar_cortado_e_trocado(void)
{
    pers_t p;
    for (size_t n = 0; n < tamanho; n++) {
        uint8_t *b = copiar(n);
        assert(pers_abrir(b, n, &p));
        free(b);
    }
    uint8_t *b = copiar(tamanho);
    for (size_t i = 0; i < tamanho; i++) {
        for (int bit = 1; bit < 256; bit <<= 7) {
            b[i] ^= (uint8_t)bit;
            assert(pers_abrir(b, tamanho, &p));
            b[i] ^= (uint8_t)bit;
        }
    }
    assert(!pers_abrir(b, tamanho, &p));
    free(b);
}

// Os CRCs são refeitos, então só a conferência do conteúdo pode recusar.
static void recusar(size_t onde, int bytes, uint32_t valor, const char *motivo)
{
    uint8_t *b = copiar(tamanho);
    pers_t p;
    memcpy(b + onde, &valor, (size_t)bytes);
    refazer_crcs(b);
    const char *veio = pers_abrir(b, tamanho, &p);
    if (!veio || !strstr(veio, motivo)) {
        printf("byte %u com %u: esperava “%s”, veio “%s”\n", (unsigned)onde, (unsigned)valor, motivo, veio ? veio : "aceito");
        exit(1);
    }
    free(b);
}

static void recusar_conteudo_invalido(void)
{
    const uint32_t paletas = ler16(original, 76), imagens = ler16(original, 78), gestos = ler16(original, 80), cores = ler32(original, 84),
                   quadros = ler32(original, 88), partes = ler32(original, 92), pixels = ler32(original, 96);
    const size_t t_paletas = PERS_CABECALHO, t_cores = t_paletas + paletas * 8, t_imagens = t_cores + cores * 4, t_quadros = t_imagens + imagens * 16,
                 t_partes = t_quadros + quadros * 12, t_gestos = t_partes + partes * 8, t_momentos = t_gestos + gestos * 28,
                 t_pixels = tamanho - pixels;
    recusar(0, 1, 'X', "não é um arquivo");
    recusar(4, 2, 2, "versão");
    recusar(16, 1, 0, "nome");
    recusar(63, 1, 'x', "nome");
    recusar(64, 2, 9000, "medidas");
    recusar(68, 2, 9000, "medidas");
    recusar(72, 2, 0, "medidas");
    recusar(72, 2, 0x0900, "medidas");      // 0,9
    recusar(72, 2, 0x0104, "medidas");      // 4,1
    recusar(72, 2, 5, "medidas");
    recusar(72, 2, 0x0a02, "medidas");      // dez décimos
    for (int campo = 100; campo < 104; campo += 2) {
        recusar((size_t)campo, 2, 201, "medidas");
        recusar((size_t)campo, 2, (uint16_t)-201, "medidas");
    }
    for (int campo = 76; campo < 84; campo += 2) {
        recusar((size_t)campo, 2, ler16(original, (size_t)campo) + 1, "contagens");
    }
    for (int campo = 84; campo < 100; campo += 4) {
        recusar((size_t)campo, 4, ler32(original, (size_t)campo) + 1, "contagens");
        recusar((size_t)campo, 4, 0xFFFFFFFF, "contagens");
    }
    recusar(8, 4, (uint32_t)tamanho - 1, "contagens");
    recusar(t_paletas, 4, cores, "paleta");
    recusar(t_paletas + 4, 2, 0, "paleta");
    recusar(t_paletas + 4, 2, 257, "paleta");
    recusar(t_cores + 2, 2, 254, "paleta opaca");
    recusar(t_imagens, 4, pixels, "trechos");
    recusar(t_imagens, 4, 0xFFFFFFFF, "trechos");
    recusar(t_imagens + 4, 4, ler32(original, t_imagens + 4) + 1, "trechos");
    recusar(t_imagens + 4, 4, ler32(original, t_imagens + 4) - 1, "trechos");
    recusar(t_imagens + 8, 2, 0, "imagem com medida");
    recusar(t_imagens + 8, 2, 511, "imagem com medida");
    recusar(t_imagens + 8, 2, ler16(original, t_imagens + 8) - 1, "trechos");
    recusar(t_imagens + 10, 2, ler16(original, t_imagens + 10) + 1, "trechos");
    recusar(t_imagens + 12, 2, paletas, "imagem com medida");
    recusar(t_pixels, 1, 255, "trechos");
    recusar(t_pixels + 2, 1, 255, "trechos");
    recusar(t_quadros, 4, 0, "quadro");
    recusar(t_quadros, 4, 60000001, "quadro");
    recusar(t_quadros + 4, 4, partes, "quadro");
    recusar(t_quadros + 8, 2, PERS_PARTES + 1, "quadro");
    recusar(t_partes, 2, imagens, "receita");
    recusar(t_partes + 4, 2, 4097, "receita");
    recusar(t_partes + 6, 2, (uint16_t)-4097, "receita");
    recusar(t_gestos + 15, 1, 'x', "gesto");
    recusar(t_gestos + 17, 1, 3, "gesto");
    recusar(t_gestos + 18, 2, 0, "gesto");
    recusar(t_gestos + 18, 2, quadros + 1, "gesto");
    recusar(t_gestos + 20, 4, quadros, "gesto");
    recusar(t_gestos + 24, 2, 0, "gesto");
    recusar(t_gestos + 24, 2, ler16(original, t_gestos + 18) + 1, "gesto");
    recusar(t_momentos + 4, 2, gestos, "momento");
    recusar(t_momentos + 6, 1, 3, "momento");
    recusar(t_momentos, 2, 0xFFFF, "parado");
}

// Troca ao acaso, sempre a mesma, com os CRCs certos. O que abrir tem que poder ser usado inteiro.
static void sobreviver_ao_acaso(void)
{
    uint32_t acaso = 2463534242u, aceitos = 0, recusados = 0;
    for (int volta = 0; volta < 4000; volta++) {
        uint8_t *b = copiar(tamanho);
        const size_t tabelas = tamanho - ler32(original, 96);
        for (int n = 1 + volta % 3; n; n--) {
            acaso ^= acaso << 13, acaso ^= acaso >> 17, acaso ^= acaso << 5;
            b[acaso % (volta % 2 ? tabelas : tamanho)] = (uint8_t)(acaso >> 24);
        }
        refazer_crcs(b);
        pers_t p;
        if (pers_abrir(b, tamanho, &p)) {
            recusados++;
        } else {
            aceitos++;
            for (uint32_t q = 0; q < p.cab.quadros; q += 1 + (uint32_t)volta % 5) {
                free(montar(&p, &p.quadros[q], 17, 23, 8, 19));
            }
            for (int m = 0; m < PERS_MOMENTOS; m++) {
                pers_modo_t modo;
                const pers_gesto_t *g = pers_gesto(&p, (pers_momento_t)m, &modo);
                for (int k = 0, passos = 0; k >= 0 && passos < 3 * g->n; k = pers_seguinte(g, modo, k), passos++) {
                    assert(k < g->n);
                }
            }
        }
        free(b);
    }
    assert(aceitos > 100 && recusados > 100);
    printf("%u arquivos trocados ao acaso recusados e %u montados sem sair da tela\n", (unsigned)recusados, (unsigned)aceitos);
}

// O modo escrito no momento vale mais que o do gesto. O painel não o usa, mas o formato permite.
static void conferir_modo_do_momento(void)
{
    uint8_t *b = copiar(tamanho);
    b[tamanho - ler32(original, 96) - ler16(original, 82) * 4 + PERS_PENSANDO * 4 + 2] = PERS_ULTIMO;
    refazer_crcs(b);
    pers_t p;
    pers_modo_t modo;
    assert(!pers_abrir(b, tamanho, &p));
    assert(!strcmp(pers_gesto(&p, PERS_PENSANDO, &modo)->nome, "conjurar") && modo == PERS_ULTIMO);
    free(b);
}

// O byte 72 é a parte inteira e o 73, os décimos. O arquivo de antes dos décimos tem zero no 73.
static void conferir_tamanho(void)
{
    static const uint8_t casos[][3] = {{1, 0, 10}, {2, 0, 20}, {2, 3, 23}, {3, 9, 39}, {4, 0, 40}};
    pers_t p;
    uint8_t *b = copiar(tamanho);
    for (size_t i = 0; i < sizeof(casos) / sizeof(casos[0]); i++) {
        memcpy(b + 72, casos[i], 2);
        refazer_crcs(b);
        assert(!pers_abrir(b, tamanho, &p) && p.cab.decimos == casos[i][2]);
        assert(!p.cab.desvio_x && !p.cab.desvio_y);   // o arquivo de antes do desvio tem zero nele
    }
    const int16_t desvio[] = {-200, 46};
    memcpy(b + 100, desvio, sizeof(desvio));
    refazer_crcs(b);
    assert(!pers_abrir(b, tamanho, &p) && p.cab.desvio_x == -200 && p.cab.desvio_y == 46);
    free(b);
}

static void conferir_sequencias(void)
{
    const pers_gesto_t tres = {.n = 3, .ciclo = 3}, olhar = {.n = 6, .ciclo = 2}, pose = {.n = 4, .ciclo = 1};
    assert(pers_seguinte(&tres, PERS_REPETIR, 0) == 1 && pers_seguinte(&tres, PERS_REPETIR, 2) == 0);
    assert(pers_seguinte(&tres, PERS_UMA_VEZ, 1) == 2 && pers_seguinte(&tres, PERS_UMA_VEZ, 2) == -1);
    assert(pers_seguinte(&tres, PERS_ULTIMO, 2) == -1);
    assert(pers_seguinte(&olhar, PERS_REPETIR, 1) == 0 && pers_seguinte(&pose, PERS_REPETIR, 0) == -1);
    assert(pers_cruzam(0, 11, 10, 1) && !pers_cruzam(0, 10, 10, 1) && !pers_cruzam(10, 1, 0, 10));
    assert(pers_cruzam(0xFFFFFF00u, 0x100, 0xFFFFFFFFu, 1) && !pers_cruzam(0xFFFFFF00u, 0x100, 0, 0xFFFFFF00u));
}

int main(int argc, char **argv)
{
    assert(argc == 3);
    FILE *f = fopen(argv[1], "rb");
    assert(f && !fseek(f, 0, SEEK_END));
    tamanho = (size_t)ftell(f);
    rewind(f);
    original = malloc(tamanho);
    assert(original && fread(original, 1, tamanho, f) == tamanho);
    fclose(f);

    pers_t p;
    assert(!pers_abrir(original, tamanho, &p));
    conferir_quadros(&p, argv[2]);
    conferir_sequencias();
    if (getenv("SO_QUADROS")) {
        return 0;
    }
    pers_modo_t modo;
    assert(!strcmp(pers_gesto(&p, PERS_PENSANDO, &modo)->nome, "conjurar") && modo == PERS_REPETIR);
    assert(!strcmp(pers_gesto(&p, PERS_TOQUE, &modo)->nome, "pegar") && modo == PERS_UMA_VEZ);
    assert(!strcmp(pers_gesto(&p, PERS_ERRO, &modo)->nome, "parado") && modo == PERS_REPETIR);   // a amostra não tem Dano
    assert(!strcmp(pers_gesto(&p, PERS_MOMENTOS, &modo)->nome, "parado") && modo == PERS_REPETIR);
    conferir_modo_do_momento();
    conferir_tamanho();
    conferir_corte(&p);
    recusar_cortado_e_trocado();
    recusar_conteudo_invalido();
    sobreviver_ao_acaso();
    free(original);
    puts("PASSOU");
    return 0;
}

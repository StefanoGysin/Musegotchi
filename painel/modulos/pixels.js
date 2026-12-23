// Contas de pixel do montador sobre vetores RGBA de alfa não multiplicado, sem canvas.
// Repetem os inteiros e a ordem das somas do Pillow, que é a referência do ro-sprites.
// Uma imagem é {w, h, px}. Mudou aqui, refaça os quadros de referência (README do painel).

const MAX_PIXELS = 16 * 2 ** 20;

function conferirArea(area) {
    if (area > MAX_PIXELS)
        throw new Error('Uma imagem ampliada passa do tamanho máximo do painel.');
}

// round() do Python: o empate vai para o par.
export function arredondar(v) {
    const piso = Math.floor(v), resto = v - piso;
    return resto < .5 ? piso : resto > .5 ? piso + 1 : piso + piso % 2;
}

// origem(x, y) devolve o índice do pixel de entrada, ou −1 para transparente.
function mapear(im, w, h, origem) {
    const px = new Uint8Array(w * h * 4);
    const de = new Uint32Array(im.px.buffer, im.px.byteOffset, im.w * im.h), para = new Uint32Array(px.buffer);
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const i = origem(x, y);
            if (i >= 0)
                para[y * w + x] = de[i];
        }
    return {w, h, px};
}

function eixo(n, total) {
    const passo = total / n, indices = new Int32Array(n);
    let o = passo * .5;
    for (let i = 0; i < n; i++) {
        // cuidado: somar o passo a cada pixel não equivale a multiplicar. Os restos caem em outro pixel.
        indices[i] = o < total ? Math.trunc(o) : -1;
        o += passo;
    }
    return indices;
}

function escalar(im, w, h) {
    const xs = eixo(w, im.w), ys = eixo(h, im.h);
    return mapear(im, w, h, (x, y) => xs[x] < 0 || ys[y] < 0 ? -1 : ys[y] * im.w + xs[x]);
}

function multiplicar(im, cor) {
    const px = new Uint8Array(im.px.length);
    for (let i = 0; i < px.length; i++)
        px[i] = Math.floor(im.px[i] * cor[i & 3] / 255);
    return {w: im.w, h: im.h, px};
}

// Tamanho da tela expandida e a conta inversa do giro livre, sem tocar em pixel.
function planejarGiro(w, h, g) {
    const quinze = v => Number(v.toFixed(15)), r = -(g * (Math.PI / 180));
    const seno = quinze(Math.sin(r)), cosseno = quinze(Math.cos(r)), menosSeno = quinze(-Math.sin(r));
    let tx = 0, ty = 0;
    const levar = (x, y) => [cosseno * x + seno * y + tx, menosSeno * x + cosseno * y + ty];
    [tx, ty] = levar(-w / 2, -h / 2);
    tx += w / 2;
    ty += h / 2;
    const cantos = [levar(0, 0), levar(w, 0), levar(w, h), levar(0, h)];
    const lado = k => Math.ceil(Math.max(...cantos.map(c => c[k]))) - Math.floor(Math.min(...cantos.map(c => c[k])));
    const nw = lado(0), nh = lado(1);
    [tx, ty] = levar(-(nw - w) / 2, -(nh - h) / 2);
    // O Pillow percorre a saída em ponto fixo 16.16.
    const fixo = v => Math.floor(v * 65536 + .5);
    const xx = fixo(cosseno), xy = fixo(seno), yx = fixo(menosSeno), yy = fixo(cosseno);
    const x0 = fixo(tx + cosseno * .5 + seno * .5), y0 = fixo(ty + menosSeno * .5 + cosseno * .5);
    return {nw, nh, origem(x, y) {
        const sx = (x0 + y * xy + x * xx) >> 16, sy = (y0 + y * yy + x * yx) >> 16;
        return sx < 0 || sx >= w || sy < 0 || sy >= h ? -1 : sy * w + sx;
    }};
}

const volta = graus => (graus % 360 + 360) % 360;

// Sentido anti-horário, em graus, com a tela expandida para caber.
function girar(im, graus) {
    const {w, h} = im, g = volta(graus);
    if (g === 0)
        return im;
    if (g === 180)
        return mapear(im, w, h, (x, y) => (h - 1 - y) * w + w - 1 - x);
    if (g === 90)
        return mapear(im, h, w, (x, y) => x * w + w - 1 - y);
    if (g === 270)
        return mapear(im, h, w, (x, y) => (h - 1 - x) * w + y);
    const {nw, nh, origem} = planejarGiro(w, h, g);
    conferirArea(nw * nh);
    return mapear(im, nw, nh, origem);
}

const escalado = (lado, fator) => Math.max(1, arredondar(lado * Math.abs(fator)));

// Largura e altura que transformar vai produzir, só com conta. Serve para recusar trabalho antes de começar.
export function medir({w, h}, c) {
    const lw = escalado(w, c.sx), lh = escalado(h, c.sy), g = volta(-c.rot);
    if (g % 180 === 0)
        return [lw, lh];
    if (g % 90 === 0)
        return [lh, lw];
    const {nw, nh} = planejarGiro(lw, lh, g);
    return [nw, nh];
}

// Aplica cor, escala, espelho e giro de um clipe, nesta ordem.
export function transformar(im, c) {
    const w = escalado(im.w, c.sx), h = escalado(im.h, c.sy);
    conferirArea(w * h);
    if (c.rgba.some(v => v !== 255))
        im = multiplicar(im, c.rgba);
    if (w !== im.w || h !== im.h)
        im = escalar(im, w, h);
    const antes = im;
    if (Boolean(c.espelho) !== c.sx < 0)
        im = mapear(antes, w, h, (x, y) => y * w + w - 1 - x);
    const meio = im;
    if (c.sy < 0)
        im = mapear(meio, w, h, (x, y) => (h - 1 - y) * w + x);
    return c.rot ? girar(im, -c.rot) : im;
}

// Alfa normal em inteiros, com sete bits a mais de precisão na cor.
function misturar(fundo, i, frente, j) {
    const af = frente[j + 3];
    if (!af)
        return;
    const saida = af * 255 + fundo[i + 3] * (255 - af);
    const pesoFrente = Math.floor(af * 255 * 255 * 128 / saida), pesoFundo = 255 * 128 - pesoFrente;
    for (let k = 0; k < 3; k++) {
        const t = frente[j + k] * pesoFrente + fundo[i + k] * pesoFundo + (128 << 7);
        fundo[i + k] = (((t >>> 8) + t) >>> 8) >>> 7;
    }
    const t = saida + 128;
    fundo[i + 3] = ((t >>> 8) + t) >>> 8;
}

// partes é uma lista [{imagem, x, y}] com o canto superior esquerdo em coordenadas do ACT.
// Devolve {imagem, origem} recortado pelo alfa, ou os dois nulos se nada for visível.
export function compor(partes) {
    const vazio = {imagem: null, origem: null};
    if (!partes.length)
        return vazio;
    const esquerda = Math.min(...partes.map(p => p.x)), topo = Math.min(...partes.map(p => p.y));
    const w = Math.max(...partes.map(p => p.x + p.imagem.w)) - esquerda;
    const h = Math.max(...partes.map(p => p.y + p.imagem.h)) - topo;
    conferirArea(w * h);
    const px = new Uint8Array(w * h * 4);
    for (const {imagem: im, x, y} of partes)
        for (let b = 0; b < im.h; b++)
            for (let a = 0; a < im.w; a++)
                misturar(px, ((y - topo + b) * w + x - esquerda + a) * 4, im.px, (b * im.w + a) * 4);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
            if (px[(y * w + x) * 4 + 3]) {
                x0 = Math.min(x0, x);
                x1 = Math.max(x1, x);
                y0 = Math.min(y0, y);
                y1 = y;
            }
    if (x1 < 0)
        return vazio;
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, corte = new Uint8Array(cw * ch * 4);
    for (let y = 0; y < ch; y++)
        corte.set(px.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x1 + 1) * 4), y * cw * 4);
    return {imagem: {w: cw, h: ch, px: corte}, origem: [-esquerda - x0, -topo - y0]};
}

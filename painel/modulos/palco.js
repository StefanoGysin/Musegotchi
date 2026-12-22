// Palco 2D de um personagem já montado. A cena usa pixels e milissegundos, sem conhecer a origem das peças.
// A lógica até criarCena funciona sem DOM. O canvas recebe as imagens prontas para drawImage.
//
// Uma fonte por personagem. fonte(acao, direcao) devolve uma promessa com a lista de quadros
// {imagem, origem: [x, y], duracao, movimento}. A origem é o ponto do chão relativo ao canto
// superior esquerdo do recorte. Cada subquadro traz sua duração em ms e o índice do movimento
// da base, contado a partir de zero. Intervalos transparentes têm imagem e origem nulas.
// A ação é uma chave de modos e a direção vai de 0 a 7 a partir do sul. A fonte rejeita a
// promessa quando a sequência está indisponível.

const modos = {
    parado: 'olhar', andar: 'repetir', sentar: 'olhar', pegar: 'umaVez', preparar: 'repetir',
    ataque1: 'umaVez', dano: 'umaVez', imovel1: 'pose', morrer: 'ultimo', imovel2: 'pose',
    ataque2: 'umaVez', ataque3: 'umaVez', conjurar: 'umaVez'
};

export function direcaoMaisProxima(dx, dy) {
    // Sul, sudoeste, oeste, noroeste, norte, nordeste, leste, sudeste. Y cresce para baixo.
    return (Math.round(Math.atan2(-dx, dy) * 4 / Math.PI) + 8) % 8;
}

export function vetorSetas(teclas) {
    return {
        x: Number(teclas.has('ArrowRight')) - Number(teclas.has('ArrowLeft')),
        y: Number(teclas.has('ArrowDown')) - Number(teclas.has('ArrowUp'))
    };
}

function limitar(p, area) {
    return {
        x: Math.max(area.esquerda, Math.min(area.direita, p.x)),
        y: Math.max(area.topo, Math.min(area.fundo, p.y))
    };
}

export function passo(posicao, vetor, distancia, area) {
    const norma = Math.hypot(vetor.x, vetor.y);
    if (!norma)
        return posicao;
    return limitar({
        x: posicao.x + distancia * vetor.x / norma,
        y: posicao.y + distancia * vetor.y / norma
    }, area);
}

function movimento(estado) {
    if (estado.destino)
        return {x: estado.destino.x - estado.x, y: estado.destino.y - estado.y};
    return vetorSetas(estado.teclas);
}

function orientar(estado) {
    if (modos[estado.acao] === 'umaVez')
        return;
    const {x, y} = movimento(estado);
    if (x || y) {
        estado.direcao = direcaoMaisProxima(x, y);
        estado.acao = 'andar';
    } else if (estado.acao === 'andar') {
        estado.acao = 'parado';
    }
}

function liberarTeclas(estado) {
    estado.teclas.clear();
    orientar(estado);
}

function interromper(estado) {
    estado.destino = null;
    liberarTeclas(estado);
}

function andar(estado, distancia, area) {
    const vetor = movimento(estado);
    if (estado.destino && distancia >= Math.hypot(vetor.x, vetor.y)) {
        Object.assign(estado, estado.destino);
        estado.destino = null;
        orientar(estado);
    } else {
        Object.assign(estado, passo(estado, vetor, distancia, area));
    }
}

function sequencia(quadros, acao) {
    if (!Array.isArray(quadros) || !quadros.some(q => q?.imagem))
        throw Error('Animação sem imagem.');
    const ciclos = new Map();
    for (const quadro of quadros) {
        const {imagem, origem, duracao, movimento} = quadro;
        if (!Number.isInteger(movimento) || movimento < 0 || !Number.isFinite(duracao) || duracao <= 0 ||
            (imagem === null ? origem !== null : !imagem || !Array.isArray(origem) ||
                origem.length !== 2 || !origem.every(Number.isFinite)))
            throw Error('Quadro inválido.');
        // Só as posturas de olhar têm um relógio independente por movimento do corpo.
        const chave = modos[acao] === 'olhar' ? movimento : 0;
        if (!ciclos.has(chave))
            ciclos.set(chave, {quadros: [], fins: [], duracao: 0});
        const ciclo = ciclos.get(chave);
        ciclo.quadros.push(quadro);
        ciclo.duracao += duracao;
        ciclo.fins.push(ciclo.duracao);
    }
    if (!ciclos.has(0))
        throw Error('Falta a posição de frente.');
    return ciclos;
}

export function criarCena(fonte, area) {
    const estado = {
        x: (area.esquerda + area.direita) / 2, y: (area.topo + area.fundo) / 2,
        acao: 'parado', direcao: 0, olhar: 0, destino: null, teclas: new Set(),
        quadro: null, aviso: '', carregando: true
    };
    const cache = new Map();
    let pedidoAtual, atual, inicio, anterior;

    function obter() {
        const {acao, direcao} = estado;
        const chave = acao + direcao;
        // A falha vale até outro comando ou mudança de postura, sem nova consulta por quadro.
        if (pedidoAtual?.chave === chave)
            return pedidoAtual;
        if (!cache.has(chave)) {
            const entrada = {chave};
            cache.set(chave, entrada);
            // A resposta só preenche a própria entrada. A cena pode já estar em outra direção.
            Promise.resolve().then(() => fonte(acao, direcao)).then(qs => sequencia(qs, acao))
                .then(dados => entrada.dados = dados, () => {
                    entrada.falhou = true;
                    cache.delete(chave);
                });
        }
        pedidoAtual = cache.get(chave);
        return pedidoAtual;
    }

    function novoComando() {
        pedidoAtual = null;
        estado.aviso = '';
    }

    function falhar() {
        estado.acao = 'parado';
        interromper(estado);
        estado.aviso = estado.quadro ? 'Animação indisponível. Personagem parado.' :
            'Sem imagem para esta seleção. Confira as peças escolhidas.';
        estado.carregando = false;
    }

    function atualizar(agora, velocidade) {
        let entrada = obter();
        if (entrada.falhou) {
            falhar();
            entrada = obter();
        }
        // Sem imagem nova, mantemos o último recorte, a posição e o relógio no início.
        if (!entrada.dados) {
            atual = null;
            estado.carregando = !entrada.falhou;
            return;
        }
        const ciclo = entrada.dados.get(estado.olhar) ?? entrada.dados.get(0);
        if (ciclo !== atual) {
            atual = ciclo;
            inicio = anterior = agora;
        }
        estado.carregando = false;
        const {quadros, fins, duracao} = ciclo;
        const modo = modos[estado.acao];
        const tempo = agora - inicio;
        if (modo === 'umaVez' && tempo >= duracao) {
            estado.acao = 'parado';
            orientar(estado);
            return atualizar(agora, velocidade);
        }
        if (estado.acao === 'andar') {
            andar(estado, velocidade * (agora - anterior) / 1000, area);
            if (estado.acao !== 'andar')
                return atualizar(agora, velocidade);
        }
        anterior = agora;
        if (modo === 'pose')
            estado.quadro = quadros[0];
        else if (modo === 'ultimo' && tempo >= duracao)
            estado.quadro = quadros.at(-1);
        else
            estado.quadro = quadros[fins.findIndex(fim => tempo % duracao < fim)];
    }

    function tocar(acao) {
        if (modos[estado.acao] === 'umaVez')
            return;
        novoComando();
        if (modos[acao] !== 'umaVez')
            interromper(estado);
        estado.acao = acao;
        atual = null;
    }

    return {
        estado, atualizar, tocar,
        seta(tecla, pressionada) {
            if (pressionada) {
                novoComando();
                estado.destino = null;
                estado.teclas.add(tecla);
            } else {
                estado.teclas.delete(tecla);
            }
            orientar(estado);
        },
        ir(ponto) {
            novoComando();
            estado.teclas.clear();
            const destino = limitar(ponto, area);
            estado.destino = destino.x === estado.x && destino.y === estado.y ? null : destino;
            orientar(estado);
        },
        olhar(lado) {
            if (modos[estado.acao] === 'olhar')
                estado.olhar = estado.olhar === lado ? 0 : lado;
        },
        sentar: () => tocar(estado.acao === 'sentar' ? 'parado' : 'sentar'),
        atacar: tocar,
        soltar: () => interromper(estado)
    };
}

function desenhar(ctx, area, estado) {
    const {x, y, destino, quadro} = estado;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.strokeStyle = '#597c612b';
    ctx.beginPath();
    for (let i = area.esquerda; i <= area.direita; i += 24) {
        ctx.moveTo(i + .5, area.topo);
        ctx.lineTo(i + .5, area.fundo);
    }
    for (let j = area.topo; j <= area.fundo; j += 24) {
        ctx.moveTo(area.esquerda, j + .5);
        ctx.lineTo(area.direita, j + .5);
    }
    ctx.stroke();
    ctx.strokeStyle = '#739280';
    ctx.strokeRect(area.esquerda + .5, area.topo + .5, area.direita - area.esquerda, area.fundo - area.topo);
    if (destino) {
        ctx.beginPath();
        ctx.arc(destino.x, destino.y, 6, 0, 2 * Math.PI);
        ctx.strokeStyle = '#a35b1c';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.lineWidth = 1;
    }
    if (!quadro?.imagem)
        return;
    ctx.beginPath();
    ctx.ellipse(x, y, 21, 6, 0, 0, 2 * Math.PI);
    ctx.fillStyle = '#28493630';
    ctx.fill();
    ctx.drawImage(quadro.imagem, Math.round(x - quadro.origem[0]), Math.round(y - quadro.origem[1]));
}

export function abrirPalco(tela, fonte, {velocidade, ataque, gesto, informar, controles = [], atrasoMs = 0}) {
    const ctx = tela.getContext('2d');
    // Margem para o recorte acima e ao redor da origem, inclusive na borda do chão.
    const area = {esquerda: 64, direita: tela.width - 64, topo: 174, fundo: tela.height - 24};
    const cena = criarCena(fonte, area);
    const eventos = new AbortController();
    const opcoes = {signal: eventos.signal};
    tela.addEventListener('click', evento => {
        tela.focus({preventScroll: true});
        const r = tela.getBoundingClientRect();
        cena.ir({x: (evento.clientX - r.left) * tela.width / r.width,
                 y: (evento.clientY - r.top) * tela.height / r.height});
    }, opcoes);
    tela.addEventListener('keydown', evento => {
        if (evento.ctrlKey || evento.altKey || evento.metaKey)
            return;
        const tecla = evento.key.toLowerCase();
        if (!evento.key.startsWith('Arrow') && !['s', 'a', 'g', 'q', 'e'].includes(tecla))
            return;
        evento.preventDefault();
        if (evento.repeat)
            return;
        if (tecla === 's')
            cena.sentar();
        else if (tecla === 'a')
            cena.atacar(ataque());
        else if (tecla === 'g')
            cena.tocar(gesto());
        else if (tecla === 'q' || tecla === 'e')
            cena.olhar(tecla === 'q' ? 1 : 2);
        else
            cena.seta(evento.key, true);
    }, opcoes);
    tela.addEventListener('keyup', evento => {
        if (evento.key.startsWith('Arrow'))
            cena.seta(evento.key, false);
    }, opcoes);
    tela.addEventListener('blur', evento => {
        if (controles.includes(evento.relatedTarget))
            liberarTeclas(cena.estado);
        else
            cena.soltar();
    }, opcoes);
    window.addEventListener('blur', cena.soltar, opcoes);
    let relogio;
    function animar(agora) {
        cena.atualizar(agora, velocidade());
        // A imagem da seleção anterior só permanece enquanto a nova fonte ainda pode responder.
        if (cena.estado.quadro || !cena.estado.carregando)
            desenhar(ctx, area, cena.estado);
        informar(cena.estado);
        relogio = requestAnimationFrame(animar);
    }
    // Durante a troca de peças, acumular os comandos antes de pedir a primeira sequência.
    function iniciar() {
        relogio = requestAnimationFrame(animar);
    }
    let espera;
    if (atrasoMs)
        espera = setTimeout(iniciar, atrasoMs);
    else
        iniciar();
    return () => {
        clearTimeout(espera);
        cancelAnimationFrame(relogio);
        eventos.abort();
    };
}

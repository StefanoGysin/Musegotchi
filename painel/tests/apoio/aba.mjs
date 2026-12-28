// Roda o pagina.js de verdade no Node, com uma página mínima montada do index.html.
// Cada aba tem a própria página e a própria sessão. O armazenamento geral e as travas são de todas.
// O palco é de mentira: guarda o personagem recebido e não desenha.
import {readFile, readdir} from 'node:fs/promises';

const pasta = new URL('../../', import.meta.url);
const html = await readFile(new URL('index.html', pasta), 'utf8');
const pagina = await readFile(new URL('pagina.js', pasta), 'utf8');
const modulos = Object.fromEntries(await Promise.all((await readdir(new URL('modulos/', pasta)))
    .map(async n => [n, {...await import(new URL('modulos/' + n, pasta))}])));

const SEM_FIM = new Set(['meta', 'link', 'input', 'br', 'wbr']);
const camelo = n => n.replace(/-(\w)/g, (_, c) => c.toUpperCase());

class Elemento {
    constructor(tag) {
        Object.assign(this, {tag, id: '', nos: [], pai: null, atributos: {}, dataset: {}, style: {}, className: '', value: '',
            hidden: false, disabled: false, open: false, returnValue: '', ouvintes: [], scrollTop: 0, scrollHeight: 0, clientHeight: 0, clientWidth: 800, files: []});
    }
    get children() { return this.nos.filter(n => n instanceof Elemento); }
    get firstChild() { return this.nos[0]; }
    get options() { return this.children; }
    get textContent() { return this.nos.map(n => n instanceof Elemento ? n.textContent : n).join(''); }
    set textContent(t) { this.replaceChildren(String(t)); }
    get isConnected() { return this.tag === 'html' || Boolean(this.pai?.isConnected); }
    get classList() {
        const ler = () => new Set(this.className.split(' ').filter(Boolean)), por = s => { this.className = [...s].join(' '); };
        return {add: c => por(ler().add(c)), remove: c => { const s = ler(); s.delete(c); por(s); },
            toggle: (c, sim = !ler().has(c)) => { const s = ler(); sim ? s.add(c) : s.delete(c); por(s); }, contains: c => ler().has(c)};
    }
    append(...nos) {
        for (const n of nos) {
            n?.remove?.();
            if (n instanceof Elemento)
                n.pai = this;
            this.nos.push(n instanceof Elemento ? n : String(n));
        }
    }
    add(n) { this.append(n); }
    remove() {
        if (this.pai)
            this.pai.nos = this.pai.nos.filter(n => n !== this);
        this.pai = null;
    }
    replaceChildren(...nos) {
        for (const c of this.children)
            c.pai = null;
        this.nos = [];
        this.append(...nos);
    }
    setAttribute(n, v) { this.atributos[n] = String(v); }
    getAttribute(n) { return this.atributos[n] ?? null; }
    removeAttribute(n) { delete this.atributos[n]; }
    contains(n) { return n === this || this.children.some(c => c.contains(n)); }
    addEventListener(tipo, f, {once} = {}) { this.ouvintes.push({tipo, f, once}); }
    disparar(tipo, dados = {}) {
        const evento = {type: tipo, target: this, preventDefault() {}, ...dados};
        this['on' + tipo]?.(evento);
        for (const o of [...this.ouvintes].filter(o => o.tipo === tipo)) {
            if (o.once)
                this.ouvintes = this.ouvintes.filter(x => x !== o);
            o.f(evento);
        }
    }
    acima(tag) { return this.tag === tag ? this : this.pai?.acima(tag); }
    click() {
        if (this.disabled)
            return;
        this.disparar('click');
        const caixa = this.acima('dialog'), form = this.acima('form');
        if (this.tag === 'button' && caixa)
            caixa.close(this.value);
        else if (this.tag === 'button' && form && this.atributos.type === 'submit')
            form.disparar('submit');
    }
    showModal() { this.open = true; }
    close(valor) {
        this.open = false;
        this.returnValue = valor ?? this.returnValue;
        this.disparar('close');
    }
    focus() {}
    setPointerCapture() {}
    getBoundingClientRect() { return {left: 0, top: 0, width: 233, height: 233}; }
    getContext() { return {putImageData() {}, drawImage() {}, clearRect() {}}; }
    todos() { return this.children.flatMap(c => [c, ...c.todos()]); }
    // Entende só o que a página e os testes usam: tag, #id, .classe, [data-x="y"], descendente e filho.
    querySelectorAll(seletor) {
        const casa = (e, s) => (s.match(/^[a-z]+|#[\w-]+|\.[\w-]+|\[[^\]]+\]/gi) ?? []).every(p => {
            if (p[0] === '#') return e.id === p.slice(1);
            if (p[0] === '.') return e.classList.contains(p.slice(1));
            if (p[0] === '[') { const [, n, v] = /^\[data-([\w-]+)="(.*)"\]$/.exec(p); return e.dataset[camelo(n)] === v; }
            return e.tag === p;
        });
        return seletor.split(/\s+/).reduce(({de, filho}, parte) => parte === '>' ? {de, filho: true} :
            {de: [...new Set(de.flatMap(e => filho ? e.children : e.todos()))].filter(e => casa(e, parte)), filho: false}, {de: [this], filho: false}).de;
    }
    querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }
}

function montarPagina() {
    const raiz = new Elemento('html');
    let atual = raiz;
    for (const [, fim, tag, atributos, texto] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([a-z][\w]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>|([^<]+)/gi)) {
        if (texto !== undefined) {
            if (texto.trim())
                atual.append(texto);
        } else if (fim) {
            atual = atual.pai ?? raiz;
        } else if (tag !== 'html') {
            const e = new Elemento(tag);
            for (const [, n, v = ''] of atributos.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
                e.atributos[n] = v;
                if (n.startsWith('data-')) e.dataset[camelo(n.slice(5))] = v;
                else if (n === 'id' || n === 'value') e[n] = v;
                else if (n === 'class') e.className = v;
                else if (n === 'hidden' || n === 'disabled') e[n] = true;
            }
            atual.append(e);
            if (!SEM_FIM.has(tag))
                atual = e;
        }
    }
    return raiz;
}

export function criarArmazem() {
    const dados = new Map();
    return {dados, get length() { return dados.size; }, key: i => [...dados.keys()][i] ?? null, getItem: k => dados.get(k) ?? null,
        setItem: (k, v) => { dados.set(k, String(v)); }, removeItem: k => { dados.delete(k); }};
}

// O que as abas de um mesmo navegador dividem.
export function criarNavegador() {
    let fila = Promise.resolve(), escritas = 0;
    return {geral: criarArmazem(), abas: [], contador: {lerEscritas: async () => escritas, gravarEscritas: async n => { escritas = n; }}, locks: {request: (_, f) => { const vez = fila.then(f); fila = vez.catch(() => {}); return vez; }}};
}

export const esperar = async (condicao, oque = 'a condição') => {
    for (let i = 0; i < 4000; i++) {
        const r = condicao();
        if (r)
            return r;
        await new Promise(s => setTimeout(s, i < 50 ? 0 : 2));
    }
    throw Error('não aconteceu: ' + oque);
};

// sessao reaproveita a de uma aba fechada, para simular recarregar. trocas substitui partes de módulos.
// memoria troca partes de lembrar.js. janela acrescenta ou troca objetos globais do navegador.
export async function abrirAba(navegador = criarNavegador(), {sessao = criarArmazem(), trocas = {}, memoria, janela = {}} = {}) {
    const raiz = montarPagina(), janelaOuvintes = new Elemento('janela'), cenas = [];
    const doc = {body: raiz.querySelector('body'), createElement: t => new Elemento(t), querySelectorAll: s => raiz.querySelectorAll(s),
        getElementById: id => raiz.querySelector('#' + id)};
    // Escrever no armazenamento geral avisa as outras abas, como no navegador.
    const avisar = () => navegador.abas.filter(a => a.janelaOuvintes !== janelaOuvintes).forEach(a => a.janelaOuvintes.disparar('storage'));
    const geral = {get length() { return navegador.geral.length; }, key: navegador.geral.key, getItem: navegador.geral.getItem,
        setItem(k, v) { navegador.geral.setItem(k, v); avisar(); }, removeItem(k) { navegador.geral.removeItem(k); avisar(); }};
    const observadores = [];
    class Observador {
        constructor(f) { this.f = f; observadores.push(this); }
        observe(alvo) { this.alvo = alvo; }
        unobserve() {}
        disconnect() {}
    }
    const global = {
        document: doc, sessionStorage: sessao, localStorage: geral, innerHeight: 900, IntersectionObserver: Observador, ResizeObserver: Observador,
        navigator: {locks: navegador.locks, storage: {persist: async () => true}}, console: {...console, error() {}},
        addEventListener: (t, f) => janelaOuvintes.addEventListener(t, f), requestAnimationFrame: () => 0, cancelAnimationFrame() {},
        Option: function (texto, valor) { return Object.assign(new Elemento('option'), {textContent: texto, value: valor}); },
        // Um temporizador da página não segura o processo do teste.
        setTimeout: (f, ms) => setTimeout(f, ms).unref(),
        ImageData: class {}, URL: {createObjectURL: b => { global.exportado = b; return 'blob:'; }, revokeObjectURL() {}}
    };
    Object.defineProperties(global, Object.getOwnPropertyDescriptors(janela));
    global.window = global;
    const palco = {abrirPalco(tela, fonte, opcoes) {
        const cena = {fonte, opcoes, tela, fechada: false, estado: {x: 0, y: 0, acao: 'parado', direcao: 0, olhar: 0, aviso: '', carregando: false, ...opcoes.inicial},
            fechar() { this.fechada = true; }, tocar() {}, virar() {}, olhar() {}, demonstrar() {}};
        cenas.push(cena);
        return cena;
    }};
    const padrao = {podeLembrar: () => false, guardar: async () => {}, recuperar: async () => undefined, ...navegador.contador};
    const usados = {...modulos, 'palco.js': {...modulos['palco.js'], ...palco}, 'lembrar.js': {...padrao, ...memoria}};
    for (const [nome, partes] of Object.entries(trocas))
        usados[nome] = {...usados[nome], ...partes};
    const corpo = pagina.replace(/import\s+(\{[^}]*\}|\* as \w+)\s+from\s+'\.\/modulos\/([\w.]+)';/g, (_, nomes, arquivo) =>
        `const ${nomes.startsWith('*') ? nomes.slice(5) : nomes.replace(/ as /g, ': ')} = modulos['${arquivo}'];`);
    new Function('global', 'modulos', `with (global) { return (function () {\n${corpo}\n})(); }`)(global, usados);

    const $ = s => raiz.querySelector(s), $$ = s => raiz.querySelectorAll(s);
    const botaoDe = (e, texto) => e.querySelectorAll('button').find(b => b.textContent === texto);
    const aba = {
        $, $$, cenas, sessao, global, janelaOuvintes, navegador,
        lugares: () => $$('.lugar').map(l => /#(\d+)/.exec(l.textContent)?.[1] ?? '-').join(' '),
        emCena: () => $('#chao').dataset.personagem ?? null,
        mensagem: () => $('#mensagem').hidden ? '' : $('#textoDaMensagem').textContent,
        podeSalvar: () => !$('#botaoSalvar').disabled,
        nome: () => $('#nome').value,
        salvos: () => $$('.salvo').map(s => `${s.querySelector('strong').textContent} ${s.querySelector('small').textContent}`),
        salvo: nome => $$('.salvo').find(s => s.querySelector('strong').textContent === nome),
        noSalvo(nome, acao) { botaoDe(aba.salvo(nome), acao).click(); },
        digitar(nome) { $('#nome').value = nome; $('#nome').disparar('input'); },
        // Só clica. pronta espera a cena acompanhar os lugares.
        clicarPeca(id) { $('#termo').value = id; $('#termo').disparar('input'); $(`.peca[data-id="${id}"] > button`).click(); },
        async pegar(id) { aba.clicarPeca(id); await aba.pronta(); },
        pronta: () => esperar(() => aba.emCena() === aba.lugares(), 'o personagem entrar em cena'),
        entregar(seletor, ...arquivos) { $(seletor).files = arquivos; $(seletor).disparar('change', {target: $(seletor)}); },
        async abrirPacote(blob, nome = 'pacote.zip') {
            aba.entregar('#arquivoDoPacote', new File([blob], nome));
            await esperar(() => $('#estadoDoPacote').textContent.startsWith(nome) || aba.mensagem().includes('Não abri'), 'abrir ' + nome);
        },
        pergunta: () => $('#pergunta').open ? $('#textoDaPergunta').textContent : null,
        async responder(sim, texto) {
            await esperar(aba.pergunta, 'a pergunta');
            if (texto !== undefined)
                $('#respostaDaPergunta').value = texto;
            $('#pergunta').querySelectorAll('button').find(b => (b.id === 'confirmar') === sim).click();
            await aba.sossego();
        },
        async salvar(nome, resposta) {
            aba.digitar(nome);
            $('#botaoSalvar').click();
            await aba.sossego();
            if (aba.pergunta() && resposta !== undefined)
                await aba.responder(resposta);
        },
        // Deixa correr o que não depende de leitura de arquivo.
        sossego: async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); },
        medir: () => observadores.filter(o => o.alvo?.id === 'moldura').forEach(o => o.f([{target: o.alvo}]))
    };
    navegador.abas.push(aba);
    return aba;
}

// Uma placa de mentira atrás de uma SerialPort de mentira. Responde como personagem_cabo.c, com log no meio e defeitos sob pedido.
// O tempo é simulado: esperar e prazos passam na hora, sem segurar o teste.
import {crc32} from '../../modulos/zip.js';

const INICIO = 0x1000000, BLOCO = 0x10000;
const TROCADAS = '!#$%&*-.', LETRAS = 'admpsuwz';
const decodificar = t => Uint8Array.from(atob([...t].map(c => TROCADAS.includes(c) ? LETRAS[TROCADAS.indexOf(c)] : c).join('')), c => c.charCodeAt(0));
const nomeDe = b => new TextDecoder().decode(b.subarray(16, 64)).replace(/\0.*$/s, '');
const base64 = t => btoa(String.fromCharCode(...new TextEncoder().encode(t)));

export function criarRelogio() {
    let agora = 0;
    const avisos = new Set();
    return {
        agora: () => agora,
        // O prazo só vence quando não há mais nada para acontecer.
        avisar(ms, fazer) {
            const aviso = {ms, fazer};
            avisos.add(aviso);
            const vencer = (n = 0) => { if (!avisos.has(aviso)) return; if (n < 40) { setImmediate(vencer, n + 1); return; } avisos.delete(aviso); agora += ms; fazer(); };
            setImmediate(vencer);
            return () => avisos.delete(aviso);
        },
        async esperar(ms) { agora += ms; await new Promise(r => setImmediate(r)); }
    };
}

// opcoes: blocos, personagens [{nome, blocos}], muda (não responde), firmware (false: só o estado geral), ocupada (a porta não abre).
export function criarPlaca({blocos = 16, personagens = [], muda = false, firmware = true, ocupada = false, protocolo = 1} = {}) {
    const itens = [], pedidos = [], escritas = [];
    let fluxo = null, envio = null, tela = 0, linha = '';
    for (const p of personagens)
        itens.push({onde: lugar(p.blocos ?? 1), bytes: (p.blocos ?? 1) * BLOCO - 100, serve: p.serve ?? true, nome: p.nome});
    tela = itens[0]?.onde ?? 0;

    function blocosDe(p) { return Math.ceil(p.bytes / BLOCO); }
    function mapa() {
        const m = Array(blocos).fill(false);
        for (const p of itens.concat(envio ?? []))
            m.fill(true, (p.onde - INICIO) / BLOCO, (p.onde - INICIO) / BLOCO + blocosDe(p));
        return m;
    }
    function lugar(n) {
        const m = mapa();
        for (let b = 0; b + n <= blocos; b++)
            if (!m.slice(b, b + n).includes(true))
                return INICIO + b * BLOCO;
        return 0;
    }
    const maior = () => { let k = blocos; while (k && !lugar(k)) k--; return k; };
    const placa = {
        itens, pedidos, escritas,
        get tela() { return tela; }, get envio() { return envio; },
        repouso: true, recusar: null, aoPedir: () => {},
        // O que a placa manda, inteiro ou aos pedaços de bytes.
        dizer(texto, partes = 1) {
            const b = new TextEncoder().encode(texto), n = Math.ceil(b.length / partes);
            for (let i = 0; i < b.length; i += n)
                fluxo?.enqueue(b.slice(i, i + n));
        },
        soltarCabo() {
            const f = fluxo;
            fluxo = null;
            serial.readable = serial.writable = null;
            f?.error(new Error('The device has been lost.'));
        },
        reiniciar() { envio = null; },
        // O computador ficou 30 segundos sem falar.
        abandonar() { envio = null; }
    };

    function atender(numero, comando, valor, crc, dados) {
        const responder = o => placa.dizer(`\n@pers ${numero} ${JSON.stringify(o)}\n`);
        if (comando !== 'lista' && comando !== 'cancelar' && !placa.repouso)
            return responder({pausa: true});
        const achado = itens.find(p => p.onde === Number(valor));
        switch (comando) {
        case 'lista':
            responder({protocolo, firmware: '1.0.0+teste', bloco: BLOCO, blocos, livres: mapa().filter(x => !x).length, maior: maior(), tela, quantos: itens.length});
            [...itens].sort((a, b) => a.onde - b.onde).forEach(({nome, onde, bytes, serve}, i) => responder({i, onde, bytes, serve, nome: base64(nome)}));
            return;
        case 'comecar': {
            const cabecalho = decodificar(crc), bytes = new DataView(cabecalho.buffer).getUint32(8, true), nome = nomeDe(cabecalho);
            envio = null;
            if (valor === '0' && itens.some(p => p.nome === nome))
                return responder({erro: 'existe'});
            const onde = lugar(Math.ceil(bytes / BLOCO));
            if (!onde)
                return responder({erro: 'espaco', livres: 0, maior: 0});
            const corpo = new Uint8Array(bytes);
            corpo.set(cabecalho);
            envio = {nome, onde, bytes, recebido: 256, corpo};
            return responder({onde, recebido: 256});
        }
        case 'pedaco': {
            if (!envio)
                return responder({erro: 'sem_envio'});
            const pos = Number(valor), b = decodificar(dados);
            if (crc32(b) !== parseInt(crc, 16))
                return responder({erro: 'pedaco', recebido: envio.recebido});
            if (pos > envio.recebido || (pos < envio.recebido && pos + b.length > envio.recebido))
                return responder({erro: 'ordem', recebido: envio.recebido});
            envio.corpo.set(b, pos);
            envio.recebido = Math.max(envio.recebido, pos + b.length);
            return responder({recebido: envio.recebido});
        }
        case 'terminar': {
            if (!envio)
                return responder(achado && tela === achado.onde ? {onde: achado.onde} : {erro: 'sem_envio'});
            if (envio.recebido < envio.bytes)
                return responder({erro: 'ordem', recebido: envio.recebido});
            if (placa.recusar) {
                envio = null;
                return responder({erro: 'recusado', motivo: placa.recusar});
            }
            const {nome, onde, bytes, corpo} = envio, velho = itens.findIndex(p => p.nome === nome);
            if (velho >= 0)
                itens.splice(velho, 1);
            itens.push({nome, onde, bytes, serve: true, corpo});
            tela = onde;
            envio = null;
            return responder({onde});
        }
        case 'cancelar':
            envio = null;
            return responder({});
        case 'mostrar':
            if (!achado)
                return responder({erro: 'nao_achei'});
            tela = achado.onde;
            return responder({onde: tela});
        case 'apagar':
            if (!achado)
                return responder({erro: 'nao_achei'});
            itens.splice(itens.indexOf(achado), 1);
            if (tela === achado.onde)
                tela = itens[0]?.onde ?? 0;
            return responder({onde: achado.onde});
        }
    }

    function receber(texto) {
        linha += texto;
        for (let fim; (fim = linha.indexOf('\n')) >= 0; linha = linha.slice(fim + 1)) {
            const l = linha.slice(0, fim);
            if (!l || muda)
                continue;
            if (l === '>status')
                placa.dizer('I (9) log: rede\n@status {"board":"Outra","device":{"ssid":"segredo"}}\n');
            const m = /^>pers (\d+) (\w+) ?(\S*) ?(\S*) ?(\S*)$/.exec(l);
            if (!m || !firmware)
                continue;
            pedidos.push(m[2]);
            // aoPedir pode devolver 'perder', para o pedido não chegar, ou 'calar', para a resposta não voltar.
            const destino = placa.aoPedir(m[2], pedidos.length, l);
            if (destino === 'perder')
                continue;
            const dizer = placa.dizer;
            if (destino === 'calar')
                placa.dizer = () => {};
            atender(...m.slice(1));
            placa.dizer = dizer;
        }
    }

    const serial = placa.serial = {
        readable: null, writable: null, abertura: 0, sinais: [],
        getInfo: () => ({usbVendorId: 0x303a, usbProductId: 0x1001}),
        async open() {
            if (ocupada)
                throw new Error('Failed to open serial port.');
            this.abertura++;
            this.readable = new ReadableStream({start(c) { fluxo = c; }});
            this.writable = new WritableStream({write(b) { const t = new TextDecoder().decode(b); escritas.push(t); receber(t); }});
        },
        async setSignals(s) { this.sinais.push(s); },
        async close() { fluxo = null; this.readable = this.writable = null; }
    };
    placa.liberar = () => { ocupada = false; };
    return placa;
}

// O navigator.serial de uma aba. permitidas são as placas que a pessoa já deixou usar.
export function criarNavigatorSerial(placa, {permitida = false} = {}) {
    const ouvintes = [];
    return {
        pedidos: 0,
        async requestPort() { this.pedidos++; permitida = true; return placa.serial; },
        getPorts: async () => permitida ? [placa.serial] : [],
        addEventListener: (tipo, f) => { ouvintes.push([tipo, f]); },
        ligarCabo: () => Promise.all(ouvintes.filter(([t]) => t === 'connect').map(([, f]) => f()))
    };
}

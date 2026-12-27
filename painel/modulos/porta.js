// Conversa com a placa pelo cabo USB: abre a porta, manda um pedido por vez e espera a resposta com o mesmo número.
// O log da placa passa pela mesma porta. Ele é jogado fora aqui, sem ser guardado nem mostrado.
import {crc32} from './zip.js';

const RESPOSTA = /@pers (\d+) (\{.*\})/;
const MAIOR_LINHA = 4096;
// Até quanto cabe numa linha do console da placa, que tem 1.023 letras.
export const BYTES_POR_PEDACO = 720;

// codigo diz o que houve, e quem mostra escolhe a frase. detalhe é o que a placa respondeu.
export class ErroDaPlaca extends Error {
    constructor(codigo, detalhe = {}) {
        super(codigo);
        this.codigo = codigo;
        this.detalhe = detalhe;
    }
}

// Base64 sem as letras que o console da placa trata como teclas quando o começo da linha se perde.
const TROCAS = {a: '!', d: '#', m: '$', p: '%', s: '&', u: '*', w: '-', z: '.'};
export const codificar = bytes => btoa(String.fromCharCode(...bytes)).replace(/[admpsuwz]/g, c => TROCAS[c]);
export const pedacoEmTexto = bytes => `${crc32(bytes).toString(16).padStart(8, '0')} ${codificar(bytes)}`;

export const nomeEmTexto = base64 => new TextDecoder().decode(Uint8Array.from(atob(base64), c => c.charCodeAt(0)));

const relogioReal = {
    agora: () => performance.now(),
    // Devolve uma função que desiste do aviso.
    avisar(ms, fazer) { const t = setTimeout(fazer, ms); return () => clearTimeout(t); }
};

// serial é uma SerialPort do navegador, ainda fechada. aoCair é chamada uma vez se a porta sumir sem fechar() ter sido pedido.
export function criarPorta(serial, {aoCair = () => {}, relogio = relogioReal} = {}) {
    const letras = new TextEncoder();
    let leitor = null, escritor = null, leitura = null, aberta = false, resto = '', numero = 0, espera = null, outraPlaca = false;

    function linha(texto) {
        if (texto.includes('@status {'))
            outraPlaca = true;
        const achado = RESPOSTA.exec(texto);
        if (!achado || !espera || Number(achado[1]) !== espera.numero)
            return;
        let valor;
        try {
            valor = JSON.parse(achado[2]);
        } catch {
            return;   // uma linha estragada vale como resposta que não chegou
        }
        espera.receber(valor);
    }
    function cair() {
        if (!aberta)
            return;
        aberta = false;
        espera?.falhar(new ErroDaPlaca('cabo'));
        aoCair();
    }
    async function ler() {
        const texto = new TextDecoder();
        while (aberta && serial.readable) {
            leitor = serial.readable.getReader();
            try {
                for (;;) {
                    const {value, done} = await leitor.read();
                    if (done)
                        break;
                    const linhas = (resto + texto.decode(value, {stream: true})).split('\n');
                    resto = linhas.pop().slice(-MAIOR_LINHA);
                    linhas.forEach(linha);
                }
            } catch {
                // Um erro de leitura passageiro troca serial.readable por outro. Com o cabo solto, ele vira null.
            } finally {
                leitor.releaseLock();
            }
            if (aberta)
                await new Promise(r => relogio.avisar(50, r));
        }
        cair();
    }

    // Uma tentativa: manda a linha e junta as respostas até completa(respostas) dizer que chega.
    function tentar(texto, meu, prazo, completa) {
        return new Promise((resolver, falhar) => {
            const respostas = [];
            const terminar = f => valor => { desistir(); espera = null; f(valor); };
            const desistir = relogio.avisar(prazo, () => terminar(falhar)(new ErroDaPlaca('sem_resposta')));
            espera = {
                numero: meu, falhar: terminar(falhar),
                receber(valor) {
                    // A placa ainda atende a tentativa anterior: a resposta dela tem este mesmo número.
                    if (valor.erro === 'ocupada')
                        return;
                    respostas.push(valor);
                    if (valor.erro || completa(respostas))
                        terminar(resolver)(respostas);
                }
            };
            // A quebra antes encerra uma linha que tenha ficado pela metade na placa.
            escritor.write(letras.encode(`\n>pers ${meu} ${texto}\n`)).catch(cair);
        });
    }

    return {
        get aberta() { return aberta; },
        // Alguém respondeu do outro lado, mas não os personagens: é um firmware sem eles.
        get outraPlaca() { return outraPlaca; },
        async abrir() {
            try {
                await serial.open({baudRate: 115200, bufferSize: 16384});
            } catch {
                throw new ErroDaPlaca('porta');
            }
            // Com RTS preso e DTR solto, o chip reinicia. RTS sai antes, e a placa continua ligada (conferido no Chrome e no Edge do
            // Windows em 25/12/2026).
            await serial.setSignals({requestToSend: false}).catch(() => {});
            await serial.setSignals({dataTerminalReady: false, requestToSend: false}).catch(() => {});
            escritor = serial.writable.getWriter();
            aberta = true;
            leitura = ler();
        },
        // Pergunta o estado geral, que todo firmware do Muse responde. Só interessa se responde.
        sondar: () => escritor.write(letras.encode('\n>status\n')).catch(cair),
        // Repete com o mesmo número até a resposta chegar. Todo pedido pode ser repetido sem estragar nada.
        // Devolve a lista de respostas, ou a primeira se completa não for dada. Um erro da placa vira ErroDaPlaca.
        async pedir(texto, {prazo = 3000, vezes = 4, completa} = {}) {
            const meu = numero = numero % 4e9 + 1;
            for (let vez = 1; ; vez++) {
                if (!aberta)
                    throw new ErroDaPlaca('cabo');
                try {
                    const respostas = await tentar(texto, meu, prazo, completa ?? (() => true));
                    if (respostas.at(-1).erro)
                        throw new ErroDaPlaca(respostas.at(-1).erro, {...respostas.at(-1), vez});
                    return completa ? respostas : respostas[0];
                } catch (erro) {
                    if (erro.codigo !== 'sem_resposta' || vez >= vezes)
                        throw erro;
                }
            }
        },
        async fechar() {
            aberta = false;
            espera?.falhar(new ErroDaPlaca('cabo'));
            await leitor?.cancel().catch(() => {});
            await leitura?.catch(() => {});
            try {
                escritor?.releaseLock();
                await serial.close();
            } catch {
                // O cabo saiu antes: não há o que fechar.
            }
        }
    };
}

// A área “Placa”: conecta, lista, envia, mostra e apaga personagens, e diz em português o que deu errado. Não toca na página.
// Quem guarda os personagens é a placa. Aqui só fica o que ela respondeu por último.
import {CABECALHO, nomeNoArquivo} from './placa.js';
import {BYTES_POR_PEDACO, ErroDaPlaca, codificar, criarPorta, nomeEmTexto, pedacoEmTexto} from './porta.js';

export const PROTOCOLO = 1;
// A porta USB do próprio ESP32-S3.
export const FILTRO = {usbVendorId: 0x303a, usbProductId: 0x1001};
const ESPERA_DA_PAUSA = 500, ESPERA_DA_PERGUNTA = 2500, PERGUNTAS = 7;
const ERROS_SEGUIDOS = 5;

export const tamanho = bytes => bytes < 2 ** 20 ? Math.ceil(bytes / 1024).toLocaleString('pt-BR') + ' KB' :
    (bytes / 2 ** 20).toLocaleString('pt-BR', {maximumFractionDigits: 1, minimumFractionDigits: 1}) + ' MB';

const FRASES = {
    porta: () => 'Não consegui abrir a porta da placa. Feche outra aba do painel ou outro programa que esteja usando a placa e tente de novo.',
    cabo: () => 'A placa saiu do cabo. Confira o cabo e conecte de novo.',
    cabo_no_envio: ({nome}) => `O cabo soltou no meio do envio de “${nome}”. Os outros personagens continuam na placa. Ligue o cabo e envie de novo.`,
    sem_resposta: () => 'A placa parou de responder. Confira se ela está ligada, solte o cabo, ligue de novo e conecte outra vez.',
    muda: () => 'A placa não respondeu. Confira se ela está ligada e se é a placa certa, e tente de novo.',
    firmware: () => 'Esta placa responde, mas o firmware dela não recebe personagens pelo painel. Grave nela o firmware do Musegotchi.',
    versao: () => 'O firmware da placa e este painel são de versões diferentes. Atualize os dois.',
    guarda: () => 'Esta placa não tem lugar para guardar personagens: a memória dela é menor ou está ocupada por outra coisa.',
    grande: () => 'Este personagem é grande demais para a placa: não sobraria memória para a conversa. Tire um chapéu ou troque de base.',
    espaco: ({precisa, livre, maior}) => `Não cabe: este personagem ocupa ${tamanho(precisa)} e ${livre < precisa ? `só há ${tamanho(livre)} livres` :
        `o espaço livre está dividido, com no máximo ${tamanho(maior)} seguidos`}. Apague algum personagem da placa e envie de novo.`,
    recusado: ({motivo}) => `A placa recusou o personagem: ${motivo}.`,
    flash: () => 'A placa não conseguiu gravar o personagem. Tente de novo.',
    sem_envio: () => 'A placa reiniciou ou desistiu do envio no meio. Envie de novo.',
    nao_achei: () => 'Este personagem não está mais na placa.',
    interferencia: () => 'O cabo está falhando: os dados chegam estragados na placa. Troque o cabo ou a entrada USB.'
};
export const frase = ({codigo, detalhe}) => (FRASES[codigo] ?? (() => `A placa respondeu algo que o painel não entende (${codigo}).`))(detalhe);

const relogioReal = {agora: () => performance.now(), esperar: ms => new Promise(r => setTimeout(r, ms))};

// serial é navigator.serial, ou undefined. tela traz mostrar(estado), dizer(texto), erro(texto) e perguntar(texto, botao).
//
// O estado é {situacao, aviso, firmware, personagens, tela, livre, total, ocupada, envio}. situacao é: sem_suporte, desligada,
// ligando ou ligada. aviso explica por que está desligada. envio é null ou {nome, feito, total, pausa, restante, cancelando}.
export function criarAparelho({serial, tela, relogio = relogioReal, abrirPorta = criarPorta}) {
    const VAZIO = {firmware: '', personagens: [], tela: 0, livre: 0, maior: 0, total: 0, bloco: 0, ocupada: false, envio: null};
    let estado = {situacao: serial ? 'desligada' : 'sem_suporte', aviso: '', ...VAZIO};
    let porta = null;
    // Se a porta caiu sem a pessoa pedir, ela volta sozinha quando o cabo voltar.
    let voltar = false;
    // A pessoa clicou em Cancelar no envio que está em andamento.
    let desistiu = false;

    function mudar(mudanca) {
        estado = {...estado, ...mudanca};
        tela.mostrar(estado);
    }
    async function soltar(aviso = '') {
        const antiga = porta;
        porta = null;
        mudar({situacao: 'desligada', aviso, ...VAZIO});
        await antiga?.fechar();
    }

    async function listar(opcoes) {
        const respostas = await porta.pedir('lista', {...opcoes, completa: r => r.length > (r[0].quantos ?? 0)});
        const [geral, ...itens] = respostas;
        if (geral.protocolo !== PROTOCOLO)
            throw new ErroDaPlaca('versao');
        mudar({firmware: geral.firmware, tela: geral.tela, bloco: geral.bloco, livre: geral.livres * geral.bloco, maior: geral.maior * geral.bloco,
            total: geral.blocos * geral.bloco, personagens: itens.map(({onde, bytes, serve, nome}) => ({onde, bytes, serve, nome: nomeEmTexto(nome)}))});
    }

    async function ligar(escolhida) {
        mudar({situacao: 'ligando', aviso: '', ...VAZIO});
        const esta = porta = abrirPorta(escolhida, {aoCair() {
            if (porta === esta) {
                voltar = true;
                soltar(FRASES.cabo());
            }
        }});
        try {
            await esta.abrir();
            // Abrir a porta ou ligar o cabo pode ter reiniciado a placa. A pergunta se repete até ela acordar.
            for (let vez = 1; ; vez++) {
                try {
                    await listar({prazo: ESPERA_DA_PERGUNTA, vezes: 1});
                    break;
                } catch (erro) {
                    if (erro.codigo !== 'sem_resposta')
                        throw erro;
                    if (esta.outraPlaca && vez > 2)
                        throw new ErroDaPlaca('firmware');
                    if (vez === PERGUNTAS)
                        throw new ErroDaPlaca('muda');
                    esta.sondar();
                }
            }
            mudar({situacao: 'ligada'});
            return true;
        } catch (erro) {
            if (porta === esta)
                await soltar(frase(erro));
            return false;
        }
    }

    const pedir = (pedido, opcoes) => porta ? porta.pedir(pedido, opcoes) : Promise.reject(new ErroDaPlaca('cabo'));

    // Repete enquanto a placa estiver ocupada com a conversa. aoPausar pode lançar um erro para desistir.
    async function insistir(pedido, opcoes, aoPausar = () => {}) {
        for (;;) {
            const resposta = await pedir(pedido, opcoes);
            aoPausar(Boolean(resposta.pausa));
            if (!resposta.pausa)
                return resposta;
            await relogio.esperar(ESPERA_DA_PAUSA);
        }
    }

    // Uma ação por vez. No fim, a lista mostra o que ficou na placa, dê certo ou não.
    async function agir(fazer) {
        if (estado.situacao !== 'ligada' || estado.ocupada)
            return false;
        mudar({ocupada: true});
        let certo = false;
        try {
            certo = await fazer();
        } catch (erro) {
            if (!(erro instanceof ErroDaPlaca))
                throw erro;
            tela.erro(frase(erro));
            if (erro.codigo === 'sem_resposta')
                await soltar(frase(erro));
        } finally {
            if (porta) {
                await listar().catch(() => {});
                mudar({ocupada: false, envio: null});
            }
        }
        return certo;
    }

    // Manda o arquivo inteiro. Sai com um erro 'cancelado' se a pessoa desistir.
    async function mandar(bytes, substituir, andar) {
        let pausado = false;
        const vigiar = pausa => {
            if (pausa !== pausado)
                andar({pausa});
            pausado = pausa;
            if (desistiu)
                throw new ErroDaPlaca('cancelado');
        };
        const comeco = await insistir(`comecar ${Number(substituir)} ${codificar(bytes.subarray(0, CABECALHO))}`, {}, vigiar);
        const partida = relogio.agora(), inicio = comeco.recebido;
        let pos = inicio, parado = 0, ruins = 0;
        while (pos < bytes.length) {
            const antes = relogio.agora(), texto = pedacoEmTexto(bytes.subarray(pos, pos + BYTES_POR_PEDACO));
            let pausou = false;
            try {
                pos = (await insistir(`pedaco ${pos} ${texto}`, {}, pausa => { pausou ||= pausa; vigiar(pausa); })).recebido;
                ruins = 0;
            } catch (erro) {
                // A placa diz de onde continuar.
                if (erro.codigo !== 'ordem' && erro.codigo !== 'pedaco')
                    throw erro;
                if (++ruins > ERROS_SEGUIDOS)
                    throw new ErroDaPlaca('interferencia');
                pos = erro.detalhe.recebido;
            }
            const agora = relogio.agora();
            parado += pausou ? agora - antes : 0;
            const porByte = (agora - partida - parado) / (pos - inicio);
            andar({feito: pos, restante: pos > inicio ? Math.ceil(porByte * (bytes.length - pos) / 1000) : null});
        }
        await insistir(`terminar ${comeco.onde}`, {prazo: 10000}, vigiar);
    }

    return {
        estado: () => estado,
        // Pede ao navegador que a pessoa escolha a placa. Precisa vir de um clique.
        async conectar() {
            if (estado.situacao !== 'desligada')
                return false;
            let escolhida;
            try {
                escolhida = await serial.requestPort({filters: [FILTRO]});
            } catch {
                return false;   // a pessoa fechou a escolha
            }
            return ligar(escolhida);
        },
        // Volta às placas que a pessoa já permitiu, sem perguntar.
        async reconectar() {
            if (estado.situacao !== 'desligada')
                return false;
            const permitidas = await serial.getPorts().catch(() => []);
            for (const p of permitidas) {
                const {usbVendorId, usbProductId} = p.getInfo();
                if (usbVendorId === FILTRO.usbVendorId && usbProductId === FILTRO.usbProductId && await ligar(p))
                    return true;
            }
            return false;
        },
        // O navegador avisou que um cabo entrou.
        async cabo() {
            if (voltar && await this.reconectar())
                voltar = false;
        },
        desconectar() {
            voltar = false;
            return soltar();
        },
        // bytes é o arquivo de placa.js. Devolve true se o personagem ficou na placa e na tela dela.
        enviar: bytes => agir(async () => {
            const nome = nomeNoArquivo(bytes);
            await listar();
            const substituir = estado.personagens.some(p => p.nome === nome);
            if (substituir && !await tela.perguntar(`“${nome}” já está na placa. Substituir pelo que está no palco?`, 'Substituir'))
                return false;
            const precisa = Math.ceil(bytes.length / estado.bloco) * estado.bloco;
            const falta = () => new ErroDaPlaca('espaco', {precisa, livre: estado.livre, maior: estado.maior});
            if (porta && precisa > estado.maior)
                throw falta();
            const envio = {nome, feito: 0, total: bytes.length, pausa: false, restante: null, cancelando: false};
            const andar = mudanca => {
                Object.assign(envio, mudanca, {cancelando: desistiu});
                if (porta)
                    mudar({envio: {...envio}});
            };
            desistiu = false;
            andar({});
            try {
                await mandar(bytes, substituir, andar);
            } catch (erro) {
                if (erro.codigo === 'cancelado') {
                    await pedir('cancelar');
                    tela.dizer(`Cancelei o envio de “${nome}”. O que já estava na placa continua lá.`);
                    return false;
                }
                throw erro.codigo === 'cabo' ? new ErroDaPlaca('cabo_no_envio', {nome}) : erro.codigo === 'espaco' ? falta() : erro;
            }
            tela.dizer(`“${nome}” está na placa e na tela dela.`);
            return true;
        }),
        cancelar() {
            if (!estado.envio)
                return;
            desistiu = true;
            mudar({envio: {...estado.envio, cancelando: true}});
        },
        mostrar: onde => agir(async () => {
            await insistir(`mostrar ${onde}`, {prazo: 5000});
            tela.dizer('');
            return true;
        }),
        apagar: onde => agir(async () => {
            const p = estado.personagens.find(x => x.onde === onde);
            if (!p || !await tela.perguntar(`Apagar “${p.nome}” da placa? Não dá para desfazer.`, 'Apagar'))
                return false;
            await insistir(`apagar ${onde}`, {prazo: 5000}).catch(erro => {
                // Na segunda tentativa, não achar quer dizer que a primeira deu certo e a resposta se perdeu.
                if (erro.codigo !== 'nao_achei' || erro.detalhe.vez === 1)
                    throw erro;
            });
            tela.dizer(`Apaguei “${p.nome}” da placa.`);
            return true;
        })
    };
}

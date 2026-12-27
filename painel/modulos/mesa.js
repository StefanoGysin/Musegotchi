// A mesa de montagem: guarda o que está em uso e decide o que cada ação muda. Não toca na página.
//
// Duas regras valem para tudo aqui:
// - peças, nome, escolhas para a placa, personagem em cena e permissão de salvar mudam juntos, num estado só, ou não mudam;
// - vale a última escolha da pessoa, contada pela ordem dos cliques, não pela ordem em que as leituras terminam.
//
// invariante (garantido por uso.test.mjs e mesa.test.mjs): só um personagem inteiro em cena pode ser salvo ou virar rascunho.
import {ErroDoPacote} from './zip.js';
import {PADRAO, comGesto} from './escolhas.js';
import {ErroDeMontagem, abrirMontagem, criarMontagem, descrever, marcarPecas, resolver, textoDeExportacao} from './personagens.js';
import {VAZIA, despir, vagaDeDesenho, vestir} from './roupas.js';

const MAX_IMPORTACAO = 2 ** 20;

// O estado é {pacote, selecao, nome, aberto, escolhas, situacao, personagem}. escolhas é de escolhas.js. situacao é:
// vazia, sem peças; pendente, abrindo as peças; pronta, em cena; recusada, alguma peça não abriu ou nada aparece.
export const podeSalvar = ({situacao, selecao}) => situacao === 'pronta' && Boolean(selecao.base);

const pecasDa = ({base, cabeca, chapeus}) => [base, cabeca, ...chapeus.map(c => c.id)].filter(Boolean);
const lista = (ids, entradas) => ids.map(id => `#${id} · ${entradas.get(id).nome}`).join(', ');

// tela traz preparar(novo, antigo), que monta o que vai mostrar e devolve uma função que só o coloca no lugar,
// abrindo(nome ou null), salvos(), dizer(texto), erro(erro), perguntar(texto, botao, valor) e baixar(nome, texto).
// aparece(personagem, pacote) diz se ele tem ao menos uma pose que o palco mostra. semImagem(personagem, pacote, momentos) diz
// quais dos momentos com gesto trocado perderam a imagem, como [{momento, frase}].
export function criarMesa({abrirPacote, armario, rascunho, aparece, semImagem = () => [], tela: pagina}) {
    let estado = {pacote: null, selecao: VAZIA, nome: '', aberto: null, escolhas: PADRAO, situacao: 'vazia', personagem: null};
    // O que a página diz agora. Um aviso que chega no fim da mesma ação entra depois dele, em vez de apagá-lo.
    let dito = '';
    const tela = {...pagina, dizer(texto) { dito = texto; pagina.dizer(texto); }};
    // esperando: a montagem da última vez não coube no pacote aberto e continua guardada.
    let esperando = false;
    // Cada ação recebe um número. ultima é a mais recente que escolhe pacote ou personagem. cena é a que está na tela.
    let numero = 0, ultima = 0, cena = 0, lance = 0;
    // Quando a pessoa digitou o nome pela última vez, na mesma contagem.
    let digitado = 0;
    let abrindo = 0, abertura = Promise.resolve();

    const nova = () => ultima = ++numero;
    const vale = n => n === ultima && n >= cena;
    // O nome que uma escolha traz só entra se a pessoa não digitou outro depois dela.
    const nomeVigente = (n, nome) => digitado > n ? estado.nome : nome;
    // Uma importação espera pela escolha em curso, desde o clique e não só durante a leitura.
    function acompanhar(n, promessa) {
        if (vale(n))
            abertura = promessa.catch(() => {});
        return promessa;
    }

    function avancar(mudanca) {
        const novo = {...estado, ...mudanca};
        const colocar = tela.preparar(novo, estado);
        estado = novo;
        colocar();
    }

    function anotar() {
        if (estado.pacote && !esperando && (estado.situacao === 'pronta' || estado.situacao === 'vazia'))
            rascunho.anotar({nome: estado.nome, aberto: estado.aberto, pecas: marcarPecas(estado.selecao, estado.pacote.entradas), escolhas: estado.escolhas});
    }

    async function reunir(pacote, {base, cabeca, chapeus}) {
        const [b, c, ...cs] = await Promise.all([base, cabeca, ...chapeus.map(x => x.id)].map(id => id && pacote.peca(id)));
        return {base: b, cabeca: c, chapeus: Object.fromEntries(chapeus.map((x, i) => [vagaDeDesenho(x.ocupacao), cs[i]]))};
    }

    // Põe uma montagem na mesa. A mudança aparece na hora, sem personagem, e a promessa diz se ele entrou em cena.
    // Uma falha antes disso não muda nada e sai como exceção.
    function propor(n, mudanca, {anota = true} = {}) {
        if (n < cena)
            return Promise.resolve(false);
        const {pacote, selecao} = {...estado, ...mudanca};
        const cheia = pecasDa(selecao).length > 0;
        avancar({...mudanca, situacao: cheia ? 'pendente' : 'vazia', personagem: null});
        const meu = ++lance;
        cena = n;
        const concluir = () => {
            if (anota) {
                esperando = false;
                anotar();
            }
            return true;
        };
        if (!cheia)
            return Promise.resolve(concluir());
        return reunir(pacote, selecao).then(personagem => {
            if (meu !== lance)
                return false;
            if (selecao.base && !aparece(personagem, pacote))
                throw new ErroDoPacote(`Peça ${pecasDa(selecao).join(', ')}: nenhum gesto aparece no palco, e assim não dá para salvar.` +
                    (pecasDa(selecao).length > 1 ? ' Troque ou tire uma delas.' : ' Escolha outra.'));
            // Um gesto escolhido que este personagem não tem volta ao padrão do momento.
            const perdidos = selecao.base ? semImagem(personagem, pacote, estado.escolhas.momentos) : [];
            const escolhas = perdidos.reduce((e, {momento}) => comGesto(e, momento, undefined), estado.escolhas);
            avancar({situacao: 'pronta', personagem, escolhas});
            if (perdidos.length)
                tela.dizer([dito, ...perdidos.map(p => p.frase)].filter(Boolean).join(' '));
            return concluir();
        }).catch(erro => {
            if (meu === lance) {
                avancar({situacao: 'recusada', personagem: null});
                tela.erro(erro);
            }
            return false;
        });
    }

    async function abrir(arquivo, n) {
        if (!vale(n))
            return false;
        abrindo = n;
        tela.abrindo(arquivo.name);
        let novo, falha;
        try {
            novo = await abrirPacote(arquivo);
        } catch (erro) {
            falha = erro;
        }
        const ultimoPacote = abrindo === n;
        if (ultimoPacote) {
            abrindo = 0;
            tela.abrindo(null);
        }
        if (!vale(n)) {
            if (ultimoPacote)
                tela.dizer(`Deixei “${arquivo.name}” de lado, porque você fez outra escolha depois.`);
            return false;
        }
        if (falha) {
            tela.erro(new ErroDoPacote(`Não abri “${arquivo.name}”. ${falha.message}${estado.pacote ? ' O pacote anterior continua aberto.' : ''}`));
            return false;
        }
        novo.nome = arquivo.name;
        // O rascunho volta inteiro, com nome e peças, ou espera inteiro pelo pacote certo.
        let volta = {selecao: VAZIA, nome: estado.nome, aberto: null, escolhas: PADRAO}, aviso = '', guardado = null, espera = false;
        try {
            guardado = rascunho.ler();
            if (guardado) {
                const {selecao, mudadas} = resolver(guardado.pecas, novo.entradas);
                volta = {selecao, nome: guardado.nome, aberto: guardado.aberto && armario.ler(guardado.aberto) ? guardado.aberto : null, escolhas: guardado.escolhas};
                aviso = [mudadas.length ? `A montagem voltou, mas ${mudadas.map(id => '#' + id).join(', ')} mudou no pacote. Confira o desenho.` : '',
                    guardado.aviso].filter(Boolean).join(' ');
            }
        } catch (erro) {
            volta.nome = '';
            espera = Boolean(guardado);
            aviso = guardado ? `A montagem que estava na tela não voltou. ${erro.message} Ela volta quando você abrir o pacote certo, se não montar outra antes.` : erro.message;
        }
        tela.dizer(aviso);
        volta.nome = nomeVigente(n, volta.nome);
        try {
            propor(n, {pacote: novo, ...volta}, {anota: digitado > n && !espera});
        } catch (erro) {
            tela.erro(erro);
            return false;
        }
        esperando = espera;
        return true;
    }

    // Leva um personagem salvo para a tela. Quem chama já conferiu a vez. aviso é o da leitura das escolhas dele.
    function mostrar(n, registro, aviso = registro.aviso) {
        try {
            if (!registro.montagem)
                throw new ErroDeMontagem(registro.erro);
            const {selecao, mudadas} = resolver(registro.montagem, estado.pacote.entradas);
            tela.dizer([mudadas.length ? `Abri “${registro.nome}”, mas ${mudadas.map(id => '#' + id).join(', ')} mudou no pacote desde que você salvou. Confira o desenho.` : '',
                aviso].filter(Boolean).join(' '));
            return propor(n, {selecao, nome: nomeVigente(n, registro.nome), aberto: registro.chave, escolhas: registro.escolhas});
        } catch (erro) {
            tela.erro(new ErroDeMontagem(`Não abri “${registro.nome}”. ${erro.message} Ele continua salvo.`));
            return Promise.resolve(false);
        }
    }

    // Roda uma ação sobre os salvos e mostra a lista como ficou, dê certo ou não.
    async function comSalvos(fazer) {
        try {
            await fazer();
        } catch (erro) {
            tela.erro(erro);
        }
        tela.salvos();
    }

    return {
        estado: () => estado, nova, vale, acompanhar,
        abrirArquivo: (arquivo, n) => acompanhar(n, abrir(arquivo, n)),
        abrirSalvo(chave, n) {
            const registro = armario.ler(chave);
            tela.salvos();
            if (!registro) {
                tela.erro(new ErroDeMontagem('Este personagem foi apagado em outra aba.'));
                return Promise.resolve(false);
            }
            return mostrar(n, registro);
        },
        vestir(peca, ocupacao) {
            try {
                const {selecao, tirados} = vestir(estado.selecao, peca, estado.pacote.entradas, ocupacao);
                const n = nova();
                tela.dizer(tirados.length ? `Saiu do personagem, por não combinar com a escolha nova: ${lista(tirados, estado.pacote.entradas)}.` : '');
                return propor(n, {selecao});
            } catch (erro) {
                tela.erro(erro);
                return Promise.resolve(false);
            }
        },
        tirar(id) {
            tela.dizer('');
            return propor(nova(), {selecao: despir(estado.selecao, id)});
        },
        // Digitar o nome ou salvar também é continuar o trabalho, sem cancelar um pacote que está abrindo.
        digitar(nome) {
            digitado = ++numero;
            estado = {...estado, nome};
            anotar();
        },
        // Troca as escolhas para a placa do personagem em cena. Não salva nem envia nada.
        escolher(escolhas) {
            if (!podeSalvar(estado))
                return;
            numero++;
            avancar({escolhas});
            anotar();
        },
        salvar: () => comSalvos(async () => {
            numero++;
            if (!podeSalvar(estado))
                throw new ErroDeMontagem('Só dá para salvar um personagem que está em cena.');
            const salvo = estado, montagem = criarMontagem(salvo.nome, salvo.selecao, salvo.pacote.entradas, salvo.escolhas);
            let registro = armario.comNome(montagem.nome);
            if (!registro) {
                registro = await armario.criar(montagem);
            } else if (JSON.stringify(registro.montagem) !== JSON.stringify(montagem)) {
                // Trocar o conteúdo de um personagem salvo sempre pede confirmação, mesmo quando ele está aberto.
                if (!await tela.perguntar(`${descrever(registro)} já está salvo. Trocar pela montagem atual?`, 'Trocar'))
                    return;
                registro = await armario.trocar(registro, montagem);
            }
            tela.dizer(`Salvei “${montagem.nome}” neste navegador.`);
            // A tela pode ter mudado enquanto a pergunta estava aberta. O que foi salvo é o que ela mostrava ao clicar.
            if (estado.selecao === salvo.selecao && estado.pacote === salvo.pacote) {
                avancar({aberto: registro.chave});
                anotar();
            }
        }),
        renomear: chave => comSalvos(async () => {
            const registro = armario.ler(chave);
            if (!registro)
                return;
            const nome = await tela.perguntar(`Novo nome para ${descrever(registro)}`, 'Renomear', registro.nome);
            if (nome === null)
                return;
            const n = numero, novo = await armario.renomear(registro, nome);
            tela.dizer(registro.aviso);
            if (estado.aberto === chave) {
                avancar({nome: nomeVigente(n, novo.nome)});
                anotar();
            }
        }),
        apagar: chave => comSalvos(async () => {
            const registro = armario.ler(chave);
            if (!registro || !await tela.perguntar(`Apagar ${descrever(registro)}? Não dá para desfazer.`, 'Apagar'))
                return;
            await armario.apagar(registro);
            tela.dizer('');
            if (estado.aberto === chave) {
                avancar({aberto: null});
                anotar();
            }
        }),
        exportar: chave => comSalvos(async () => {
            const registro = armario.ler(chave);
            if (registro?.montagem)
                tela.baixar(registro.nome.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-') + '.montagem.json', textoDeExportacao(registro.montagem));
        }),
        async importar(arquivos) {
            const n = ++numero, feitos = [], falhas = [], avisos = [];
            for (const arquivo of arquivos) {
                try {
                    const {montagem, aviso} = abrirMontagem(await arquivo.slice(0, MAX_IMPORTACAO).text());
                    feitos.push(await armario.importar(montagem));
                    if (aviso)
                        avisos.push(aviso);
                } catch (erro) {
                    falhas.push(`“${arquivo.name}”: ${erro.message}`);
                }
            }
            tela.salvos();
            // Um pacote pedido antes da importação abre primeiro. A importação só ocupa a tela se for a última escolha.
            await abertura;
            if (feitos.length === 1 && !falhas.length && estado.pacote && n === numero)
                return mostrar(n, feitos[0], avisos[0]);
            const texto = [feitos.length ? `Importei ${feitos.map(f => `“${f.nome}”`).join(', ')}.` : '', falhas.length ? `Não importei ${falhas.join(' ')}` : '', ...new Set(avisos)].filter(Boolean).join(' ');
            if (falhas.length)
                tela.erro(new ErroDeMontagem(texto));
            else
                tela.dizer(texto);
            return false;
        }
    };
}

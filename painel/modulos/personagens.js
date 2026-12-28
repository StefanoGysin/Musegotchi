// Personagens salvos no navegador e montagens em arquivo. Guarda quais peças usar e as escolhas para a placa, nunca os desenhos.
// Cada personagem tem a própria chave no armazenamento, para uma gravação nunca tocar nas outras.
import {PADRAO, lerEscolhas, paraMontagem} from './escolhas.js';
import {problemas} from './roupas.js';

const PREFIXO = 'musegotchi.personagem.';
const FORMATO = 'musegotchi-montagem';
const MAX_TEXTO = 64 * 1024;
const MAX_NOME = 60;

export class ErroDeMontagem extends Error {}

const objeto = x => x !== null && typeof x === 'object' && !Array.isArray(x);

export function limparNome(nome) {
    const limpo = String(nome).replace(/\s+/g, ' ').trim();
    if (!limpo)
        throw new ErroDeMontagem('Dê um nome ao personagem.');
    if (limpo.length > MAX_NOME)
        throw new ErroDeMontagem(`O nome passa de ${MAX_NOME} letras.`);
    return limpo;
}

// Junto do ID vão o nome, o tipo, o sexo e o hash da ficha, para reconhecer a peça em outro pacote.
export function marcarPecas(selecao, entradas) {
    const marca = id => {
        const {tipo, nome, sexo, sha256} = entradas.get(id);
        return {id, tipo, nome, sexo, sha256};
    };
    return {
        base: selecao.base ? marca(selecao.base) : null, cabeca: selecao.cabeca ? marca(selecao.cabeca) : null,
        chapeus: selecao.chapeus.map(c => ({...marca(c.id), ocupacao: c.ocupacao}))
    };
}

// O campo placa só existe quando alguma escolha não é a padrão: uma montagem de antes dele continua igual.
const comEscolhas = (montagem, escolhas) => {
    const placa = paraMontagem(escolhas);
    return placa ? {...montagem, placa} : montagem;
};

export function criarMontagem(nome, selecao, entradas, escolhas = PADRAO) {
    if (!selecao.base)
        throw new ErroDeMontagem('Escolha um corpo ou uma montaria antes de salvar.');
    return comEscolhas({formato: FORMATO, versao: 1, nome: limparNome(nome), ...marcarPecas(selecao, entradas)}, escolhas);
}

// Confere peças marcadas que vêm de fora e descarta campos a mais. A base pode faltar.
export function lerPecas(m) {
    const peca = (p, onde) => {
        if (!objeto(p) || !/^[0-9]+$/.test(p.id) || !['id', 'tipo', 'nome', 'sexo', 'sha256'].every(c => typeof p[c] === 'string'))
            throw new ErroDeMontagem(`A montagem está incompleta: ${onde}.`);
        const {id, tipo, nome, sexo, sha256} = p;
        return {id, tipo, nome, sexo, sha256};
    };
    if (!objeto(m) || !Array.isArray(m.chapeus) || m.chapeus.length > 3 || m.base === undefined || m.cabeca === undefined)
        throw new ErroDeMontagem('A montagem está incompleta: falta a lista de peças.');
    return {
        base: m.base === null ? null : peca(m.base, 'base inválida'),
        cabeca: m.cabeca === null ? null : peca(m.cabeca, 'cabeça inválida'),
        chapeus: m.chapeus.map((c, i) => {
            const lida = peca(c, `chapéu ${i + 1} inválido`);
            if (typeof c.ocupacao !== 'string')
                throw new ErroDeMontagem(`A montagem está incompleta: chapéu ${i + 1} sem vaga.`);
            return {...lida, ocupacao: c.ocupacao};
        })
    };
}

// Devolve {montagem, escolhas, aviso}. aviso é '' ou diz que escolhas para a placa viraram o padrão.
export function abrirMontagem(texto) {
    if (texto.length > MAX_TEXTO)
        throw new ErroDeMontagem('O arquivo é grande demais para ser uma montagem.');
    let m;
    try {
        m = JSON.parse(texto);
    } catch {
        throw new ErroDeMontagem('O arquivo não é uma montagem: não consegui ler o conteúdo.');
    }
    if (!objeto(m) || m.formato !== FORMATO)
        throw new ErroDeMontagem('O arquivo não é uma montagem do painel.');
    if (m.versao !== 1)
        throw new ErroDeMontagem(`A montagem é da versão ${m.versao}, e o painel só conhece a versão 1.`);
    if (typeof m.nome !== 'string')
        throw new ErroDeMontagem('A montagem está incompleta: falta o nome.');
    const pecas = lerPecas(m);
    if (!pecas.base)
        throw new ErroDeMontagem('A montagem está incompleta: base inválida.');
    const {escolhas, aviso} = lerEscolhas(m.placa);
    return {montagem: comEscolhas({formato: FORMATO, versao: 1, nome: limparNome(m.nome), ...pecas}, escolhas), escolhas, aviso};
}
export const lerMontagem = texto => abrirMontagem(texto).montagem;

// Procura no pacote aberto as peças de uma montagem ou de marcarPecas.
// Recusa inteira se faltar uma ou se o número for de outra peça.
// mudadas lista as que têm o mesmo número e nome, mas conteúdo diferente do salvo.
export function resolver(montagem, entradas) {
    const pecas = [montagem.base, montagem.cabeca, ...montagem.chapeus].filter(Boolean);
    const faltas = pecas.filter(p => !entradas.has(p.id)).map(p => `#${p.id} · ${p.nome}`);
    if (faltas.length)
        throw new ErroDeMontagem(`O pacote aberto não tem ${faltas.length === 1 ? 'a peça' : 'as peças'} ${faltas.join(', ')}.`);
    const outras = pecas.filter(p => ['tipo', 'nome', 'sexo'].some(c => entradas.get(p.id)[c] !== p[c]));
    if (outras.length)
        throw new ErroDeMontagem('Neste pacote o número é de outra peça: ' +
            outras.map(p => `#${p.id} era ${p.nome} e agora é ${entradas.get(p.id).nome}`).join(', ') + '.');
    const selecao = {
        base: montagem.base?.id ?? null, cabeca: montagem.cabeca?.id ?? null,
        chapeus: montagem.chapeus.map(({id, ocupacao}) => ({id, ocupacao}))
    };
    const erros = problemas(selecao, entradas);
    if (erros.length)
        throw new ErroDeMontagem(`A montagem não é válida. ${erros.join('. ')}.`);
    return {selecao, mudadas: pecas.filter(p => entradas.get(p.id).sha256 !== p.sha256).map(p => p.id)};
}

// Todo texto que sai do painel passa pela mesma leitura que vai recebê-lo de volta.
function escrever(montagem, espacos) {
    const texto = JSON.stringify(montagem, null, espacos);
    lerMontagem(texto);
    return texto;
}
export const textoDeExportacao = montagem => escrever(montagem, 2);

const igual = (a, b) => a.localeCompare(b, 'pt-BR', {sensitivity: 'accent'}) === 0;

const pecasDe = ({base, cabeca, chapeus}) => [base, cabeca, ...chapeus].filter(Boolean).map(p => '#' + p.id).join(' ');
// Nome e peças de um registro, para a pessoa saber de que versão se fala.
export const descrever = r => r.montagem ? `“${r.nome}” (${pecasDe(r.montagem)})` : 'um personagem ilegível';

export class MudouEmOutraAba extends ErroDeMontagem {
    constructor(antes, agora) {
        super(agora ? `“${antes.nome}” mudou em outra aba enquanto você decidia, e não fiz nada. Agora é ${descrever(agora)}. Confira na lista e decida de novo.` :
            `“${antes.nome}” foi apagado em outra aba enquanto você decidia, e não fiz nada.`);
    }
}

// armazem segue a interface do localStorage. trancar(f) roda f sem que outra aba escreva ao mesmo tempo
// e passa a f se deu para conferir que esta aba vê a última escrita.
// Um registro é {chave, nome, montagem, escolhas, aviso, texto} e, quando ilegível, {montagem: null, erro}. O texto identifica a versão:
// trocar, renomear e apagar só valem para o registro exato que receberam, e só quando dá para conferir isso.
export function criarArmario(armazem, {trancar = f => f(true), novaChave = () => crypto.randomUUID()} = {}) {
    function ler(chave) {
        const texto = armazem.getItem(PREFIXO + chave);
        if (texto === null)
            return null;
        try {
            const lida = abrirMontagem(texto);
            return {chave, texto, nome: lida.montagem.nome, ...lida};
        } catch (erro) {
            // Um registro ilegível continua guardado e aparece na lista com o motivo.
            return {chave, texto, nome: 'Personagem ilegível', montagem: null, erro: erro.message};
        }
    }

    function listar() {
        const chaves = Array.from({length: armazem.length}, (_, i) => armazem.key(i)).filter(c => c?.startsWith(PREFIXO));
        return chaves.map(c => ler(c.slice(PREFIXO.length))).filter(Boolean)
            .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.chave.localeCompare(b.chave));
    }

    const comNome = nome => listar().find(p => p.montagem && igual(p.nome, nome));

    function gravar(chave, montagem) {
        const outro = comNome(montagem.nome);
        if (outro && outro.chave !== chave)
            throw new ErroDeMontagem(`Já existe um personagem chamado ${descrever(outro)}. Não gravei nada.`);
        const texto = escrever(montagem);
        try {
            armazem.setItem(PREFIXO + chave, texto);
        } catch {
            throw new ErroDeMontagem('O navegador não deixou salvar. O espaço pode ter acabado. Nada foi apagado.');
        }
        return ler(chave);
    }

    const seForAMesma = (registro, fazer) => trancar(conferido => {
        if (!conferido)
            throw new ErroDeMontagem(`Não consegui conferir se “${registro.nome}” mudou em outra aba, e não fiz nada. ` +
                'Ele continua salvo como estava. Recarregue a página e tente de novo. Se continuar assim, salve com outro nome ou exporte.');
        const agora = ler(registro.chave);
        if (agora?.texto !== registro.texto)
            throw new MudouEmOutraAba(registro, agora);
        return fazer();
    });

    return {
        ler, listar, comNome,
        criar: async montagem => trancar(() => gravar(novaChave(), montagem)),
        trocar: async (registro, montagem) => seForAMesma(registro, () => gravar(registro.chave, montagem)),
        async renomear(registro, nome) {
            if (!registro.montagem)
                throw new ErroDeMontagem('Este personagem não pode ser renomeado.');
            return seForAMesma(registro, () => gravar(registro.chave, {...registro.montagem, nome: limparNome(nome)}));
        },
        apagar: async registro => seForAMesma(registro, () => armazem.removeItem(PREFIXO + registro.chave)),
        // Nunca substitui um personagem: um nome repetido ganha um número.
        importar: async montagem => trancar(() => {
            let nome = montagem.nome;
            for (let n = 2; comNome(nome); n++)
                nome = `${montagem.nome.slice(0, MAX_NOME - 6)} (${n})`;
            return gravar(novaChave(), {...montagem, nome});
        })
    };
}

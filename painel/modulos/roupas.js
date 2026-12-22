// Regras de seleção do personagem: tipos, sexo, vagas dos chapéus e conflitos. Só dados, sem página.
// Uma seleção é {base, cabeca, chapeus: [{id, ocupacao}]}, com IDs e null onde falta escolha.
import {TIPOS, VAGAS} from './ragnarok.js';

export const VAZIA = Object.freeze({base: null, cabeca: null, chapeus: Object.freeze([])});

const ehBase = tipo => tipo === 'corpos' || tipo === 'montarias';
const vagasDe = ocupacao => ocupacao.split('+');
const ocupacaoValida = o => vagasDe(o).every(v => VAGAS.includes(v)) && new Set(vagasDe(o)).size === vagasDe(o).length;

// O motivo de a peça não poder ser usada, ou null. Um tipo desconhecido não derruba as demais.
export function indisponivel(peca) {
    if (!Object.hasOwn(TIPOS, peca.tipo))
        return `O painel não conhece o tipo “${peca.tipo}”.`;
    if (peca.tipo === 'chapeus' ? !peca.ocupacoes.every(ocupacaoValida) : peca.ocupacoes.length)
        return 'O pacote traz uma vaga que o painel não conhece.';
    if (!['masculino', 'feminino'].includes(peca.sexo) && !(peca.tipo === 'chapeus' && !peca.sexo))
        return 'O pacote traz um sexo que o painel não conhece.';
    return null;
}

export const vagaConhecida = peca => peca.ocupacoes.length > 0;
export const ocupacoesPossiveis = peca => vagaConhecida(peca) ? peca.ocupacoes : VAGAS;
export const vagaDeDesenho = ocupacao => VAGAS.find(v => vagasDe(ocupacao).includes(v));

const ids = s => [s.base, s.cabeca, ...s.chapeus.map(c => c.id)].filter(Boolean);

function sexoDe(selecao, entradas) {
    return ids(selecao).map(id => entradas.get(id).sexo).find(Boolean) ?? '';
}

function conflitos(selecao, id, ocupacao) {
    const pedidas = vagasDe(ocupacao);
    return selecao.chapeus.filter(c => c.id !== id && vagasDe(c.ocupacao).some(v => pedidas.includes(v)));
}

// Quem impede este chapéu de entrar, ou null. Um único chapéu desenhado numa das vagas pedidas dá lugar ao novo.
export function bloqueio(selecao, id, ocupacao) {
    const outros = conflitos(selecao, id, ocupacao);
    if (outros.length === 1 && vagasDe(ocupacao).includes(vagaDeDesenho(outros[0].ocupacao)))
        return null;
    return outros[0]?.id ?? null;
}

// Devolve {selecao, tirados}. tirados lista os IDs que saíram por sexo ou vaga, para a página contar.
export function vestir(selecao, peca, entradas, ocupacao) {
    if (indisponivel(peca))
        throw new Error(indisponivel(peca));
    const {id, tipo} = peca;
    let nova;
    if (ehBase(tipo)) {
        nova = {...selecao, base: id};
    } else if (tipo === 'cabecas') {
        nova = {...selecao, cabeca: id};
    } else {
        if (!ocupacoesPossiveis(peca).includes(ocupacao))
            throw new Error('Escolha uma vaga deste chapéu.');
        const dono = bloqueio(selecao, id, ocupacao);
        if (dono)
            throw new Error(`A vaga está ocupada por #${dono} · ${entradas.get(dono).nome}. Tire essa peça antes.`);
        const saem = new Set([id, ...conflitos(selecao, id, ocupacao).map(c => c.id)]);
        nova = {...selecao, chapeus: [...selecao.chapeus.filter(c => !saem.has(c.id)), {id, ocupacao}]};
    }
    // A base manda no sexo. Uma cabeça ou chapéu que não combina com ela não entra.
    const serve = outra => !outra || !peca.sexo || !entradas.get(outra).sexo || entradas.get(outra).sexo === peca.sexo;
    if (!ehBase(tipo) && !serve(selecao.base))
        throw new Error(`Esta peça é do sexo ${peca.sexo}, e o personagem é ${entradas.get(selecao.base).sexo}.`);
    nova = {
        base: serve(nova.base) ? nova.base : null, cabeca: serve(nova.cabeca) ? nova.cabeca : null,
        chapeus: nova.chapeus.filter(c => serve(c.id))
    };
    const ficaram = new Set(ids(nova));
    // A troca direta, peça por peça do mesmo lugar, dispensa aviso.
    const trocada = ehBase(tipo) ? selecao.base : tipo === 'cabecas' ? selecao.cabeca :
        selecao.chapeus.find(c => c.ocupacao === ocupacao)?.id;
    return {selecao: nova, tirados: ids(selecao).filter(i => !ficaram.has(i) && i !== trocada)};
}

export function despir(selecao, id) {
    return {
        base: selecao.base === id ? null : selecao.base, cabeca: selecao.cabeca === id ? null : selecao.cabeca,
        chapeus: selecao.chapeus.filter(c => c.id !== id)
    };
}

// Confere uma seleção vinda de fora. Devolve a lista de problemas, vazia quando ela pode ser montada.
export function problemas(selecao, entradas) {
    const lista = [], papel = (id, tipos) => {
        const p = entradas.get(id);
        const motivo = !p ? 'não existe neste pacote' : indisponivel(p) ?? (tipos.includes(p.tipo) ? null : 'é de outro tipo');
        if (motivo)
            lista.push(`#${id}: ${motivo}`);
        return !motivo;
    };
    let ok = !selecao.base || papel(selecao.base, ['corpos', 'montarias']);
    ok = (!selecao.cabeca || papel(selecao.cabeca, ['cabecas'])) && ok;
    for (const c of selecao.chapeus)
        ok = papel(c.id, ['chapeus']) && ok;
    if (!ok)
        return lista;
    const sexo = sexoDe(selecao, entradas);
    for (const id of ids(selecao))
        if (entradas.get(id).sexo && entradas.get(id).sexo !== sexo)
            lista.push(`#${id}: o sexo não combina com o resto do personagem`);
    const ocupadas = new Set(), vistos = new Set();
    for (const {id, ocupacao} of selecao.chapeus) {
        if (vistos.has(id))
            lista.push(`#${id}: o chapéu está repetido`);
        vistos.add(id);
        if (!ocupacoesPossiveis(entradas.get(id)).includes(ocupacao)) {
            lista.push(`#${id}: não pode ocupar a vaga “${ocupacao}”`);
            continue;
        }
        if (vagasDe(ocupacao).some(v => ocupadas.has(v)))
            lista.push(`#${id}: a vaga “${ocupacao}” já está ocupada por outro chapéu`);
        vagasDe(ocupacao).forEach(v => ocupadas.add(v));
    }
    return lista;
}

// Procura por pedaço do nome ou do número, com filtro de tipo e sexo. O chapéu sem sexo serve para os dois.
export function procurar(pecas, {termo = '', tipo = '', sexo = ''}) {
    const t = termo.trim().toLowerCase().replace(/^#/, '');
    return pecas.filter(p => (!tipo || p.tipo === tipo) && (!sexo || !p.sexo || p.sexo === sexo) &&
        (p.id.includes(t) || p.nome.toLowerCase().includes(t)));
}

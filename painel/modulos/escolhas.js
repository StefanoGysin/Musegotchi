// O que a pessoa escolhe para um personagem na placa: o tamanho, o gesto de cada momento e o tempo até o descanso.
// Só dados, sem página nem peças. Na montagem entra só o que é diferente do padrão, no campo opcional placa:
//     "placa": {"tamanho": 2.3, "momentos": {"toque": "ataque2"}, "descanso": 0}
// Sem o campo, vale o padrão. O que o painel não reconhece também vira o padrão, e quem lê recebe o aviso.
import {DESCANSO_PADRAO, TAMANHO_PADRAO} from './placa.js';
import {GESTOS, MOMENTOS} from './ragnarok.js';
import {MAIOR, MENOR} from './tamanho.js';

// Em segundos. 0 é nunca.
export const DESCANSOS = [5, 10, 15, 30, 60, 0];

// decimos é o tamanho vezes dez, em inteiro. momentos traz só os gestos trocados.
export const PADRAO = Object.freeze({decimos: TAMANHO_PADRAO, momentos: Object.freeze({}), descansoS: DESCANSO_PADRAO});

const objeto = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const padraoDe = momento => MOMENTOS.find(m => m.chave === momento).gesto;

export const gestoDe = (escolhas, momento) => escolhas.momentos[momento] ?? padraoDe(momento);

// Trocar pelo gesto padrão desfaz a escolha. A ordem é sempre a dos momentos, para escolhas iguais darem textos iguais.
export function comGesto(escolhas, momento, gesto) {
    const novos = {...escolhas.momentos, [momento]: gesto};
    return {...escolhas, momentos: Object.fromEntries(MOMENTOS.map(m => m.chave).filter(m => novos[m] && novos[m] !== padraoDe(m)).map(m => [m, novos[m]]))};
}

// O que vai para a montagem, ou undefined quando tudo é o padrão.
export function paraMontagem({decimos, momentos, descansoS}) {
    const placa = {
        ...decimos !== PADRAO.decimos && {tamanho: decimos / 10}, ...Object.keys(momentos).length && {momentos},
        ...descansoS !== PADRAO.descansoS && {descanso: descansoS}
    };
    return Object.keys(placa).length ? placa : undefined;
}

export const ehPadrao = escolhas => !paraMontagem(escolhas);

// Lê o campo placa vindo de fora. Devolve {escolhas, aviso}: aviso é '' ou uma frase com o que virou o padrão.
export function lerEscolhas(placa) {
    if (placa === undefined)
        return {escolhas: PADRAO, aviso: ''};
    if (!objeto(placa))
        return {escolhas: PADRAO, aviso: 'Não reconheci as escolhas para a placa e usei o padrão.'};
    const {tamanho, momentos, descanso, ...resto} = placa, ruins = [];
    let escolhas = PADRAO;
    const decimos = Math.round(tamanho * 10);
    if (typeof tamanho === 'number' && Math.abs(tamanho * 10 - decimos) < 1e-6 && decimos >= MENOR && decimos <= MAIOR)
        escolhas = {...escolhas, decimos};
    else if (tamanho !== undefined)
        ruins.push('o tamanho');
    for (const [momento, gesto] of Object.entries(objeto(momentos) ? momentos : {})) {
        const m = MOMENTOS.find(x => x.chave === momento);
        if (m && GESTOS.some(g => g.chave === gesto))
            escolhas = comGesto(escolhas, momento, gesto);
        else
            ruins.push(m ? `o gesto de ${m.nome}` : 'um momento');
    }
    if (momentos !== undefined && !objeto(momentos))
        ruins.push('os gestos');
    if (DESCANSOS.includes(descanso))
        escolhas = {...escolhas, descansoS: descanso};
    else if (descanso !== undefined)
        ruins.push('o descanso');
    if (Object.keys(resto).length)
        ruins.push('uma escolha');
    const lista = [...new Set(ruins)];
    return {escolhas, aviso: lista.length ? `Não reconheci ${lista.join(', ').replace(/, ([^,]*)$/, ' e $1')} para a placa e usei o padrão.` : ''};
}

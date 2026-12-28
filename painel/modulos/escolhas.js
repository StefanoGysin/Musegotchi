// O que a pessoa escolhe para um personagem na placa: o tamanho, a posição, o gesto de cada momento e o tempo até o descanso.
// Só dados, sem página nem peças. Na montagem entra só o que é diferente do padrão, no campo opcional placa:
//     "placa": {"tamanho": 2.3, "posicao": [12, -30], "momentos": {"toque": "ataque2"}, "descanso": 0}
// Sem o campo, vale o padrão. O que o painel não reconhece também vira o padrão, e quem lê recebe o aviso.
import {DESCANSO_PADRAO, TAMANHO_PADRAO} from './placa.js';
import {GESTOS, MOMENTOS} from './ragnarok.js';
import {DESVIO_MAXIMO, MAIOR, MENOR} from './tamanho.js';

// Em segundos. 0 é nunca.
export const DESCANSOS = [5, 10, 15, 30, 60, 0];

// decimos é o tamanho vezes dez, em inteiro. x e y dizem quanto o personagem sai do centro da tela, em pixels dela, para a
// direita e para baixo. momentos traz só os gestos trocados.
export const PADRAO = Object.freeze({decimos: TAMANHO_PADRAO, x: 0, y: 0, momentos: Object.freeze({}), descansoS: DESCANSO_PADRAO});

const objeto = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const padraoDe = momento => MOMENTOS.find(m => m.chave === momento).gesto;

export const gestoDe = (escolhas, momento) => escolhas.momentos[momento] ?? padraoDe(momento);

// Trocar pelo gesto padrão desfaz a escolha. A ordem é sempre a dos momentos, para escolhas iguais darem textos iguais.
export function comGesto(escolhas, momento, gesto) {
    const novos = {...escolhas.momentos, [momento]: gesto};
    return {...escolhas, momentos: Object.fromEntries(MOMENTOS.map(m => m.chave).filter(m => novos[m] && novos[m] !== padraoDe(m)).map(m => [m, novos[m]]))};
}

// Leva o personagem para outro lugar, sem passar do limite, e sempre em pixels pares, como a placa mostra.
export function comPosicao(escolhas, x, y) {
    const [novoX, novoY] = [x, y].map(v => Math.max(-DESVIO_MAXIMO, Math.min(DESVIO_MAXIMO, Math.round(v / 2) * 2)) + 0);
    return {...escolhas, x: novoX, y: novoY};
}

// O que vai para a montagem, ou undefined quando tudo é o padrão.
export function paraMontagem({decimos, x, y, momentos, descansoS}) {
    const placa = {
        ...decimos !== PADRAO.decimos && {tamanho: decimos / 10}, ...(x || y) && {posicao: [x, y]}, ...Object.keys(momentos).length && {momentos},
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
    const {tamanho, posicao, momentos, descanso, ...resto} = placa, ruins = [];
    let escolhas = PADRAO;
    const decimos = Math.round(tamanho * 10);
    if (typeof tamanho === 'number' && Math.abs(tamanho * 10 - decimos) < 1e-6 && decimos >= MENOR && decimos <= MAIOR)
        escolhas = {...escolhas, decimos};
    else if (tamanho !== undefined)
        ruins.push('o tamanho');
    if (Array.isArray(posicao) && posicao.length === 2 && posicao.every(v => Number.isInteger(v) && v % 2 === 0 && Math.abs(v) <= DESVIO_MAXIMO))
        escolhas = {...escolhas, x: posicao[0], y: posicao[1]};
    else if (posicao !== undefined)
        ruins.push('a posição');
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

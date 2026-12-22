// Entrega os armazenamentos da página. Quando o navegador os bloqueia, troca por outros só na memória,
// para dar para montar, testar e exportar, e diz que nada vai ficar guardado.

function naMemoria() {
    const dados = new Map();
    return {get length() { return dados.size; }, key: i => [...dados.keys()][i] ?? null, getItem: c => dados.get(c) ?? null,
        setItem: (c, v) => { dados.set(c, v); }, removeItem: c => { dados.delete(c); }};
}

// Devolve {aba, geral, bloqueado}. janela é o window.
export function abrirArmazens(janela) {
    let bloqueado = false;
    const abrir = nome => {
        try {
            const armazem = janela[nome];
            armazem.getItem('musegotchi');
            return armazem;
        } catch {
            bloqueado = true;
            return naMemoria();
        }
    };
    return {aba: abrir('sessionStorage'), geral: abrir('localStorage'), bloqueado};
}

// Uma escrita por vez entre todas as abas. Sem as travas do navegador, roda direto.
export function criarTranca(travas) {
    return async fazer => {
        let comecou = false;
        try {
            return await travas.request('musegotchi.personagens', () => {
                comecou = true;
                return fazer();
            });
        } catch (erro) {
            if (comecou)
                throw erro;
            return fazer();
        }
    };
}

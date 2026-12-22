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

const ESCRITAS = 'musegotchi.escritas';
const ESPERA_MAXIMA = 1000;

// O localStorage de uma aba pode levar alguns milissegundos para mostrar o que outra gravou.
// O contador do banco é o mesmo para todas. Esperar por ele garante que esta aba já vê a última escrita.
async function alcancar(geral, numero) {
    const limite = Date.now() + ESPERA_MAXIMA;
    // Passado o limite, o contador guardado aqui foi apagado, e não há o que esperar.
    while (Number(geral.getItem(ESCRITAS)) < numero && Date.now() < limite)
        await new Promise(r => setTimeout(r, 2));
}

// Uma escrita por vez entre todas as abas. contador traz lerEscritas e gravarEscritas, de lembrar.js.
// Sem as travas ou sem o banco do navegador, roda sem essa garantia.
export function criarTranca(travas, {contador, geral} = {}) {
    async function naVez(fazer) {
        let numero = null;
        try {
            numero = await contador.lerEscritas();
        } catch {
            return fazer();
        }
        await alcancar(geral, numero);
        const resultado = await fazer();
        try {
            geral.setItem(ESCRITAS, String(numero + 1));
            await contador.gravarEscritas(numero + 1);
        } catch {
            // por que: a escrita pedida já foi feita. Sem o contador, a próxima só perde a espera.
        }
        return resultado;
    }
    return async fazer => {
        let comecou = false;
        try {
            return await travas.request('musegotchi.personagens', () => {
                comecou = true;
                return naVez(fazer);
            });
        } catch (erro) {
            if (comecou)
                throw erro;
            return fazer();
        }
    };
}

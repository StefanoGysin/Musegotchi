// Entrega os armazenamentos da página. Quando o navegador os bloqueia, troca por outros só na memória,
// para dar para montar, testar e exportar, e diz que nada vai ficar guardado.

function naMemoria() {
    const dados = new Map();
    return {soDestaPagina: true, get length() { return dados.size; }, key: i => [...dados.keys()][i] ?? null, getItem: c => dados.get(c) ?? null,
        setItem: (c, v) => { dados.set(c, v); }, removeItem: c => { dados.delete(c); }};
}

// Devolve {aba, geral, bloqueado}. janela é o window. O que fica só na memória traz soDestaPagina.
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

const TRANCA = 'musegotchi.personagens';
const ESCRITAS = 'musegotchi.escritas';
const ESPERA_MAXIMA = 1000;

// O localStorage de uma aba pode levar alguns milissegundos para mostrar o que outra gravou.
// O contador do banco é o mesmo para todas. Esperar por ele garante que esta aba já vê a última escrita.
// Devolve false quando o prazo acaba antes disso.
async function alcancar(geral, numero) {
    const limite = Date.now() + ESPERA_MAXIMA;
    while (Number(geral.getItem(ESCRITAS)) < numero) {
        if (Date.now() >= limite)
            return false;
        await new Promise(r => setTimeout(r, 2));
    }
    return true;
}

// Uma escrita por vez entre todas as abas. contador traz lerEscritas e gravarEscritas, de lembrar.js.
// fazer recebe true só quando esta aba já vê tudo o que as outras gravaram. Sem as travas, sem o banco
// ou com o prazo estourado, recebe false: dá para criar algo novo, e não para mudar o que existe.
export function criarTranca(travas, {contador, geral} = {}) {
    // O número novo vai para o banco antes da gravação. Se ele falhar, nada foi mudado ainda.
    async function reservar() {
        try {
            const numero = await contador.lerEscritas();
            if (!await alcancar(geral, numero))
                return null;
            await contador.gravarEscritas(numero + 1);
            return numero + 1;
        } catch {
            return null;
        }
    }
    async function naVez(fazer) {
        const numero = await reservar();
        if (numero === null)
            return fazer(false);
        try {
            return await fazer(true);
        } finally {
            marcar(geral, numero);
        }
    }
    return async fazer => {
        let comecou = false;
        try {
            return await travas.request(TRANCA, () => {
                comecou = true;
                return naVez(fazer);
            });
        } catch (erro) {
            if (comecou)
                throw erro;
            return fazer(false);
        }
    };
}

function marcar(geral, numero) {
    try {
        geral.setItem(ESCRITAS, String(numero));
    } catch {
        // por que: sem espaço, as próximas mudanças são recusadas até acertarContador conseguir gravar.
    }
}

// Uma aba fechada entre a reserva e a gravação deixa o banco à frente, e toda mudança seria recusada.
// A página que acaba de abrir leu o armazenamento de novo. Se ele continua atrás depois da espera, com a
// tranca na mão, não há gravação a caminho, e o número daqui passa a ser o do banco.
export async function acertarContador(travas, {contador, geral}) {
    try {
        await travas.request(TRANCA, async () => {
            const numero = await contador.lerEscritas();
            if (!await alcancar(geral, numero))
                marcar(geral, numero);
        });
    } catch {
        // por que: sem as travas ou sem o banco não há contador, e cada mudança já é recusada na hora.
    }
}

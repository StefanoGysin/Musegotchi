// A montagem que está na tela, guardada a cada mudança para voltar depois de recarregar.
// Fica fora dos personagens salvos e nunca os altera.
import {ErroDeMontagem, lerPecas} from './personagens.js';

const CHAVE = 'musegotchi.rascunho';

// armazens seguem a interface do localStorage, em ordem de preferência: o da aba e o do navegador.
// Assim cada aba volta com a própria montagem, e uma aba nova traz a última.
export function criarRascunho(armazens) {
    let atual = null;
    return {
        // estado é {nome, aberto, pecas}: o nome digitado, a chave do personagem aberto ou null, e as peças marcadas.
        anotar(estado) {
            atual = estado;
            const texto = JSON.stringify({versao: 1, ...estado});
            for (const armazem of armazens)
                try {
                    armazem.setItem(CHAVE, texto);
                } catch {
                    // por que: sem espaço, a montagem segue na tela e só não volta depois de recarregar.
                    armazem.removeItem(CHAVE);
                }
        },
        // Devolve null quando não há nada guardado e lança ErroDeMontagem quando não dá para ler.
        ler() {
            if (atual)
                return atual;
            const texto = armazens.map(a => a.getItem(CHAVE)).find(t => t !== null);
            if (texto === undefined)
                return null;
            try {
                const {versao, nome, aberto, pecas} = JSON.parse(texto);
                if (versao !== 1 || typeof nome !== 'string' || !(aberto === null || typeof aberto === 'string'))
                    throw Error();
                return {nome, aberto, pecas: lerPecas(pecas)};
            } catch {
                throw new ErroDeMontagem('Não consegui ler a montagem que estava na tela.');
            }
        }
    };
}

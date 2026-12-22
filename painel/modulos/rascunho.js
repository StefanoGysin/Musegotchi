// A montagem que está na tela, guardada a cada mudança para voltar depois de recarregar.
// Fica fora dos personagens salvos e nunca os altera.
import {ErroDeMontagem, lerPecas} from './personagens.js';

const CHAVE = 'musegotchi.rascunho';

function conferir(texto) {
    try {
        const {versao, nome, aberto, pecas} = JSON.parse(texto);
        if (versao !== 1 || typeof nome !== 'string' || !(aberto === null || typeof aberto === 'string'))
            throw Error();
        return {nome, aberto, pecas: lerPecas(pecas)};
    } catch {
        throw new ErroDeMontagem('Não consegui ler a montagem que estava na tela.');
    }
}

// aba e geral seguem a interface do localStorage: o armazenamento desta aba e o de todas.
// A aba nova adota a última montagem geral e, dali em diante, só usa a dela.
export function criarRascunho({aba, geral}) {
    let atual = null;

    function gravar(armazem, texto) {
        try {
            armazem.setItem(CHAVE, texto);
        } catch {
            // por que: sem espaço, a montagem segue na tela e só não volta depois de recarregar.
            armazem.removeItem(CHAVE);
        }
    }

    return {
        // estado é {nome, aberto, pecas}: o nome digitado, a chave do personagem aberto ou null, e as peças marcadas.
        // Os três formam uma unidade. O que não puder ser lido de volta não substitui o anterior.
        anotar({nome, aberto, pecas}) {
            const texto = JSON.stringify({versao: 1, nome, aberto, pecas});
            atual = conferir(texto);
            gravar(aba, texto);
            gravar(geral, texto);
        },
        // Devolve null quando não há nada guardado e lança ErroDeMontagem quando não dá para ler.
        ler() {
            if (atual)
                return atual;
            const daAba = aba.getItem(CHAVE), texto = daAba ?? geral.getItem(CHAVE);
            if (texto === null)
                return null;
            atual = conferir(texto);
            if (daAba === null)
                gravar(aba, texto);
            return atual;
        }
    };
}

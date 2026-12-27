// A montagem que está na tela, guardada a cada mudança para voltar depois de recarregar.
// Fica fora dos personagens salvos e nunca os altera.
import {PADRAO, lerEscolhas, paraMontagem} from './escolhas.js';
import {ErroDeMontagem, lerPecas} from './personagens.js';

const CHAVE = 'musegotchi.rascunho';

function conferir(texto) {
    try {
        const {versao, nome, aberto, pecas, placa} = JSON.parse(texto);
        if (versao !== 1 || typeof nome !== 'string' || !(aberto === null || typeof aberto === 'string'))
            throw Error();
        return {nome, aberto, pecas: lerPecas(pecas), ...lerEscolhas(placa)};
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
        // estado é {nome, aberto, pecas, escolhas}: o nome digitado, a chave do personagem aberto ou null, as peças marcadas e
        // as escolhas para a placa. Formam uma unidade. O que não puder ser lido de volta não substitui o anterior.
        anotar({nome, aberto, pecas, escolhas = PADRAO}) {
            const texto = JSON.stringify({versao: 1, nome, aberto, pecas, placa: paraMontagem(escolhas)});
            atual = conferir(texto);
            gravar(aba, texto);
            gravar(geral, texto);
        },
        // Devolve o estado com aviso, como lerEscolhas, ou null quando não há nada guardado. Lança ErroDeMontagem quando não
        // dá para ler.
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

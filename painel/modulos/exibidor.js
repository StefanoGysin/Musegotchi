// Leva a seleção atual até o palco. Cada pedido invalida o anterior antes de abrir qualquer peça,
// então uma leitura atrasada nunca põe em cena uma escolha antiga.
import {vagaDeDesenho} from './roupas.js';

// abrirPeca(id) devolve uma promessa. limpar tira o personagem da tela na hora.
// mostrar recebe o personagem pronto e falhar recebe o erro da escolha atual.
export function criarExibidor({limpar, mostrar, falhar}) {
    let pedido = 0;
    return async function exibir(selecao, abrirPeca) {
        const meu = ++pedido;
        limpar();
        if (!selecao.base)
            return;
        try {
            const [base, cabeca, ...chapeus] = await Promise.all([
                abrirPeca(selecao.base), selecao.cabeca ? abrirPeca(selecao.cabeca) : null,
                ...selecao.chapeus.map(c => abrirPeca(c.id))
            ]);
            if (meu !== pedido)
                return;
            mostrar({base, cabeca, chapeus: Object.fromEntries(
                selecao.chapeus.map((c, i) => [vagaDeDesenho(c.ocupacao), chapeus[i]]))});
        } catch (erro) {
            if (meu === pedido)
                falhar(erro);
        }
    };
}

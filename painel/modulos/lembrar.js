// O banco do navegador. Lembra o último pacote aberto, só pela referência ao arquivo, nunca pelo conteúdo,
// e conta as escritas nos personagens salvos, porque o banco é o mesmo para todas as abas.
// Lembrar o pacote depende da File System Access API, presente no Chrome e no Edge.

function banco() {
    return new Promise((resolver, rejeitar) => {
        const pedido = indexedDB.open('musegotchi', 1);
        pedido.onupgradeneeded = () => pedido.result.createObjectStore('pacote');
        pedido.onsuccess = () => resolver(pedido.result);
        pedido.onerror = () => rejeitar(pedido.error);
    });
}

async function usar(modo, operar) {
    const db = await banco();
    try {
        return await new Promise((resolver, rejeitar) => {
            const transacao = db.transaction('pacote', modo);
            const pedido = operar(transacao.objectStore('pacote'));
            transacao.oncomplete = () => resolver(pedido.result);
            transacao.onabort = transacao.onerror = () => rejeitar(transacao.error);
        });
    } finally {
        db.close();
    }
}

export const podeLembrar = () => 'showOpenFilePicker' in window;
export const guardar = referencia => usar('readwrite', loja => loja.put(referencia, 'ultimo'));
export const recuperar = () => usar('readonly', loja => loja.get('ultimo'));
export const lerEscritas = async () => await usar('readonly', loja => loja.get('escritas')) ?? 0;
export const gravarEscritas = numero => usar('readwrite', loja => loja.put(numero, 'escritas'));

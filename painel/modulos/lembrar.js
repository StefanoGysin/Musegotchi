// Lembra o último pacote aberto. Guarda no navegador só a referência ao arquivo, nunca o conteúdo.
// Depende da File System Access API, presente no Chrome e no Edge. Sem ela, nada é lembrado.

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

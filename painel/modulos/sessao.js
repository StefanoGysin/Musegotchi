// Decide o que acontece com o último pacote: lembrar, oferecer para reabrir ou abrir sozinho.
// Não toca na página nem no banco do navegador. Recebe os dois prontos, para ser testado sem eles.

// memoria segue lembrar.js: podeLembrar, guardar e recuperar.
// pagina traz dizer(texto, erro), para mensagens passageiras, avisar(texto), para o aviso que fica,
// oferecer(nome), temPacote(), abrirArquivo(arquivo), que devolve se abriu, e abrirPersonagem(chave, montagem).
export function criarSessao(memoria, pagina) {
    let referencia = null, inicio = Promise.resolve();

    const naoLembra = motivo => pagina.avisar(motivo + ' Aqui você vai ter que escolher o arquivo toda vez. ' +
        'No Chrome ou no Edge não precisa. Os personagens salvos em um navegador não aparecem no outro.');

    // cuidado: o pedido de permissão só vale logo depois de um clique, então nada demorado vem antes dele.
    async function usar(nova) {
        const falhar = texto => {
            if (nova === referencia && !pagina.temPacote())
                pagina.oferecer(nova.name);
            pagina.dizer(texto + ' Os personagens salvos continuam aqui.', true);
            return false;
        };
        let arquivo;
        if (await nova.requestPermission({mode: 'read'}).catch(() => 'denied') !== 'granted')
            return falhar(`O navegador não liberou a leitura de “${nova.name}”. Tente “Reabrir” de novo ou use “Abrir pacote” para escolher o arquivo.`);
        try {
            arquivo = await nova.getFile();
        } catch {
            return falhar(`Não encontrei “${nova.name}” no lugar de antes. Ele pode ter sido movido, renomeado ou apagado. Use “Abrir pacote” para escolher de novo.`);
        }
        return abrir(arquivo, nova);
    }

    async function abrir(arquivo, nova = null) {
        if (!await pagina.abrirArquivo(arquivo))
            return false;
        if (nova) {
            referencia = nova;
            await memoria.guardar(nova).catch(() => naoLembra('O navegador não conseguiu lembrar este pacote.'));
        }
        return true;
    }

    async function comecar() {
        if (!memoria.podeLembrar()) {
            naoLembra('Este navegador não consegue lembrar o pacote.');
            return;
        }
        try {
            referencia = await memoria.recuperar();
        } catch {
            naoLembra('O navegador não conseguiu lembrar o último pacote.');
        }
        if (!referencia || pagina.temPacote())
            return;
        if (await referencia.queryPermission({mode: 'read'}) === 'granted')
            await usar(referencia);
        else
            pagina.oferecer(referencia.name);
    }

    return {
        usar, abrir,
        reabrir: () => usar(referencia),
        iniciar: () => inicio = comecar(),
        async abrirSalvo(chave, montagem) {
            await inicio;
            if (!pagina.temPacote()) {
                if (!referencia) {
                    pagina.dizer(`Abra primeiro o pacote com as peças de “${montagem.nome}”.`, true);
                    return;
                }
                if (!await usar(referencia))
                    return;
            }
            pagina.abrirPersonagem(chave, montagem);
        }
    };
}

// Decide o que acontece com o último pacote: lembrar, oferecer para reabrir ou abrir sozinho.
// Não toca na página nem no banco do navegador. Recebe os dois prontos, para ser testado sem eles.

// memoria segue lembrar.js: podeLembrar, guardar e recuperar. mesa segue mesa.js, que dá a vez de cada pedido
// e acompanha cada um até o fim.
// tela traz dizer(texto, erro), para mensagens passageiras, avisar(texto), para o aviso que fica, e oferecer(nome).
export function criarSessao(memoria, mesa, tela) {
    let referencia = null, lembrada = Promise.resolve(), gravacao = Promise.resolve();
    const temPacote = () => Boolean(mesa.estado().pacote);

    // A vez de um pedido conta desde o clique. fazer recebe o número dele.
    const pedir = fazer => {
        const n = mesa.nova();
        return mesa.acompanhar(n, fazer(n));
    };

    const naoLembra = motivo => tela.avisar(motivo + ' Aqui você vai ter que escolher o arquivo toda vez. ' +
        'No Chrome ou no Edge não precisa. Os personagens salvos em um navegador não aparecem no outro.');

    // cuidado: o pedido de permissão só vale logo depois de um clique, então nada demorado vem antes dele.
    async function usar(nova, n) {
        const falhar = texto => {
            if (mesa.vale(n)) {
                if (nova === referencia && !temPacote())
                    tela.oferecer(nova.name);
                tela.dizer(texto + ' Os personagens salvos continuam aqui.', true);
            }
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
        return abrir(arquivo, nova, n);
    }

    // Só o pacote que ficou aberto passa a ser o lembrado.
    async function abrir(arquivo, nova, n) {
        if (!await mesa.abrirArquivo(arquivo, n))
            return false;
        if (nova) {
            referencia = nova;
            // Uma gravação por vez, e só a do último pacote aberto. Ninguém espera por ela, porque o banco pode demorar.
            gravacao = gravacao.then(() => referencia === nova ? memoria.guardar(nova) : null)
                .catch(() => naoLembra('O navegador não conseguiu lembrar este pacote.'));
        }
        return true;
    }

    return {
        usar: nova => pedir(n => usar(nova, n)),
        // espera é a promessa da referência, quando o navegador ainda vai entregá-la.
        abrir: (arquivo, espera = null) => pedir(async n => abrir(arquivo, await espera, n)),
        reabrir: () => pedir(n => usar(referencia, n)),
        iniciar: () => pedir(async n => {
            if (!memoria.podeLembrar()) {
                naoLembra('Este navegador não consegue lembrar o pacote.');
                return;
            }
            lembrada = memoria.recuperar().then(r => { referencia ??= r ?? null; },
                () => naoLembra('O navegador não conseguiu lembrar o último pacote.'));
            await lembrada;
            const ultima = referencia;
            if (!ultima || !mesa.vale(n))
                return;
            if (await ultima.queryPermission({mode: 'read'}) === 'granted')
                await usar(ultima, n);
            else if (mesa.vale(n))
                tela.oferecer(ultima.name);
        }),
        abrirSalvo: (chave, nome) => pedir(async n => {
            if (!temPacote()) {
                await lembrada;
                if (!mesa.vale(n))
                    return;
                if (!referencia) {
                    tela.dizer(`Abra primeiro o pacote com as peças de “${nome}”.`, true);
                    return;
                }
                if (!await usar(referencia, n))
                    return;
            }
            await mesa.abrirSalvo(chave, n);
        })
    };
}

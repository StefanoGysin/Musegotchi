// Decide o que acontece com o último pacote: lembrar, oferecer para reabrir ou abrir sozinho.
// Não toca na página nem no banco do navegador. Recebe os dois prontos, para ser testado sem eles.

// memoria segue lembrar.js: podeLembrar, guardar e recuperar.
// pagina traz dizer(texto, erro), avisar(texto), oferecer(nome), temPacote(), abrirArquivo(arquivo),
// que devolve se abriu, e abrirPersonagem(chave, montagem).
export function criarSessao(memoria, pagina) {
    let referencia = null;

    async function usar(nova) {
        let arquivo;
        try {
            if (await nova.requestPermission({mode: 'read'}) !== 'granted') {
                pagina.dizer('O navegador não liberou a leitura do arquivo. Use “Abrir pacote”.', true);
                return false;
            }
            arquivo = await nova.getFile();
        } catch {
            pagina.dizer(`Não encontrei “${nova.name}” no lugar de antes. Use “Abrir pacote” para escolher de novo.`, true);
            return false;
        }
        return abrir(arquivo, nova);
    }

    async function abrir(arquivo, nova = null) {
        if (!await pagina.abrirArquivo(arquivo))
            return false;
        if (nova) {
            referencia = nova;
            await memoria.guardar(nova).catch(() => {});
        }
        return true;
    }

    return {
        usar, abrir,
        reabrir: () => usar(referencia),
        async iniciar() {
            if (!memoria.podeLembrar()) {
                pagina.dizer('Este navegador não deixa o painel lembrar o último pacote. O Chrome e o Edge deixam. Os personagens salvos em um navegador não aparecem no outro.');
                return;
            }
            referencia = await memoria.recuperar().catch(() => null);
            if (!referencia || pagina.temPacote())
                return;
            if (await referencia.queryPermission({mode: 'read'}) === 'granted')
                await usar(referencia);
            else
                pagina.oferecer(referencia.name);
        },
        async abrirSalvo(chave, montagem) {
            if (pagina.temPacote())
                pagina.abrirPersonagem(chave, montagem);
            else
                pagina.dizer(`Abra primeiro o pacote com as peças de “${montagem.nome}”.`, true);
        }
    };
}

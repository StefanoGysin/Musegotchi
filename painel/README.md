# Painel do Musegotchi

Página que abre um pacote de peças, monta o personagem e testa os gestos num palco. Roda no
seu computador, sem internet, e ainda não conversa com a placa.

## Como abrir

No Windows, dê dois cliques em `abrir.cmd`. Precisa do Python 3.8 ou mais novo. A página abre
no Chrome ou, se ele não existir, no Edge. A janela preta é o servidor: deixe aberta enquanto usa
e feche pra encerrar.

Em outro sistema, rode `python3 painel/servidor.py`.

1. Clique em **Abrir pacote** e escolha o ZIP, ou solte o arquivo na página.
2. Escolha um corpo ou uma montaria. Depois, se quiser, cabeça e chapéus.
3. Teste os gestos e as direções. Dê um nome e salve.

Da próxima vez o pacote abre sozinho, com a montagem que estava na tela. Se o navegador precisar
da sua permissão, aparece o botão **Reabrir**. Escolha permitir sempre pra ele não perguntar mais.

Os personagens ficam salvos no navegador, no endereço `http://127.0.0.1:8766/`. Outro navegador
não os vê, e limpar os dados do navegador apaga todos. Pra guardar ou levar pra outro
computador, use **Exportar**. O arquivo leva só a lista de peças: quem importar precisa ter um
pacote com elas.

## Formato do pacote

O painel abre a coleção de peças exportada pelo ro-sprites, versão 1: um ZIP com
`manifesto.json`, uma ficha `pecas/<id>/peca.json` por peça e os PNGs `pecas/<id>/<n>.png`.

Ele lê o índice e só as peças escolhidas. Cada uma passa por CRC, SHA-256, ficha contra índice,
tamanho dos PNGs, paleta e transparência. Se algo não bate, a peça é recusada com o motivo.

Os pacotes não fazem parte deste repositório. O `.gitignore` desta pasta segura os ZIPs e as
montagens exportadas.

## Como testar

Precisa do Node 22 e, para testar o servidor, do Python. Na raiz do repositório:

    node --test painel/tests/*.test.mjs

Os testes usam uma coleção inventada. Os quadros esperados vêm do montador em Python do
ro-sprites. Se a coleção mudar, refaça com `python -I -B painel/tests/gerar_esperados.py <ro-sprites>`.

Ao mexer no montador ou no leitor de pacotes, refaça também os quadros de referência:

    node painel/ferramentas/conferir_referencias.mjs <pacote.zip> <pasta das referências>

A pasta traz, para cada personagem, `<nome>-montagem.csv` com os quadros e `<nome>-pecas.csv`
com as peças. O comando compara todas as colunas e sai com erro se houver divergência.

## Onde fica cada coisa

- `pagina.js`: liga a página aos módulos.
- `modulos/zip.js`, `png.js` e `pacote.js`: leitura e conferência do pacote.
- `modulos/montador.js` e `pixels.js`: montagem dos quadros, só com cálculo.
- `modulos/relogio.js`: a regra de tempo, inclusive a dos chapéus animados.
- `modulos/ragnarok.js` e `roupas.js`: gestos, direções, vagas e conflitos.
- `modulos/palco.js`: a cena, sem saber de onde vêm as peças.
- `modulos/personagens.js`: personagens salvos e montagens em arquivo.

## Limites

- Não envia pra placa e não cria gestos.
- Não monta capa, arma nem escudo.
- Não abre ZIP64: o pacote pode ter até 65.534 arquivos.
- O tempo dos chapéus com mais quadros que a cabeça é uma dedução, ainda sem confirmação no jogo.
- Lembrar o último pacote só funciona no Chrome e no Edge.

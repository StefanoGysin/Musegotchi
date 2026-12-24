# Painel do Musegotchi

Página que abre um pacote de peças, monta o personagem e testa os gestos num palco. Roda no
seu computador, sem internet, e ainda não conversa com a placa.

## Como abrir

No Windows, dê dois cliques em `abrir.cmd`. Precisa do Python 3.8 ou mais novo. A página abre
no Chrome ou, se ele não existir, no Edge. Sem nenhum dos dois, abre no navegador padrão. A janela
preta é o servidor: deixe aberta enquanto usa e feche pra encerrar.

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

Só dá pra salvar um personagem que está inteiro no palco. Se outra aba mudar um salvo enquanto
você decide se troca, renomeia ou apaga, o painel não faz nada e mostra como ele está agora. Se o
navegador não deixar conferir isso, ele recusa a mudança e o salvo fica como está. Ainda dá pra
salvar com outro nome ou exportar.

## Formato do pacote

O painel abre a coleção de peças exportada pelo ro-sprites, versão 1: um ZIP com
`manifesto.json`, uma ficha `pecas/<id>/peca.json` por peça e os PNGs `pecas/<id>/<n>.png`.

Ele lê o índice, as peças escolhidas e, para as miniaturas, a ficha e as imagens do primeiro
quadro das peças que aparecem na lista. Confere CRC, SHA-256, ficha contra índice, avisos,
estrutura dos PNGs, paleta e transparência. Se algo não bate, o pacote ou a peça é recusado com o
motivo.

Os pacotes não fazem parte deste repositório. O `.gitignore` desta pasta segura os ZIPs, as
montagens exportadas e os personagens gerados.

## Como gerar o personagem da placa

A página ainda não faz isso. Exporte a montagem por ela e, na raiz do repositório, rode:

    node painel/ferramentas/gerar_personagem.mjs <pacote.zip> <montagem.json> <saida.mgp>

O comando leva os 13 gestos nas 8 direções, em 2×, com o nome da montagem. `--nome` e
`--ampliacao` mudam os dois últimos. Na placa, o personagem se senta depois de 15 segundos sem
conversa nem toque. Antes de gravar o arquivo, ele remonta cada quadro e compara
com o do palco: se algum não bater, não grava nada. O formato e como pôr o arquivo na placa estão
em `esp32/components/personagem/README.md`.

## Como testar

Precisa do Node 22 e, para testar o servidor, do Python. Na raiz do repositório:

    node --test painel/tests/*.test.mjs

Os testes usam uma coleção inventada. Os quadros esperados vêm do montador em Python do
ro-sprites. Se a coleção mudar, refaça com `python -I -B painel/tests/gerar_esperados.py <ro-sprites>`.

Se a coleção ou o arquivo da placa mudar, refaça também a amostra que o teste do firmware abre:

    node painel/tests/apoio/amostra.mjs esp32/tests/vectors/personagem

Os quadros do ro-sprites, tanto os esperados nos testes quanto os de referência, foram montados com uma
regra de tempo antiga, que deixava os chapéus rápidos demais. Ela só existe em
`ferramentas/regra_antiga.mjs`, para essas comparações continuarem conferindo a montagem. O tempo que o
painel usa tem teste próprio, em `tests/relogio.test.mjs`.

Ao mexer no montador ou no leitor de pacotes, refaça também os quadros de referência:

    node painel/ferramentas/conferir_referencias.mjs <pacote.zip> <pasta das referências>

A pasta traz, para cada personagem, `<nome>-montagem.csv` com os quadros e `<nome>-pecas.csv`
com as peças. O comando exige os dois personagens, `simples` com 456 quadros e `dificil` com 848,
compara todas as colunas e sai com erro se faltar algo ou houver divergência. Com `--avulsa` ele
confere o que houver na pasta, mas isso não vale como verificação.

## Onde fica cada coisa

- `pagina.js`: desenha a página e entrega à mesa o que a pessoa faz.
- `modulos/mesa.js`: decide o que está em cena, o que pode ser salvo e qual escolha vale.
- `modulos/zip.js`, `png.js` e `pacote.js`: leitura e conferência do pacote.
- `modulos/limites.js`: os tetos de tamanho e de trabalho, com os maiores valores reais.
- `modulos/montador.js` e `pixels.js`: montagem dos quadros, só com cálculo.
- `modulos/relogio.js`: a regra de tempo, inclusive a dos chapéus animados. O palco e o arquivo da
  placa usam a mesma.
- `modulos/ragnarok.js` e `roupas.js`: gestos, direções, vagas, conflitos e o gesto de cada
  momento da placa.
- `modulos/placa.js`: o arquivo de personagem da placa, só com cálculo.
- `modulos/palco.js`: a cena, sem saber de onde vêm as peças.
- `modulos/personagens.js`: personagens salvos e montagens em arquivo.
- `modulos/rascunho.js`: a montagem da tela, que volta depois de recarregar.
- `modulos/sessao.js`: a volta do último pacote e o pedido de permissão.
- `modulos/lembrar.js` e `armazens.js`: o banco e o armazenamento do navegador.

## Limites

- Não envia pra placa e não cria gestos.
- Não monta capa, arma nem escudo.
- Não abre ZIP64: o pacote pode ter até 65.534 arquivos.
- Peça ou gesto que passe dos tetos de `modulos/limites.js` é recusado com o número da peça.
- O tempo dos chapéus com mais quadros que a cabeça segue a regra de um cliente aberto que documenta o
  original e o tempo declarado em cada peça. Não foi conferido diretamente no jogo.
- Num gesto que se repete, o corpo e os chapéus precisam voltar juntos ao começo. Quando isso pediria mais
  de 500 quadros, o ciclo é cortado onde o corpo fecha, e um chapéu pode dar um pequeno salto.
- Lembrar o último pacote só funciona no Chrome e no Edge.

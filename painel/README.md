# Painel do Musegotchi

Página que abre um pacote de peças, monta o personagem, testa os gestos num palco e envia pra
placa pelo cabo USB. Roda no seu computador, sem internet.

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
computador, use **Exportar**. O arquivo leva só a lista de peças e as escolhas para a placa: quem
importar precisa ter um pacote com elas.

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

## Na placa

A área **Na placa** ajusta como o personagem do palco vai aparecer na 1.75C. Funciona também sem a
placa ligada.

- **Prévia.** A tela redonda mostra o personagem no tamanho e no lugar em que ele vai aparecer.
- **Posição.** Arraste o personagem na prévia, ou use os botões e as setas do teclado, com Shift para
  andar mais. Ele sai até 200 pixels do centro da tela da placa, e **Centralizar** o traz de volta.
- **Tamanho.** A barra vai de 1× a 4×, de 0,1 em 0,1. O padrão é 2×. Nos tamanhos quebrados, uns
  pixels do personagem ficam um pouco maiores que os outros.
- **Avisos.** Dizem quando o personagem vai ser cortado ou encostar nos textos da tela, e em quantos
  momentos. São só avisos: dá pra salvar e enviar do mesmo jeito.
- **Gesto de cada momento.** Qualquer gesto serve em qualquer momento. **Ver** mostra no palco e na
  prévia como a placa vai tocar.
  - Parado, Descanso, Ouvindo, Pensando e Respondendo duram enquanto a situação durar: o gesto se repete.
  - Erro, Toque e Toque duplo tocam uma vez e voltam ao gesto de Parado. Andar e Preparar dão uma
    volta, e uma pose, como Sentar, fica 1 segundo.
  - Desligando toca uma vez e segura o fim até a tela apagar.
  - Um gesto sem imagem naquele personagem aparece marcado e não pode ser escolhido. Se uma troca de
    peça tirar um que estava escolhido, o momento volta ao padrão, e o painel avisa.
- **Descanso.** De 5 a 60 segundos sem conversa nem toque, ou nunca. Se a tela da placa apagar antes,
  ele não aparece.
- **Voltar ao padrão** desfaz tudo de uma vez.

As escolhas são de cada personagem: ficam nos **Salvos**, no arquivo exportado e na montagem que volta
quando a página recarrega. Mudar uma escolha não envia nada: pra ela valer na placa, envie o personagem
de novo.

No arquivo da montagem, elas ficam no campo opcional `placa`, que só traz o que é diferente do padrão:

    "placa": {"tamanho": 2.3, "posicao": [12, -30], "momentos": {"toque": "ataque2"}, "descanso": 0}

A posição são os pixels para a direita e para baixo do centro. Uma montagem sem o campo abre com o
padrão. O que o painel não reconhece vira o padrão, com aviso.

## A placa

Precisa do Chrome ou do Edge no computador, da 1.75C com o firmware deste repositório e de um cabo USB
de dados. Nos outros navegadores, a área **Placa** avisa, e o resto do painel funciona igual.

1. Ligue a placa no cabo, clique em **Conectar** e escolha a porta dela.
2. A lista mostra os personagens que estão na placa, qual está na tela e quanto espaço sobra.
3. Com um personagem no palco, clique em **Enviar para a placa**. No fim, ele já aparece na tela dela.
4. **Mostrar na tela** troca o personagem. **Apagar** pede confirmação.

- Um envio leva de 3 a 10 segundos. Dá pra cancelar no meio.
- Enviar com o nome de um que já está lá substitui, depois de você confirmar. O antigo só sai quando o
  novo chegou inteiro. Os dois precisam caber ao mesmo tempo: se não couberem, o painel pede pra apagar algum.
- Se você falar com o Muse no meio, o envio pausa e continua sozinho quando a conversa termina.
- Se o cabo soltar, o que já estava na placa continua lá. Quando ele volta, o painel reconecta, e é só
  enviar de novo.
- Depois da primeira vez, a página conecta sozinha ao abrir.
- Só um programa usa a porta por vez. Pra gravar o firmware ou ver o log, clique antes em **Desconectar**.
- O log da placa não aparece na página nem é guardado.
- O nome vai até 47 bytes. O que passar disso é cortado na placa.

## Como gerar o arquivo da placa por comando

A página já faz isso ao enviar. O comando serve pra guardar o arquivo. Exporte a montagem e, na raiz do
repositório, rode:

    node painel/ferramentas/gerar_personagem.mjs <pacote.zip> <montagem.json> <saida.mgp>

O comando leva os 13 gestos nas 8 direções e as escolhas da montagem: o nome, o tamanho, a posição, os
gestos dos momentos e o descanso. `--nome` e `--ampliacao`, de 1 a 4 com uma casa, como `2.3`, valem por
cima das dela. Antes de gravar o arquivo, ele remonta cada quadro e compara com o do palco: se algum
não bater, não grava nada. O formato e como pôr o arquivo na placa estão
em `esp32/components/personagem/README.md`.

## Como testar

Precisa do Node 22 e, para testar o servidor, do Python. Na raiz do repositório:

    node --test painel/tests/*.test.mjs

Os testes usam uma coleção inventada. Os quadros esperados vêm do montador em Python do
ro-sprites. Se a coleção mudar, refaça com `python -I -B painel/tests/gerar_esperados.py <ro-sprites>`.

Se a coleção, o arquivo da placa ou a conta do tamanho mudar, refaça também a amostra que os testes do
firmware abrem:

    node painel/tests/apoio/amostra.mjs esp32/tests/vectors/personagem

Os quadros do ro-sprites, tanto os esperados nos testes quanto os de referência, foram montados com uma
regra de tempo antiga, que deixava os chapéus rápidos demais. Ela só existe em
`ferramentas/regra_antiga.mjs`, para essas comparações continuarem conferindo a montagem. O tempo que o
painel usa tem teste próprio, em `tests/relogio.test.mjs`.

A área **Placa** é testada com uma placa de mentira, em `tests/apoio/serial.mjs`, que responde como o firmware.
Se o protocolo mudar, mude os dois.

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
- `modulos/ragnarok.js` e `roupas.js`: gestos, direções, vagas, conflitos, o gesto padrão de cada
  momento da placa e como um gesto toca nele.
- `modulos/escolhas.js`: o tamanho, a posição, os gestos e o descanso escolhidos, e o campo `placa` da montagem.
- `modulos/tamanho.js`: o lugar do personagem na tela da placa. É a mesma conta do firmware.
- `modulos/previa.js`: a prévia da tela e os avisos, só com cálculo.
- `modulos/placa.js`: o arquivo de personagem da placa, só com cálculo.
- `modulos/aparelho.js`: a área **Placa**: o que cada ação faz e a explicação de cada falha.
- `modulos/porta.js`: a conversa com a placa pela porta USB. O protocolo está em
  `esp32/components/personagem/README.md`.
- `modulos/palco.js`: a cena, sem saber de onde vêm as peças.
- `modulos/personagens.js`: personagens salvos e montagens em arquivo.
- `modulos/rascunho.js`: a montagem da tela, que volta depois de recarregar.
- `modulos/sessao.js`: a volta do último pacote e o pedido de permissão.
- `modulos/lembrar.js` e `armazens.js`: o banco e o armazenamento do navegador.

## Limites

- Não cria gestos. Na placa o personagem fica sempre de frente.
- A prévia e os avisos supõem a tela da 1.75C.
- Um pedaço de chapéu a mais de 80 pixels do corpo, como o que os cachecóis escondem longe do personagem,
  não conta no centro nem nos avisos.
- Não monta capa, arma nem escudo.
- Não abre ZIP64: o pacote pode ter até 65.534 arquivos.
- Peça ou gesto que passe dos tetos de `modulos/limites.js` é recusado com o número da peça.
- O tempo dos chapéus com mais quadros que a cabeça segue a regra de um cliente aberto que documenta o
  original e o tempo declarado em cada peça. Não foi conferido diretamente no jogo.
- Num gesto que se repete, o corpo e os chapéus precisam voltar juntos ao começo. Quando isso pediria mais
  de 500 quadros, o ciclo é cortado onde o corpo fecha, e um chapéu pode dar um pequeno salto.
- Lembrar o último pacote e conversar com a placa só funcionam no Chrome e no Edge.

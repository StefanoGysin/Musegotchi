# Personagem

Mostra um personagem animado no lugar do rosto do Muse, na tela inicial da 1.75C. Os personagens ficam na flash da
placa. Quem os monta, gera os arquivos e envia pelo cabo USB é o painel (`painel/`).

## O arquivo do personagem (`.mgp`)

Versão 1. Os números são little-endian. O leitor é `personagem_formato.c`, em C puro. Quem escreve é
`painel/modulos/placa.js`. O arquivo é um cabeçalho de 256 bytes seguido do corpo.

Cabeçalho:

| Posição | Tipo | O que é |
|---|---|---|
| 0 | 4 letras | `MGPC` |
| 4 | u16 | versão, 1 |
| 6 | u16 | tamanho do cabeçalho, 256 |
| 8 | u32 | tamanho do arquivo inteiro |
| 12 | u32 | CRC-32 do corpo |
| 16 | 48 bytes | nome em UTF-8, terminado em zero |
| 64 | 4 × i16 | caixa do personagem: esquerda, topo, direita e base, relativas ao pé. O fim fica de fora. O que passa dela não aparece |
| 72 | u8 | tamanho na tela, a parte inteira |
| 73 | u8 | tamanho na tela, os décimos, de 0 a 9. O tamanho inteiro vai de 1,0 a 4,0 |
| 74 | u16 | segundos sem conversa nem toque até o descanso. 0 é nunca |
| 76 | 4 × u16 | quantas paletas, imagens, gestos e momentos |
| 84 | 4 × u32 | quantas cores, quadros, partes e bytes de pixels |
| 100 | 2 × i16 | quanto sai do centro da tela, para a direita e para baixo, em pixels dela, de -200 a 200 |
| 252 | u32 | CRC-32 dos bytes 0 a 251 |

O resto do cabeçalho é zero. O pé é o ponto de apoio do personagem, a origem (0, 0) de todas as posições.

As tabelas do corpo vêm nesta ordem, uma colada na outra. O lugar de cada uma sai das contagens.

| Tabela | Bytes por linha | Campos |
|---|---|---|
| Paletas | 8 | u32 primeira cor, u16 quantas (até 256), u16 1 se alguma não é opaca |
| Cores | 4 | u16 RGB565, u16 alfa de 1 a 255 |
| Imagens | 16 | u32 início nos pixels, u32 bytes, u16 largura, u16 altura, u16 paleta, u16 zero |
| Quadros | 12 | u32 duração em µs, u32 primeira parte, u16 quantas partes (até 64), u16 zero |
| Partes | 8 | u16 imagem, u16 1 se espelhada, i16 x, i16 y do canto superior esquerdo |
| Gestos | 28 | 16 bytes de nome, u8 direção, u8 modo, u16 quantos quadros, u32 primeiro quadro, u16 ciclo, u16 zero |
| Momentos | 4 | u16 gesto (0xFFFF é nenhum), u8 modo (0xFF é o do gesto), u8 zero |
| Pixels | | as imagens, uma atrás da outra |

- **Tamanho.** 2 e 3 são 2,3×. Um firmware de antes dos décimos lê só a parte inteira, e um de antes da
  posição centra o personagem.
- **Pixels.** Cada linha da imagem começa com u8 de quantos trechos ela tem. Cada trecho é u8 de quantos pixels pular,
  u8 de quantos vêm e o índice de cada um na paleta. O transparente não é guardado. Uma imagem tem até 510 pixels de lado.
- **Partes.** Entram na ordem, da de trás para a da frente. Cor, escala e giro já vêm aplicados.
- **Direção.** De 0 a 7 no sentido horário. 0 é de frente.
- **Modo.** 0 repete os primeiros `ciclo` quadros, 1 toca uma vez e volta ao gesto de parado, 2 toca uma vez e fica no
  último quadro.
- **Gestos repetidos.** O mesmo gesto pode aparecer duas vezes, com modos diferentes. A sequência que se repete precisa
  terminar onde o corpo e os chapéus voltam juntos ao começo, e a que toca uma vez, não.
- **Momentos.** Dizem que gesto a placa mostra em cada situação, nesta ordem: parado, descanso, ouvindo, pensando,
  respondendo, erro, desligando, toque e toque duplo. O de parado é obrigatório e vale para os que faltarem. Trocar o
  gesto de um momento é trocar um dado do arquivo, sem compilar o firmware.

O leitor confere o arquivo inteiro antes de usar: versão, tamanhos, os dois CRCs, cada índice e cada trecho de pixels.
O que não serve é recusado com o motivo.

## A guarda

Os personagens ficam na flash de `0x1000000` a `0x1FFFFFF`, os 16 MB de cima da 1.75C, fora da tabela de partições. O
componente lê, grava e apaga só nessa faixa. No boot, se a flash for menor ou se alguma partição entrar na faixa, a guarda é desativada, com
o motivo no log.

- A faixa tem 256 blocos de 64 KB. Cada arquivo começa num bloco e ocupa os seguintes, sem buracos. Cabem até 64
  personagens.
- Não há índice. No boot, o firmware lê o começo de cada bloco e guarda na lista os que têm um cabeçalho inteiro.
- O cabeçalho cabe em uma página da flash. Ele é gravado por último, e apagar é apagar só ele: uma gravação interrompida
  não vira personagem e não estraga os outros. O resto do conteúdo fica na flash até outro arquivo ocupar o lugar.
- Um cabeçalho dentro de outro arquivo quer dizer que o de fora foi sobrescrito. Ele é recusado, e o novo vale.
- Depois de carregar o escolhido, o firmware confere aos poucos o CRC dos outros. O que tem defeito sai da lista, com o
  motivo no log. Ele continua ocupando o lugar até ser apagado, e o painel o mostra como defeituoso.
- A escolha fica na nvs, no espaço `personagem`, chave `escolha`: o endereço e o nome. Se o arquivo mudou de lugar, vale o
  nome. Se sumiu, entra o primeiro que servir.
- Quando a placa é pareada com outra conta, os personagens ficam. A escolha é apagada com os outros ajustes, e volta o
  primeiro.

O caminho normal é o painel. Para gravar com o esptool, com a placa parada, use um endereço múltiplo de `0x10000` dentro da faixa e que não caia em outro arquivo, de
dentro do ambiente do ESP-IDF:

    python -m esptool --chip esp32s3 -p COM3 -b 460800 --after watchdog-reset write-flash 0x1000000 personagem.mgp

Para retirar, apague os blocos que ele ocupa: `erase-region <endereço> <blocos × 0x10000>`.

## O envio pelo cabo

O painel conversa pelo console da USB, com linhas de texto. Pelo Bluetooth estes comandos não existem. Cada pedido leva um
número, que volta na resposta, e ela começa com `@pers` para não se confundir com o log:

    >pers 7 lista
    @pers 7 {"protocolo":1,"firmware":"1.0.0","bloco":65536,"blocos":256,"livres":237,"maior":237,"tela":17039360,"quantos":1}
    @pers 7 {"i":0,"onde":17039360,"bytes":662287,"serve":true,"nome":"Um9iw7Q="}

| Comando | O que faz | Resposta |
|---|---|---|
| `lista` | mostra a guarda, uma linha geral e uma por personagem, com o nome em base64 | acima |
| `comecar <0 ou 1> <dados>` | recebe o cabeçalho e reserva o lugar. 1 autoriza substituir os de mesmo nome | `onde` e `recebido` |
| `pedaco <posição> <crc> <dados>` | grava até 720 bytes. O CRC-32 é só deles, em hexadecimal | `recebido`, a posição do próximo |
| `terminar <onde>` | confere tudo, grava o cabeçalho e põe na tela | `onde` |
| `cancelar` | desfaz o envio em andamento | vazia |
| `mostrar <onde>` | põe na tela | `onde` |
| `apagar <onde>` | retira. Se era o da tela, entra o seguinte ou o rosto do Muse | `onde` |

Regras:

- **Um pedido por vez.** Depois de cada um, espere a resposta. Se ela não vier, repita com o mesmo número: nenhum pedido
  repetido estraga nada. Uma linha tem no máximo 1.023 letras.
- **Dados.** São base64 com oito letras trocadas: `a d m p s u w z` viram `! # $ % & * - .`, nesta ordem. Fora de um comando,
  o console da Meta trata essas letras como teclas, e `d` abre o microfone. Se o começo de uma linha se perder, o resto não
  aperta nada.
- **Pausa.** Com o Muse fora do repouso, a resposta é `{"pausa":true}`, e nada é gravado nem apagado. Repita até passar. Só o
  fim do envio, de menos de meio segundo, não é interrompido depois de começar.
- **Erros.** Vêm em `erro`: `existe`, `espaco`, `grande`, `ordem`, `pedaco`, `recusado` (com `motivo`), `flash`, `sem_envio`,
  `nao_achei`, `guarda`, `comando` ou `ocupada`. Em `ordem` e `pedaco`, `recebido` diz de onde continuar.
- **Lugar.** Quem escolhe é a placa: o primeiro espaço seguido em que o arquivo cabe. Um endereço fora da faixa é recusado.
- **Conferência.** No fim, o leitor confere o arquivo relido da flash. O cabeçalho só entra depois disso, e o antigo de mesmo
  nome só sai depois do novo.
- **Desistência.** Sem nenhum pedido por 30 segundos, a placa desfaz o envio.
- **Memória.** O arquivo não é juntado na PSRAM: cada pedaço vai direto para a flash. No fim, o personagem da tela é solto antes
  de o novo carregar. Um que não deixaria 1,2 MB livre é recusado logo no `comecar`.

Medido na 1.75C em 25/12/2026, com o personagem animando: apagar um bloco leva 0,11 s e gravar um pedaço, 1,5 ms. Isso não parou
nenhum dos núcleos nem atrasou quadros, porque o código roda da PSRAM. Um arquivo de 662 KB chega em 8 a 10 segundos.

## Na tela

O personagem entra no lugar do rosto do Muse, que deixa de ser calculado. Os textos, os ícones, o volume e os deslizes são
os da Meta. Com o rosto do Muse escolhido, ou sem personagem que sirva, a tela fica como ela a fez.

- **Momentos.** O que o Muse está fazendo decide o gesto. Com ele parado, valem o toque e, depois do tempo do arquivo sem
  conversa nem toque, o descanso. Ele só aparece se a tela continuar acesa até lá.
- **Toque.** Um toque responde na hora, e outro em até 0,4 s troca pelo gesto de toque duplo. Segurar abre a lista, que
  fecha sozinha se a conversa começar, se a página mudar ou depois de 20 s sem toque.
- **Envio.** Enquanto um personagem chega pelo cabo, uma seta e a porcentagem aparecem embaixo, à esquerda. Na pausa, a seta
  vira o sinal de pausa. A lista aberta se refaz quando algum entra ou sai.
- **Memória.** Só o escolhido fica na PSRAM, e o anterior é solto antes. Ele só carrega se depois sobrar 1,2 MB, porque a
  conversa precisa disso. No boot, antes do Wi-Fi, a conta reserva mais 700 KB.
- **Lugar e tamanho.** O personagem fica centrado pela caixa do arquivo, sai do centro pelo que o arquivo diz e é cortado no que
  passar da tela. O pixel `d` da imagem ampliada mostra o pixel `d × 10 / décimos` do personagem, sem mistura de cores. A
  conta só depende do lugar do pixel, e por isso um pedaço redesenhado sai igual ao inteiro. A prévia do painel faz a mesma.
- **Tempo.** Uma tarefa de prioridade baixa monta os quadros adiantados, e só o que mudou é redesenhado, na hora do quadro.
  Se faltar processador, o personagem pula quadros. Fora da vista ou com a tela apagada, ele para.

O componente liga por padrão só na 1.75C (`CONFIG_PERSONAGEM`). Nos arquivos da Meta, ele entra em três pontos de
`muse_ui.c`, em dois de `muse_input.c`, para os comandos do cabo, e numa linha do `CMakeLists.txt` do `muse`. O desenho supõe uma tela RGB565 com os bytes trocados, com toque:
levar para outra placa pede mudar `personagem.c`. O formato e a guarda não dependem da tela.

| Arquivo | O que faz |
|---|---|
| `personagem_formato.c` | confere e monta, em C puro |
| `personagem_tamanho.c` | o lugar na tela e a ampliação, em C puro |
| `personagem_envio.c` | escolhe o lugar, ordena os pedaços e desiste do envio parado, em C puro |
| `personagem_guarda.c` | acha, lê, grava e apaga os arquivos na flash e lembra a escolha |
| `personagem_cabo.c` | entende os comandos do painel e responde |
| `personagem.c` | carrega, decide o gesto, põe na tela e atende o toque |
| `personagem_lista.c` | a lista para trocar |
| `personagem_medida.c` | quadros no tempo, processador e memória no log, só com `CONFIG_MUSE_PERF` |

## Como testar

O envio tem teste de host, `esp32/tests/test_personagem_envio.py`, contra uma flash de mentira que falha em cada operação.

O leitor e a conta do tamanho têm testes de host, `esp32/tests/test_personagem_formato.py` e
`test_personagem_tamanho.py`, que abrem a amostra de `esp32/tests/vectors/personagem/`. O segundo compara o lugar e os pixels
com os do painel. A amostra é de um personagem inventado, gerada pelo painel com
`node painel/tests/apoio/amostra.mjs esp32/tests/vectors/personagem`, na raiz do repositório.

# Musegotchi

Fork **público** de `facebookincubator/muse-gadget-sdk`. O objetivo é criar, por cima do
firmware da Meta, uma interface e personagens meus. O código próprio fica em `painel/`; o
resto é da Meta. O painel é feito no PC com Windows, e o firmware, no ThinkPad.

## Git e rastreio

- Repositório aberto: **o push é manual, meu**. O agente nunca faz push.
- `origin` é o meu fork; `upstream` é a Meta.
- O meu trabalho vive na main. A Meta entra por merge de `upstream/main`, quando um card
  precisar, numa branch própria que vai pra main como qualquer trabalho.
- O relato de cada versão vai na mensagem do merge, sem tag.
- Rastreio: roadmap-board, projeto `musegotchi`.

## Placa

- Waveshare ESP32-S3-Touch-AMOLED-1.75C. Apelido: `s3`.
- Nunca usar nela o perfil da 1.75 (`s3n`): a fiação é diferente e o áudio não funciona.
- Antes de gravar, identificar a placa pelo que o **hardware** responde, não pelo nome do
  modelo. O nome que o firmware informa é o do perfil compilado, e os passos de
  identificação do `esp32/AGENTS.md` não separam a 1.75 da 1.75C. O que separa: a 1.75C
  não tem slot microSD, e no I2C dela não respondem o expansor (`0x20`) nem o RTC (`0x51`).
- Segunda placa: Waveshare ESP32-S3-RLCD-4.2 (tela preto e branco sem luz própria, sem
  toque). Apelido: `rlcd42`. No I2C dela respondem `0x18`, `0x40`, `0x51` e `0x70`, e
  nada em `0x15`. Nunca gravar numa placa o perfil da outra.

## Compilar e gravar

A partir de `esp32/`:

    tools/muse/board.sh build s3
    tools/muse/board.sh flash s3

- ESP-IDF em `~/esp/esp-idf-v6`; o `board.sh` o acha sozinho. A versão exigida está em
  `esp32/AGENTS.md`, "Prerequisites".
- Gravar na placa só com ordem minha.

## Token do SDK

- Nunca em arquivo versionado, commit, log, terminal ou conversa. Não inventar valor.
- A compilação não precisa dele: vai pra memória da placa (web flasher ou console).
- `esp32/devices/sdkconfig*` **não** é ignorado pelo git. Um `.bin` compilado com token
  carrega o token.

## Personagens

- O avatar Jollybot (`esp32/avatar/`) é da Meta, fora da licença Apache: não serve de
  base pros meus personagens.

## Mapa

- `README.md`: o da Meta, sem mudança. O meu é o `.github/README.md`, que o GitHub mostra
  na página inicial.
- `painel/`: meu painel no navegador. Monta personagens a partir de pacotes de peças e testa
  os gestos. Como abrir e testar: `painel/README.md`.
- `esp32/`: firmware; `esp32/simulator/`: a interface no computador.
- `avatar_pixel/`: conversor de imagem em sprites.
- `protocols/`: contratos com o app.
- O resto é da Meta; ver `README.md`.

## Verificações

- Mudança em `esp32/`: `board.sh build s3` passa, e os testes de host
  (`esp32/AGENTS.md`, "Tests") passam, ou falham só no que a main já falhava antes da
  mudança, com essas falhas listadas no relato.
- Mudança de interface: também o simulador (`esp32/simulator/README.md`).
- Mudança em `painel/`: `node --test painel/tests/*.test.mjs` passa. Se mexer no montador ou
  no leitor de pacotes, refazer também os quadros de referência do ro-sprites, sem
  divergência; o comando está em `painel/README.md`.
- Mudança só de documentação não exige compilação nem testes, exceto nos arquivos que os
  testes da Meta leem (o `README.md` da raiz, o `esp32/README.md` e os de
  `esp32/devices/`): nesses, rodar os testes de host.

## Documentação da Meta (ler antes de mexer, não copiar pra cá)

- `esp32/AGENTS.md`: compilar, gravar, monitorar, parear, comandos, testes.
- `esp32/devices/AGENTS.md`: portar o firmware pra uma placa nova.
- `esp32/components/muse_apps/AGENTS.md`: apps WebAssembly.
- Em git, push e gravação na placa, o meu global e este arquivo valem sobre eles.

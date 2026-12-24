# Musegotchi

Fork **público** de `meta/muse-gadget-sdk`. O objetivo é criar, por cima do firmware da
Meta, uma interface e personagens meus. O código próprio fica em `painel/` e em
`esp32/components/personagem/`; o resto é da Meta. O painel e o firmware são feitos no PC
com Windows. Os testes de host da Meta rodam no GitHub; o ThinkPad (Fedora) fica de reserva.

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

No PC, pelo PowerShell com o ESP-IDF ativado (atalho `IDF_v6.0.3_Powershell`, na área de
trabalho). **Nunca pelo Git Bash**: o ESP-IDF se recusa a rodar nele. O
`tools/muse/board.sh` da Meta também não grava no Windows.

Compilar a 1.75C, a partir de `esp32/`:

    $s3Args = @(
        '-B', 'build-muse-waveshare-s3-175c',
        '-DIDF_TARGET=esp32s3',
        '-DSDKCONFIG=build-muse-waveshare-s3-175c/sdkconfig',
        '-DSDKCONFIG_DEFAULTS=sdkconfig.defaults;devices/sdkconfig.muse;devices/sdkconfig.muse-waveshare-s3-175c'
    )
    idf.py @s3Args build

Gravar, de dentro de `esp32/build-muse-waveshare-s3-175c/`, com a porta da placa (aqui,
`COM3`):

    python -m esptool --chip esp32s3 -p COM3 -b 460800 --before default-reset --after no-reset write-flash "@flash_args"
    python -m esptool --chip esp32s3 -p COM3 -b 460800 --before no-reset --after watchdog-reset read-mac

- O segundo comando reinicia a placa. Só rodar se o primeiro sair com 0 e mostrar
  `Hash of data verified` nas quatro regiões. Se falhar, não reiniciar nem desligar a
  placa: gravar de novo.
- A versão exigida do ESP-IDF está em `esp32/AGENTS.md`, "Prerequisites".
- Gravar na placa só com ordem minha.
- Depois de trazer outra main da Meta, apagar `esp32/build-muse-waveshare-s3-175c` antes
  de compilar: o `sdkconfig` antigo esconde os padrões novos dela.

## Token do SDK

- Nunca em arquivo versionado, commit, log, terminal ou conversa. Não inventar valor.
- A compilação não precisa dele: ele fica na memória da placa (web flasher ou console), e
  gravar não o apaga.
- Se existir `~/.config/muse-gadgets/sdkconfig.sdk_token`, os scripts `board.sh` da Meta o
  põem em toda compilação. O comando do PowerShell acima, não.
- `esp32/devices/sdkconfig*` **não** é ignorado pelo git. Um `.bin` compilado com token
  carrega o token.

## Personagens

- O avatar Jollybot (`esp32/avatar/`) é da Meta, fora da licença Apache: não serve de
  base pros meus personagens.
- Pacotes de peças, montagens e arquivos `.mgp` nunca entram no Git. A exceção é a amostra
  inventada dos testes.
- Na 1.75C eles ficam na flash de `0x1000000` a `0x1FFFFFF`, fora da tabela de partições.
  Gravar ou apagar essa faixa também é só com ordem minha. Como fazer:
  `esp32/components/personagem/README.md`.

## Mapa

- `README.md`: o da Meta, sem mudança. O meu é o `.github/README.md`, que o GitHub mostra
  na página inicial.
- `painel/`: meu painel no navegador. Monta personagens a partir de pacotes de peças e testa
  os gestos. Como abrir e testar: `painel/README.md`.
- `esp32/`: firmware; `esp32/simulator/`: a interface no computador.
- `esp32/components/personagem/`: meu componente, que mostra os personagens na tela inicial.
  O README dele traz o formato do arquivo e a guarda na flash.
- `avatar_pixel/`: conversor de imagem em sprites.
- `protocols/`: contratos com o app.
- O resto é da Meta; ver `README.md`.

## Verificações

- Mudança em `esp32/`: no PC, a compilação da 1.75C passa; no GitHub, os testes de host
  (`esp32/AGENTS.md`, "Tests") passam, ou falham só no que a main já falhava antes da
  mudança, com essas falhas listadas no relato. Eles rodam no workflow "ESP32 firmware"
  (`esp32.yml`), que o agente inicia na branch, no meu fork, depois do meu push.
- Mudança de interface: também o simulador (`esp32/simulator/README.md`), no mesmo workflow.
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

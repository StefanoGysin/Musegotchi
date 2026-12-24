# Musegotchi

Um bichinho virtual por cima do firmware de gadgets do Muse.

O projeto está no começo. Um painel, em `painel/`, monta personagens no navegador e gera o
arquivo de cada um. Na placa, o componente `esp32/components/personagem/` guarda vários e
mostra o escolhido no lugar do rosto do Muse, reagindo à conversa e ao toque. Por enquanto,
os arquivos são gravados na placa por comando. O resto do código é o do SDK da Meta.

## Placa

Desenvolvo na Waveshare ESP32-S3-Touch-AMOLED-1.75C.

## Origem

Este é um fork do
[meta/muse-gadget-sdk](https://github.com/meta/muse-gadget-sdk).
O README original continua na raiz do repositório: [`README.md`](../README.md).

O Musegotchi não é um projeto da Meta, nem é endossado por ela.

## Token do SDK

Cada pessoa usa o próprio token do SDK. Ele é pessoal e não deve ser publicado.

## Licença

Apache 2.0, em [`LICENSE`](../LICENSE), com exceções: os arquivos de terceiros mantêm as
licenças deles, e o avatar Jollybot não é coberto pela Apache. Os detalhes estão no
[README original](../README.md#license).

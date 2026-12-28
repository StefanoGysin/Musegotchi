// Gera o arquivo de personagem da placa a partir de um pacote de peças e de uma montagem exportada pelo painel.
// Uso: node painel/ferramentas/gerar_personagem.mjs <pacote.zip> <montagem.json> <saida.mgp> [--nome "Nome"] [--ampliacao 2.3]
// O tamanho, a posição, os gestos e o descanso são os da montagem. As opções valem por cima.
// Antes de gravar, remonta cada quadro só com o arquivo e compara com o do painel. Se algum não bater, não grava.
import {openAsBlob} from 'node:fs';
import {readFile, writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {abrirPacote} from '../modulos/pacote.js';
import {abrirMontagem, limparNome, resolver} from '../modulos/personagens.js';
import {BLOCO_DA_GUARDA, conferirArquivo, gerarArquivo, lerArquivo} from '../modulos/placa.js';
import {DIRECOES, GESTOS, GESTOS_DA_PLACA, momentosDaPlaca} from '../modulos/ragnarok.js';
import {vagaDeDesenho} from '../modulos/roupas.js';
import {MAIOR, MENOR} from '../modulos/tamanho.js';

const {values: opcoes, positionals: [zip, montagemJson, saida]} = parseArgs({allowPositionals: true,
    options: {nome: {type: 'string'}, ampliacao: {type: 'string'}}});
const pedido = opcoes.ampliacao === undefined ? undefined : Math.round(Number(opcoes.ampliacao) * 10);
if (!saida || (pedido !== undefined && !(pedido >= MENOR && pedido <= MAIOR && Number(opcoes.ampliacao) === pedido / 10))) {
    console.error(`Uso: node painel/ferramentas/gerar_personagem.mjs <pacote.zip> <montagem.json> <saida.mgp> [--nome "Nome"] [--ampliacao ${MENOR / 10} a ${MAIOR / 10}, com uma casa]`);
    process.exit(2);
}

try {
    const pacote = await abrirPacote(await openAsBlob(zip)), {montagem, escolhas, aviso} = abrirMontagem(await readFile(montagemJson, 'utf8'));
    const {selecao, mudadas} = resolver(montagem, pacote.entradas), chapeus = {};
    for (const {id, ocupacao} of selecao.chapeus)
        chapeus[vagaDeDesenho(ocupacao)] = await pacote.peca(id);
    const personagem = {base: await pacote.peca(selecao.base), cabeca: selecao.cabeca && await pacote.peca(selecao.cabeca), chapeus};
    const nome = opcoes.nome === undefined ? montagem.nome : limparNome(opcoes.nome);
    const decimos = pedido ?? escolhas.decimos, momentos = momentosDaPlaca(escolhas.momentos);
    const {bytes, faltas, reduzidas} = gerarArquivo({nome, personagem, unidadeMs: pacote.unidadeMs, gestos: GESTOS_DA_PLACA, momentos,
        decimos, x: escolhas.x, y: escolhas.y, descansoS: escolhas.descansoS});

    const {quadros, forma, perto, longe} = conferirArquivo(bytes, personagem, GESTOS_DA_PLACA, momentos, pacote.unidadeMs);
    if (forma || (longe && !reduzidas.length))
        throw new Error(`O arquivo não bate com o painel: ${forma} quadros com outra forma e ${longe} pixels com outra cor. Nada foi gravado.`);
    await writeFile(saida, bytes);

    const a = lerArquivo(bytes), [x0, y0, x1, y1] = a.caixa;
    console.log(`${saida}: “${a.nome}”, ${bytes.length.toLocaleString('pt-BR')} bytes, ${Math.ceil(bytes.length / BLOCO_DA_GUARDA)} blocos de 64 KB`);
    console.log(`  ${a.imagens.length} imagens, ${a.paletas.length} paletas (${a.paletas.map(p => p.length).join(', ')} cores), caixa de ${x1 - x0}×${y1 - y0} em ${decimos / 10}×`);
    console.log(`  ${quadros} quadros iguais aos do painel, com ${perto} pixels misturados a um passo de cor`);
    if (aviso)
        console.log(`  Aviso: ${aviso}`);
    for (const id of reduzidas)
        console.log(`  Aviso: a peça ${id} tem cores demais para uma paleta. Juntei as parecidas.`);
    for (const id of mudadas)
        console.log(`  Aviso: a peça ${id} mudou desde que a montagem foi salva.`);
    for (const {gesto, direcao, motivo} of faltas)
        console.log(`  Aviso: ficou sem ${GESTOS.find(g => g.chave === gesto).nome}, ${DIRECOES[direcao]}. ${motivo}`);
} catch (erro) {
    console.error(erro.message);
    process.exitCode = 1;
}

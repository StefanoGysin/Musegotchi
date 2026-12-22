// Refaz os quadros de referência do ro-sprites com o montador do painel e compara todas as colunas.
// Uso: node painel/ferramentas/conferir_referencias.mjs <pacote.zip> <pasta com *-montagem.csv e *-pecas.csv>
// Só lê. Sai com erro se houver divergência ou se nada for conferido.
import {createHash} from 'node:crypto';
import {openAsBlob} from 'node:fs';
import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {abrirPacote} from '../modulos/pacote.js';
import {montar} from '../modulos/montador.js';
import {problemas, vagaDeDesenho} from '../modulos/roupas.js';

const COLUNAS = ['act', 'grupo', 'direcao', 'quadro', 'movimento', 'ms', 'x', 'y', 'w', 'h', 'invertido', 'sha256_rgba'];

const lerCsv = async arquivo => (await readFile(arquivo, 'utf8')).trim().split(/\r?\n/).map(l => l.split(','));

// O arquivo de peças lista os IDs na ordem base, cabeça e chapéus.
async function selecaoDe(arquivo, entradas) {
    const [cabecalho, ...linhas] = await lerCsv(arquivo);
    const [base, cabeca, ...chapeus] = new Set(linhas.map(l => l[cabecalho.indexOf('id')]));
    const selecao = {base, cabeca, chapeus: chapeus.map(id => {
        const [ocupacao, ...outras] = entradas.get(id)?.ocupacoes ?? [];
        if (!ocupacao || outras.length)
            throw Error(`${id} não tem uma vaga única neste pacote`);
        return {id, ocupacao};
    })};
    const erros = problemas(selecao, entradas);
    if (erros.length)
        throw Error(erros.join('; '));
    return selecao;
}

async function conferir(pacote, pasta, caso) {
    const selecao = await selecaoDe(join(pasta, `${caso}-pecas.csv`), pacote.entradas);
    const [cabecalho, ...linhas] = await lerCsv(join(pasta, `${caso}-montagem.csv`));
    if (cabecalho.join() !== COLUNAS.join())
        throw Error(`colunas inesperadas em ${caso}-montagem.csv`);
    const chapeus = {};
    for (const {id, ocupacao} of selecao.chapeus)
        chapeus[vagaDeDesenho(ocupacao)] = await pacote.peca(id);
    const personagem = {base: await pacote.peca(selecao.base), cabeca: await pacote.peca(selecao.cabeca), chapeus};
    const divergencias = Object.fromEntries(COLUNAS.map(c => [c, 0]));
    let quadros = 0;
    for (let acao = 0; acao < personagem.base.acoes.length; acao++) {
        let k = 0;
        for (const q of montar(personagem, acao, pacote.unidadeMs)) {
            const {w, h, px} = q.imagem ?? {w: 0, h: 0, px: new Uint8Array()};
            const real = [acao, Math.floor(acao / 8), acao % 8, k++, q.movimento, q.duracao, ...q.origem ?? [NaN, NaN], w, h,
                Number(q.invertido), createHash('sha256').update(px).digest('hex')];
            const esperada = linhas[quadros++] ?? [];
            COLUNAS.forEach((c, i) => {
                divergencias[c] += c === 'sha256_rgba' ? esperada[i] !== real[i] : Number(esperada[i]) !== real[i];
            });
        }
    }
    const iguais = quadros > 0 && quadros === linhas.length && Object.values(divergencias).every(n => !n);
    console.log(`${iguais ? 'ok   ' : 'FALHA'} ${caso}: ${quadros} quadros montados, ${linhas.length} na referência, divergências`,
        iguais ? 'nenhuma' : JSON.stringify(divergencias));
    return iguais;
}

const [zip, pasta] = process.argv.slice(2);
if (!zip || !pasta) {
    console.error('Uso: node painel/ferramentas/conferir_referencias.mjs <pacote.zip> <pasta das referências>');
    process.exit(2);
}
const pacote = await abrirPacote(await openAsBlob(zip));
const casos = (await readdir(pasta)).filter(n => n.endsWith('-montagem.csv')).map(n => n.slice(0, -'-montagem.csv'.length));
if (!casos.length) {
    console.error('Nenhuma referência *-montagem.csv nesta pasta. Nada foi conferido.');
    process.exit(2);
}
let falhou = false;
for (const caso of casos)
    falhou = !await conferir(pacote, pasta, caso) || falhou;
process.exitCode = falhou ? 1 : 0;

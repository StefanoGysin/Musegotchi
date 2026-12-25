// Refaz os quadros de referência do ro-sprites com o montador do painel e compara todas as colunas.
// Uso: node painel/ferramentas/conferir_referencias.mjs <pacote.zip> <pasta com *-montagem.csv e *-pecas.csv>
// A verificação do projeto exige os dois personagens inteiros. Com --avulsa, confere o que houver na pasta,
// e o resultado não vale como verificação. Só lê. Sai com erro se houver divergência ou se faltar algo.
// As referências foram feitas com a regra de tempo antiga, e a montagem é comparada com ela. O tempo que o painel usa
// é o de modulos/relogio.js, que tem teste próprio.
import {createHash} from 'node:crypto';
import {openAsBlob} from 'node:fs';
import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {abrirPacote} from '../modulos/pacote.js';
import {montar} from '../modulos/montador.js';
import {problemas, vagaDeDesenho} from '../modulos/roupas.js';
import {linhaAntiga} from './regra_antiga.mjs';

const EXIGIDOS = {simples: 456, dificil: 848}; // quadros de cada personagem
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
        for (const q of montar(personagem, acao, null, pacote.unidadeMs, linhaAntiga)) {
            const {w, h, px} = q.imagem ?? {w: 0, h: 0, px: new Uint8Array()};
            const real = [acao, Math.floor(acao / 8), acao % 8, k++, q.movimento, q.duracao, ...q.origem ?? [NaN, NaN], w, h,
                Number(q.invertido), createHash('sha256').update(px).digest('hex')];
            const esperada = linhas[quadros++] ?? [];
            COLUNAS.forEach((c, i) => {
                divergencias[c] += c === 'sha256_rgba' ? esperada[i] !== real[i] : Number(esperada[i]) !== real[i];
            });
        }
    }
    const iguais = quadros > 0 && quadros === linhas.length && (avulsa || quadros === EXIGIDOS[caso]) && Object.values(divergencias).every(n => !n);
    const exigidos = avulsa ? '' : ` (a verificação exige ${EXIGIDOS[caso]})`;
    console.log(`${iguais ? 'ok   ' : 'FALHA'} ${caso}: ${quadros} quadros montados, ${linhas.length} na referência${exigidos}, divergências`,
        Object.values(divergencias).some(Boolean) ? JSON.stringify(divergencias) : 'nenhuma');
    return iguais;
}

const avulsa = process.argv.includes('--avulsa');
const [zip, pasta] = process.argv.slice(2).filter(a => a !== '--avulsa');
if (!zip || !pasta) {
    console.error('Uso: node painel/ferramentas/conferir_referencias.mjs [--avulsa] <pacote.zip> <pasta das referências>');
    process.exit(2);
}
const pacote = await abrirPacote(await openAsBlob(zip));
const achados = (await readdir(pasta)).filter(n => n.endsWith('-montagem.csv')).map(n => n.slice(0, -'-montagem.csv'.length));
if (!achados.length) {
    console.error('Nenhuma referência *-montagem.csv nesta pasta. Nada foi conferido.');
    process.exit(2);
}
const casos = avulsa ? achados : Object.keys(EXIGIDOS);
const faltam = casos.filter(c => !achados.includes(c));
if (faltam.length) {
    console.error(`Falta a referência de: ${faltam.join(', ')}. A verificação do projeto exige ${Object.keys(EXIGIDOS).join(' e ')}. Nada foi conferido.`);
    process.exit(2);
}
let falhou = false;
for (const caso of casos)
    falhou = !await conferir(pacote, pasta, caso) || falhou;
console.log(avulsa ? 'Comparação avulsa. Não vale como verificação do projeto.' :
    `Verificação do projeto: ${falhou ? 'FALHOU' : 'passou, com os dois personagens inteiros'}.`);
process.exitCode = falhou ? 1 : 0;

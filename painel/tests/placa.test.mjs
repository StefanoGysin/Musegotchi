// O arquivo de personagem da placa: cada quadro tem que sair igual ao do palco, só com as cores do RGB565.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {access, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {abrirPacote} from '../modulos/pacote.js';
import {criarMontagem, textoDeExportacao} from '../modulos/personagens.js';
import {ErroDeArquivo, conferirArquivo, gerarArquivo, lerArquivo} from '../modulos/placa.js';
import {GESTOS_DA_PLACA, MOMENTOS_DA_PLACA} from '../modulos/ragnarok.js';
import {vagaDeDesenho} from '../modulos/roupas.js';
import {criarAmostra, listarTamanhos} from './apoio/amostra.mjs';
import {CASOS, criarPacote} from './apoio/colecao.mjs';

const blob = criarPacote(), pacote = await abrirPacote(blob);
const amostra = nome => readFile(new URL(`../../esp32/tests/vectors/personagem/${nome}`, import.meta.url));

async function vestir({base, cabeca, chapeus}) {
    const vestidos = {};
    for (const [id, ocupacao] of chapeus)
        vestidos[vagaDeDesenho(ocupacao)] = await pacote.peca(id);
    return {base: await pacote.peca(base), cabeca: cabeca && await pacote.peca(cabeca), chapeus: vestidos};
}
const gerar = (personagem, resto = {}) => gerarArquivo({nome: 'Teste', personagem, unidadeMs: 25, gestos: GESTOS_DA_PLACA, momentos: MOMENTOS_DA_PLACA, ...resto});

// Um personagem de uma peça só, com um movimento por imagem dada, no gesto Parado de frente.
const dePecaUnica = imagens => ({cabeca: null, chapeus: {}, base: {id: 'x', tipo: 'corpos', imf: null, indexadas: 0, imagens,
    acoes: [{tempo: 4, movimentos: imagens.map((_, idx) => ({encaixes: [], som: -1,
        clipes: [{x: 0, y: 0, idx, espelho: 0, sx: 1, sy: 1, rot: 0, tipo: 1, rgba: [255, 255, 255, 255]}]}))}]}});
const soParado = {gestos: [{nome: 'parado', direcao: 0, acao: 0, modo: 'repetir'}], momentos: {parado: {gesto: 'parado'}}};
const pintar = (w, h, cor) => ({w, h, px: Uint8Array.from({length: w * h * 4}, (_, i) => cor(i >> 2)[i % 4])});

for (const [nome, caso] of Object.entries(CASOS))
    test(`todos os quadros iguais aos do palco: ${nome}`, async () => {
        const personagem = await vestir(caso), {bytes, faltas, reduzidas} = gerar(personagem);
        const {quadros, forma, longe} = conferirArquivo(bytes, personagem, GESTOS_DA_PLACA, MOMENTOS_DA_PLACA, 25);
        assert.deepEqual({forma, longe, reduzidas}, {forma: 0, longe: 0, reduzidas: []});
        assert.ok(quadros >= GESTOS_DA_PLACA.length - faltas.length);
        // Só o corpo sem cabeça não tem imagem em Dano. O momento do erro fica sem gesto, e a placa usa Parado.
        const semDano = caso.base === '9008' && !caso.cabeca;
        assert.deepEqual(faltas.map(f => f.gesto), Array(semDano ? 8 : 0).fill('dano'));
        assert.equal(lerArquivo(bytes).momentos.erro === null, semDano);
    });

test('a amostra que o teste do firmware abre é a que o painel gera', async () => {
    const {bytes, quadros} = await criarAmostra(), refaca = 'refaça com painel/tests/apoio/amostra.mjs';
    assert.ok(Buffer.from(bytes).equals(await amostra('inventado.mgp')), refaca);
    assert.equal(quadros, (await amostra('inventado.txt')).toString().replaceAll('\r', ''), refaca);
    assert.equal(listarTamanhos(), (await amostra('tamanhos.txt')).toString().replaceAll('\r', ''), refaca);
});

test('o arquivo diz o que tocar em cada momento, e como', async () => {
    const personagem = await vestir(CASOS['todas as camadas, com razões 2 e 3']), a = lerArquivo(gerar(personagem, {descansoS: 45, ampliacao: 3}).bytes);
    const momento = m => { const {gesto, modo} = a.momentos[m], g = a.gestos[gesto]; return `${g.nome} ${g.direcao} ${modo ?? g.modo}`; };
    assert.deepEqual(Object.keys(a.momentos).map(momento), ['parado 0 repetir', 'sentar 0 repetir', 'preparar 0 repetir', 'conjurar 0 repetir',
        'andar 0 repetir', 'dano 0 umaVez', 'morrer 0 ultimo', 'pegar 0 umaVez', 'ataque1 0 umaVez']);
    assert.deepEqual([a.nome, a.descansoS, a.ampliacao], ['Teste', 45, 3]);
    assert.deepEqual([lerArquivo(gerar(personagem).bytes).descansoS, lerArquivo(gerar(personagem).bytes).ampliacao], [15, 2], 'os padrões');
    // Parado e Sentar guardam as três poses de olhar, mas só a primeira se repete. Os chapéus, de 2 quadros de 25 ms e 3 de
    // 50 ms, fecham em 150 ms: 6 quadros por pose.
    const parado = a.gestos[a.momentos.parado.gesto], andar = a.gestos[a.momentos.respondendo.gesto];
    assert.deepEqual([parado.ciclo, parado.n, andar.ciclo === andar.n], [6, 18, true]);
    // Conjurar entra duas vezes. O gesto toca o corpo uma vez, 2 × 50 ms. O de pensar se repete, e fecha com os chapéus em 300 ms.
    const total = g => a.quadros.slice(g.quadro, g.quadro + g.n).reduce((s, q) => s + q.us, 0) / 1000, conjurar = a.gestos.filter(g => g.nome === 'conjurar' && !g.direcao);
    assert.deepEqual(conjurar.map(g => [g.modo, total(g)]), [['umaVez', 100], ['repetir', 300]]);
    assert.equal(a.gestos.length, 13 * 8 + 1);
});

test('imagem repetida ou espelhada entra uma vez só', () => {
    const lado = pintar(3, 2, i => [i * 40, 0, 0, i === 5 ? 0 : 255]), espelho = pintar(3, 2, i => [(i - i % 3 + 2 - i % 3) * 40, 0, 0, i === 3 ? 0 : 255]);
    const personagem = dePecaUnica([lado, espelho, lado]), {bytes} = gerar(personagem, soParado), a = lerArquivo(bytes);
    assert.equal(a.imagens.length, 1);
    assert.deepEqual(a.quadros.map(q => q.partes[0].espelho), [false, true, false]);
    assert.deepEqual(conferirArquivo(bytes, personagem, soParado.gestos, soParado.momentos, 25), {quadros: 3, forma: 0, perto: 0, longe: 0});
});

test('cada peça tem a sua paleta, e abre outra quando passa de 256 cores', () => {
    const cor = n => [(n & 31) << 3, (n >> 5 & 63) << 2, 0, 255];
    const personagem = dePecaUnica([pintar(20, 10, i => cor(i)), pintar(20, 10, i => cor(i + 100)), pintar(20, 10, i => cor(i))]);
    const {bytes, reduzidas} = gerar(personagem, soParado);
    assert.deepEqual(lerArquivo(bytes).paletas.map(p => p.length), [200, 200]);
    assert.deepEqual(reduzidas, []);
    assert.equal(conferirArquivo(bytes, personagem, soParado.gestos, soParado.momentos, 25).longe, 0);
});

test('imagem com mais de 256 cores junta as parecidas e avisa, sem mudar o contorno', () => {
    const personagem = dePecaUnica([pintar(30, 20, i => [(i & 31) << 3, (i >> 5) << 2, 0, i % 7 ? 255 : 0])]);
    const {bytes, reduzidas} = gerar(personagem, soParado);
    assert.deepEqual(reduzidas, ['x']);
    assert.equal(lerArquivo(bytes).paletas[0].length, 256);
    assert.equal(conferirArquivo(bytes, personagem, soParado.gestos, soParado.momentos, 25).forma, 0);
});

test('linha larga, com buraco e trecho maiores que 255', () => {
    const personagem = dePecaUnica([pintar(510, 2, i => [200, 100, 50, i < 300 || i > 1015 ? 255 : 0])]);
    assert.deepEqual(conferirArquivo(gerar(personagem, soParado).bytes, personagem, soParado.gestos, soParado.momentos, 25), {quadros: 1, forma: 0, perto: 0, longe: 0});
    assert.throws(() => gerar(dePecaUnica([pintar(511, 1, () => [1, 2, 3, 255])]), soParado), ErroDeArquivo);
});

test('nome comprido é cortado sem partir uma letra', async () => {
    const personagem = await vestir(CASOS['sem cabeça']);
    assert.equal(lerArquivo(gerar(personagem, {nome: 'é'.repeat(30)}).bytes).nome, 'é'.repeat(23));
    assert.equal(lerArquivo(gerar(personagem, {nome: 'a' + '🙂'.repeat(20)}).bytes).nome, 'a' + '🙂'.repeat(11));
});

test('sem o gesto de parado não há arquivo', async () => {
    const personagem = await vestir(CASOS['sem cabeça']);
    assert.throws(() => gerar(personagem, {gestos: GESTOS_DA_PLACA.filter(g => g.nome !== 'parado')}), ErroDeArquivo);
});

test('arquivo cortado, trocado ou de outra coisa é recusado', async () => {
    const {bytes} = await criarAmostra();
    for (const onde of [0, 4, 8, 20, 252, 256, bytes.length - 1]) {
        const trocado = bytes.slice();
        trocado[onde] ^= 1;
        assert.throws(() => lerArquivo(trocado), ErroDeArquivo, `byte ${onde}`);
    }
    for (const n of [0, 255, bytes.length - 1])
        assert.throws(() => lerArquivo(bytes.slice(0, n)), ErroDeArquivo, `${n} bytes`);
});

test('o comando grava o arquivo conferido e, no erro, não deixa nada', async () => {
    const ferramenta = fileURLToPath(new URL('../ferramentas/gerar_personagem.mjs', import.meta.url)), pasta = await mkdtemp(join(tmpdir(), 'painel-'));
    const rodar = (...resto) => { const r = spawnSync(process.execPath, [ferramenta, ...resto], {encoding: 'utf8'}); return {codigo: r.status, texto: r.stdout + r.stderr}; };
    try {
        const zip = join(pasta, 'p.zip'), json = join(pasta, 'm.json'), saida = join(pasta, 's.mgp');
        await writeFile(zip, Buffer.from(await blob.arrayBuffer()));
        await writeFile(json, textoDeExportacao(criarMontagem('Bloco', {base: '9001', cabeca: '9002', chapeus: [{id: '9003', ocupacao: 'alto'}]}, pacote.entradas)));
        const certo = rodar(zip, json, saida, '--nome', 'Outro nome');
        assert.equal(certo.codigo, 0, certo.texto);
        assert.match(certo.texto, /quadros iguais aos do painel/);
        assert.equal(lerArquivo(new Uint8Array(await readFile(saida))).nome, 'Outro nome');
        await rm(saida);
        assert.equal(rodar(zip, json).codigo, 2);
        assert.equal(rodar(zip, json, saida, '--ampliacao', '9').codigo, 2);
        assert.equal(rodar(zip, zip, saida).codigo, 1);
        await assert.rejects(access(saida));
    } finally {
        await rm(pasta, {recursive: true, force: true});
    }
});

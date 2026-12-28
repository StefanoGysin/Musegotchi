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
import {GESTOS, GESTOS_DA_PLACA, MOMENTOS, momentosDaPlaca} from '../modulos/ragnarok.js';
import {vagaDeDesenho} from '../modulos/roupas.js';
import {criarAmostra, listarTamanhos} from './apoio/amostra.mjs';
import {CASOS, criarPacote} from './apoio/colecao.mjs';

const PADRAO = momentosDaPlaca();

const blob = criarPacote(), pacote = await abrirPacote(blob);
const amostra = nome => readFile(new URL(`../../esp32/tests/vectors/personagem/${nome}`, import.meta.url));

async function vestir({base, cabeca, chapeus}) {
    const vestidos = {};
    for (const [id, ocupacao] of chapeus)
        vestidos[vagaDeDesenho(ocupacao)] = await pacote.peca(id);
    return {base: await pacote.peca(base), cabeca: cabeca && await pacote.peca(cabeca), chapeus: vestidos};
}
const gerar = (personagem, resto = {}) => gerarArquivo({nome: 'Teste', personagem, unidadeMs: 25, gestos: GESTOS_DA_PLACA, momentos: PADRAO, ...resto});

// Um personagem de uma peça só, com um movimento por imagem dada, no gesto Parado de frente.
const dePecaUnica = imagens => ({cabeca: null, chapeus: {}, base: {id: 'x', tipo: 'corpos', imf: null, indexadas: 0, imagens,
    acoes: [{tempo: 4, movimentos: imagens.map((_, idx) => ({encaixes: [], som: -1,
        clipes: [{x: 0, y: 0, idx, espelho: 0, sx: 1, sy: 1, rot: 0, tipo: 1, rgba: [255, 255, 255, 255]}]}))}]}});
const soParado = {gestos: [{nome: 'parado', direcao: 0, acao: 0, modo: 'repetir'}], momentos: {parado: {gesto: 'parado'}}};
const pintar = (w, h, cor) => ({w, h, px: Uint8Array.from({length: w * h * 4}, (_, i) => cor(i >> 2)[i % 4])});

for (const [nome, caso] of Object.entries(CASOS))
    test(`todos os quadros iguais aos do palco: ${nome}`, async () => {
        const personagem = await vestir(caso), {bytes, faltas, reduzidas} = gerar(personagem);
        const {quadros, forma, longe} = conferirArquivo(bytes, personagem, GESTOS_DA_PLACA, PADRAO, 25);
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
    const personagem = await vestir(CASOS['todas as camadas, com razões 2 e 3']), a = lerArquivo(gerar(personagem, {descansoS: 45, decimos: 30}).bytes);
    const momento = m => { const {gesto, modo} = a.momentos[m], g = a.gestos[gesto]; return `${g.nome} ${g.direcao} ${modo ?? g.modo}`; };
    assert.deepEqual(Object.keys(a.momentos).map(momento), ['parado 0 repetir', 'sentar 0 repetir', 'preparar 0 repetir', 'conjurar 0 repetir',
        'andar 0 repetir', 'dano 0 umaVez', 'morrer 0 ultimo', 'pegar 0 umaVez', 'ataque1 0 umaVez']);
    assert.deepEqual([a.nome, a.descansoS, a.decimos], ['Teste', 45, 30]);
    assert.deepEqual([lerArquivo(gerar(personagem).bytes).descansoS, lerArquivo(gerar(personagem).bytes).decimos], [15, 20], 'os padrões');
    // Parado e Sentar guardam as três poses de olhar, mas só a primeira se repete. Os chapéus, de 2 quadros de 25 ms e 3 de
    // 50 ms, fecham em 150 ms: 6 quadros por pose.
    const parado = a.gestos[a.momentos.parado.gesto], andar = a.gestos[a.momentos.respondendo.gesto];
    assert.deepEqual([parado.ciclo, parado.n, andar.ciclo === andar.n], [6, 18, true]);
    // Conjurar entra duas vezes. O gesto toca o corpo uma vez, 2 × 50 ms. O de pensar se repete, e fecha com os chapéus em 300 ms.
    const total = g => a.quadros.slice(g.quadro, g.quadro + g.n).reduce((s, q) => s + q.us, 0) / 1000, conjurar = a.gestos.filter(g => g.nome === 'conjurar' && !g.direcao);
    assert.deepEqual(conjurar.map(g => [g.modo, total(g)]), [['umaVez', 100], ['repetir', 300]]);
    assert.equal(a.gestos.length, 13 * 8 + 1);
});

test('o tamanho vai com os décimos no byte seguinte, e o inteiro fica como sempre foi', async () => {
    const personagem = await vestir(CASOS['sem cabeça']), com = resto => gerar(personagem, resto).bytes;
    assert.deepEqual([10, 20, 23, 39, 40].map(decimos => [...com({decimos}).slice(72, 74)]), [[1, 0], [2, 0], [2, 3], [3, 9], [4, 0]]);
    assert.equal(lerArquivo(com({decimos: 23})).decimos, 23);
    for (const decimos of [9, 41, 20.5, NaN, '20'])
        assert.throws(() => com({decimos}), ErroDeArquivo, String(decimos));
    // Só o tamanho e o CRC do cabeçalho mudam.
    const a = com({decimos: 20}), b = com({decimos: 23});
    assert.deepEqual([...a.keys()].filter(i => a[i] !== b[i]).filter(i => i !== 73 && i < 252), []);
});

test('a posição vai em pixels da tela, e no centro o arquivo é o de sempre', async () => {
    const personagem = await vestir(CASOS['sem cabeça']), com = resto => gerar(personagem, resto).bytes, a = com({}), b = com({x: -200, y: 46});
    assert.deepEqual([...a.slice(100, 252)].filter(Boolean), []);
    assert.deepEqual([lerArquivo(b).x, lerArquivo(b).y], [-200, 46]);
    assert.deepEqual([...a.keys()].filter(i => a[i] !== b[i] && (i < 100 || i > 103) && i < 252), []);
    for (const onde of [{x: 202}, {y: -202}, {x: 1.5}, {y: '2'}])
        assert.throws(() => com(onde), ErroDeArquivo, JSON.stringify(onde));
});

test('qualquer gesto em qualquer momento: o curto se repete no longo, e o contínuo dá uma volta no curto', async () => {
    const personagem = await vestir(CASOS['todas as camadas, com razões 2 e 3']);
    for (const {chave: momento, longo} of MOMENTOS)
        for (const {chave: gesto, modo: natural} of GESTOS) {
            const momentos = momentosDaPlaca({[momento]: gesto}), {bytes} = gerar(personagem, {momentos}), a = lerArquivo(bytes), g = a.gestos[a.momentos[momento].gesto];
            const quadros = a.quadros.slice(g.quadro, g.quadro + g.ciclo), ms = quadros.reduce((s, q) => s + q.us, 0) / 1000, pose = natural === 'olhar' || natural === 'pose', caso = `${gesto} em ${momento}`;
            assert.deepEqual([g.nome, g.direcao], [gesto, 0], caso);
            assert.equal(g.modo, longo || (pose && momento === 'desligando') ? 'repetir' : momento === 'desligando' ? 'ultimo' : 'umaVez', caso);
            // Os chapéus da coleção fecham em 2 × 25 ms e 3 × 50 ms: o que se repete termina onde os dois voltam ao começo.
            if (g.modo === 'repetir')
                assert.equal(ms % 150, 0, caso);
            else if (pose)
                assert.equal(ms, 1000, caso);
            assert.deepEqual(conferirArquivo(bytes, personagem, GESTOS_DA_PLACA, momentos, 25).forma, 0, caso);
        }
});

test('a volta de um gesto contínuo num momento curto é a do corpo, sem esperar os chapéus', async () => {
    const personagem = await vestir(CASOS['todas as camadas, com razões 2 e 3']), {tempo, movimentos} = personagem.base.acoes[8];
    const a = lerArquivo(gerar(personagem, {momentos: momentosDaPlaca({toque: 'andar'})}).bytes), g = a.gestos[a.momentos.toque.gesto];
    assert.equal(a.quadros.slice(g.quadro, g.quadro + g.n).reduce((s, q) => s + q.us, 0) / 1000, tempo * 25 * movimentos.length);
    assert.equal(a.gestos[a.momentos.respondendo.gesto].modo, 'repetir', 'o mesmo gesto continua se repetindo no momento longo');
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
        // As escolhas da montagem valem, e as opções do comando, por cima delas.
        const escolhas = {decimos: 23, x: 12, y: -30, momentos: {toque: 'ataque2'}, descansoS: 0}, lido = async () => lerArquivo(new Uint8Array(await readFile(saida)));
        await writeFile(json, textoDeExportacao(criarMontagem('Bloco', {base: '9001', cabeca: null, chapeus: []}, pacote.entradas, escolhas)));
        assert.equal(rodar(zip, json, saida).codigo, 0);
        const a = await lido();
        assert.deepEqual([a.decimos, a.x, a.y, a.descansoS, a.gestos[a.momentos.toque.gesto].nome], [23, 12, -30, 0, 'ataque2']);
        const porCima = rodar(zip, json, saida, '--ampliacao', '3.5');
        assert.equal(porCima.codigo, 0, porCima.texto);
        assert.deepEqual([(await lido()).decimos, (await lido()).descansoS], [35, 0]);
        await rm(saida);
        assert.equal(rodar(zip, json).codigo, 2);
        for (const tamanho of ['9', '0.9', '4.1', '2.25', 'x'])
            assert.equal(rodar(zip, json, saida, '--ampliacao', tamanho).codigo, 2, tamanho);
        assert.equal(rodar(zip, zip, saida).codigo, 1);
        await assert.rejects(access(saida));
    } finally {
        await rm(pasta, {recursive: true, force: true});
    }
});

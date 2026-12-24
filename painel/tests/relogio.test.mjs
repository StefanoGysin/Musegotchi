// A regra de tempo, com valores calculados à mão. A unidade é de 25 ms, a do pacote: tempo 4 são 100 ms.
// Cada linha esperada é [ms, movimento do corpo, {vaga: quadro do chapéu}].
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import test from 'node:test';
import {linhaDoTempo} from '../modulos/relogio.js';

const acao = (n, tempo) => ({tempo, movimentos: Array(n).fill(null)});
const tocar = (modo, base, cabeca, chapeus, maximo) => linhaDoTempo({base, cabeca, chapeus: new Map(Object.entries(chapeus))}, modo, 25, maximo)
    .map(({ms, movimento, chapeus: indices}) => [ms, movimento, Object.fromEntries(indices)]);
const soma = linhas => linhas.reduce((s, [ms]) => s + ms, 0);

test('gesto que repete: o chapéu anda no tempo dele, e o ciclo fecha para os dois', () => {
    // Corpo de 2 × 100 ms e chapéu de 2 quadros por movimento, de 75 ms cada. O corpo fecha em 200, o chapéu em 150: juntos, em 600.
    assert.deepEqual(tocar('repetir', acao(2, 4), acao(2, 4), {alto: acao(4, 3)}), [
        [75, 0, {alto: 0}], [25, 0, {alto: 1}], [50, 1, {alto: 3}], [50, 1, {alto: 2}], [25, 0, {alto: 0}], [75, 0, {alto: 1}],
        [75, 1, {alto: 2}], [25, 1, {alto: 3}], [50, 0, {alto: 1}], [50, 0, {alto: 0}], [25, 1, {alto: 2}], [75, 1, {alto: 3}]]);
});

test('gesto que repete: 6 movimentos e 8 quadros de 100 ms fecham em 2,4 s', () => {
    const linhas = tocar('repetir', acao(6, 4), acao(6, 4), {alto: acao(48, 4)});
    assert.equal(linhas.length, 24);
    assert.equal(soma(linhas), 2400);
    assert.deepEqual([linhas[1], linhas[6], linhas[8], linhas[23]], [[100, 1, {alto: 9}], [100, 0, {alto: 6}], [100, 2, {alto: 16}], [100, 5, {alto: 47}]]);
});

test('dois chapéus com tempos diferentes, na pose de olhar: um ciclo para cada pose', () => {
    // alto: 2 quadros de 50 ms. meio: 3 de 100 ms. Fecham juntos em 300 ms, e o corpo fica parado na pose.
    const pose = m => [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]].map(([a, b]) => [50, m, {alto: 2 * m + a, meio: 3 * m + b}]);
    assert.deepEqual(tocar('olhar', acao(3, 4), acao(3, 4), {alto: acao(6, 2), meio: acao(9, 4)}), [...pose(0), ...pose(1), ...pose(2)]);
});

test('gesto que toca uma vez: do começo ao fim do corpo, mesmo com o chapéu no meio', () => {
    // Corpo de 3 × 75 ms. O chapéu de 8 quadros de 100 ms só chega ao terceiro.
    const esperado = [[75, 0, {alto: 0}], [25, 1, {alto: 8}], [50, 1, {alto: 9}], [50, 2, {alto: 17}], [25, 2, {alto: 18}]];
    for (const modo of ['umaVez', 'ultimo'])
        assert.deepEqual(tocar(modo, acao(3, 3), acao(3, 3), {alto: acao(24, 4)}), esperado, modo);
});

test('pose parada: o corpo fica no primeiro movimento e o chapéu continua', () => {
    assert.deepEqual(tocar('pose', acao(2, 4), acao(2, 4), {baixo: acao(8, 8)}),
        [[200, 0, {baixo: 0}], [200, 0, {baixo: 1}], [200, 0, {baixo: 2}], [200, 0, {baixo: 3}]]);
    assert.deepEqual(tocar('pose', acao(2, 4), acao(2, 4), {}), [[100, 0, {}]]);
    assert.deepEqual(tocar('olhar', acao(2, 4), acao(2, 4), {}), [[100, 0, {}], [100, 1, {}]]);
});

test('tempo do chapéu: vale a parte inteira, e ausente ou zero são 4 unidades', () => {
    const doChapeu = tempo => tocar('pose', acao(1, 9), acao(1, 9), {alto: acao(2, tempo)}).map(([ms]) => ms);
    for (const [tempo, ms] of [[null, 100], [0, 100], [.9, 100], [-3, 100], [1.5, 25], [2.5, 50], [4.5, 100], [7, 175]])
        assert.deepEqual(doChapeu(tempo), [ms, ms], `tempo ${tempo}`);
});

test('o corpo segue no tempo dele, com chapéu animado ou sem', () => {
    const doCorpo = (tempo, chapeus) => tocar('umaVez', acao(1, tempo), acao(1, 3), chapeus).reduce((s, [ms]) => s + ms, 0);
    for (const chapeus of [{}, {alto: acao(1, 1)}, {alto: acao(2, 4)}]) {
        assert.equal(doCorpo(4, chapeus), 100);
        assert.equal(doCorpo(null, chapeus), 100);
        assert.equal(doCorpo(.5, chapeus), 12.5, 'a fração de milissegundo se conserva');
        assert.equal(doCorpo(0, chapeus), 1);
        assert.equal(doCorpo(-2, chapeus), 1);
    }
});

test('chapéu comum segue o corpo: mesma conta que a cabeça, conta sem razão inteira ou sem cabeça', () => {
    const chapeus = {alto: acao(3, 1), meio: acao(5, 1), baixo: acao(2, 1)}, esperado = [0, 1, 2].map(m => [100, m, {alto: m, meio: m, baixo: m}]);
    assert.deepEqual(tocar('repetir', acao(3, 4), acao(3, 1), chapeus), esperado);
    assert.deepEqual(tocar('repetir', acao(3, 4), undefined, {...chapeus, alto: acao(6, 1)}), esperado);
    // Um comum ao lado de um animado também não muda: só o animado divide o movimento.
    assert.deepEqual(tocar('umaVez', acao(2, 4), acao(2, 4), {alto: acao(2, 1), meio: acao(4, 2)}),
        [[50, 0, {alto: 0, meio: 0}], [50, 0, {alto: 0, meio: 1}], [50, 1, {alto: 1, meio: 2}], [50, 1, {alto: 1, meio: 3}]]);
});

test('onde a cabeça já acabou, o chapéu animado volta a seguir o corpo', () => {
    assert.deepEqual(tocar('umaVez', acao(2, 4), acao(1, 4), {alto: acao(2, 2)}), [[50, 0, {alto: 0}], [50, 0, {alto: 1}], [50, 1, {alto: 1}], [50, 1, {alto: 1}]]);
});

test('ciclo longo demais é cortado onde o corpo fecha e os chapéus saltam menos', () => {
    // 8 movimentos de 100 ms com chapéus de 53 e 7 quadros de 100 ms só fecham em 296,8 s. Com até 500 quadros, o corpo fecha
    // a cada 8. Em 160 (16 s) os dois chapéus estão a um quadro do começo: 160 = 3 × 53 + 1 = 23 × 7 − 1. Nenhum outro é melhor.
    const chapeus = {alto: acao(8 * 53, 4), meio: acao(8 * 7, 4)}, linhas = tocar('repetir', acao(8, 4), acao(8, 4), chapeus, 500);
    assert.equal(linhas.length, 160);
    assert.equal(soma(linhas), 16000);
    assert.equal(tocar('repetir', acao(8, 4), acao(8, 4), chapeus, 2968).length, 2968, 'cabendo, fecha exato');
    // Parado, o corpo fecha em qualquer ponto. Até 100 quadros, 53 deixa o outro a 3 do começo, e nada mais curto empata.
    assert.equal(tocar('pose', acao(1, 4), acao(1, 4), {alto: acao(53, 4), meio: acao(7, 4)}, 100).length, 53);
    // O teto vale para o gesto inteiro: três poses dividem os quadros.
    assert.equal(tocar('olhar', acao(3, 4), acao(3, 4), {alto: acao(159, 4), meio: acao(21, 4)}, 300).length, 3 * 53);
});

test('a regra antiga só aparece na comparação com as referências', async () => {
    const raiz = new URL('../', import.meta.url), usam = [];
    for (const pasta of ['', 'modulos/', 'ferramentas/', 'tests/', 'tests/apoio/'])
        for (const nome of await readdir(new URL(pasta, raiz)))
            if (/\.m?js$/.test(nome) && /^import .*regra_antiga/m.test(await readFile(new URL(pasta + nome, raiz), 'utf8')))
                usam.push(pasta + nome);
    assert.deepEqual(usam, ['ferramentas/conferir_referencias.mjs', 'tests/ferramenta.test.mjs', 'tests/montador.test.mjs']);
});

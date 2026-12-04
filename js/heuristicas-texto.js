/**
 * heuristicas-texto.js — Análise local de texto corrido, sem API
 *
 * O equivalente, para texto, do heuristics.js do modo Código: sinais objetivos
 * calculados no navegador, gratuitos e offline. Servem para dois casos:
 *   1. Sem chave (ou sem saldo na API): a nota sai só daqui.
 *   2. Com a API: entram com peso de 30% na nota final, como no modo Código.
 *
 * Calibrado para português (e serve para inglês nos sinais de estrutura). É uma
 * estimativa grosseira: texto acadêmico formal tende a pontuar mais alto do que
 * merece, porque não tem oralidade nem primeira pessoa. Nada é reescrito aqui.
 */

'use strict';

const HT = (() => {
  const limitar = n => Math.max(0, Math.min(100, Math.round(n)));
  const palavrasDe = s => String(s || '').trim().split(/\s+/).filter(Boolean);
  // Base mínima de 400 palavras: em texto curto, duas ocorrências viravam "25 por mil".
  const porMil = (n, palavras) => (n * 1000) / Math.max(400, palavras || 0);
  const media = v => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
  const desvio = v => {
    if (v.length < 2) return 0;
    const m = media(v);
    return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
  };
  /** Conta as ocorrências de cada regex e guarda alguns exemplos para citar. */
  const contar = (texto, lista) => {
    let n = 0;
    const exemplos = [];
    for (const re of lista) {
      const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
      for (const m of texto.matchAll(g)) {
        n++;
        if (exemplos.length < 4 && !exemplos.includes(m[0].toLowerCase())) exemplos.push(m[0].toLowerCase());
      }
    }
    return { n, exemplos };
  };
  const citar = ex => (ex.length ? ' Ex.: ' + ex.map(e => '"' + e.trim() + '"').join(', ') + '.' : '');

  // Fórmulas de redação que modelos de linguagem repetem (português e inglês).
  const FRASEOLOGIA = [
    /\b(?:é|e) (?:importante|fundamental|essencial|crucial) (?:notar|ressaltar|destacar|considerar|mencionar|observar)\b/i,
    /\b(?:vale|cabe) (?:ressaltar|destacar|lembrar|notar|mencionar|salientar)\b/i,
    /\bnesse (?:sentido|contexto|cenário)\b/i, /\bneste contexto\b/i,
    /\bdess[ae] (?:forma|maneira|modo)\b/i, /\bem (?:suma|síntese|resumo)\b/i,
    /\bademais\b/i, /\bdesempenha(?:m)? (?:um )?papel\b/i,
    /\bpapel (?:fundamental|crucial|central|essencial|decisivo)\b/i,
    /\b(?:robust[oa]s?|abrangentes?|inovador(?:a|es|as)?|significativ[oa]s?|substancia(?:l|is)|primordia(?:l|is)|crucia(?:l|is))\b/i,
    /\b(?:potencializ|alavanc|otimiz)\w*/i,
    /\b(?:no|em um) (?:mundo|cenário) (?:atual|contemporâneo|cada vez mais)\b/i,
    /\bcada vez mais\b/i, /\b(?:sinergia|holístic\w*|ecossistema|jornada|tapeçaria|paradigma)\b/i,
    /\batravés d[ao]s? (?:utilização|implementação|adoção|aplicação)\b/i,
    /\bno contexto d[aoe]s?\b/i, /\bambiente digital\b/i,
    /\bit(?:'|’)?s (?:important|worth) (?:to note|noting)\b/i, /\bin today(?:'|’)s\b/i,
    /\b(?:delve|tapestry|seamless(?:ly)?|leverag\w+|furthermore|moreover|crucial|robust|comprehensive)\b/i,
  ];

  // Conectivo no começo da frase: um ou dois são normais; em quase toda frase, é molde.
  const CONECTIVO_INICIAL = /^(?:além disso|assim|dessa forma|desse modo|por fim|nesse sentido|por outro lado|em seguida|inicialmente|por isso|portanto|ademais|entretanto|no entanto|contudo|todavia|ou seja|com isso|em suma|em síntese|furthermore|moreover|additionally|however|overall|in addition)\b/i;

  // Contraste "não X, mas Y" e "..., e não ..." — tique frequente de texto gerado.
  const CONTRASTE = [
    /\bnão (?:apenas|só|somente)\b[^.;]{2,80}?\bmas (?:também)?/i,
    /,\s*e não (?:apenas |só |como |de |da |do )?/i,
    /\bnão (?:se trata de|é|significa)\b[^.;]{2,60}?,\s*mas\b/i,
    /\bnot (?:only|just)\b[^.;]{2,80}?\bbut\b/i,
  ];

  // Ressalvas e avisos de manual.
  const RESSALVAS = [
    /\bpode(?:m)? (?:contribuir|favorecer|ajudar|auxiliar|representar|indicar|ampliar)\b/i,
    /\btende(?:m)? a\b/i, /\b(?:possivelmente|potencialmente|eventualmente)\b/i,
    /\bde certa (?:forma|maneira)\b/i, /\bcom cautela\b/i,
    /\bnão (?:pretende|constitui|constituem|substitui|autoriza|autorizam|comprova|garante|elimina)\b/i,
    /\bsem pretender\b/i, /\bdeve(?:m)? ser (?:lid[oa]s?|interpretad[oa]s?|compreendid[oa]s?|considerad[oa]s?)\b/i,
    /\b(?:essa|esta) distinção é\b/i, /\bit is (?:important|worth)\b/i, /\bmay (?:help|contribute)\b/i,
  ];

  // Aberturas de molde ("Este capítulo apresenta...").
  const MOLDE = [
    /\b(?:este|esta|o presente) (?:capítulo|seção|trabalho|estudo|artigo|documento) (?:apresenta|descreve|reúne|discute|aborda|tem como objetivo)\b/i,
    /\b(?:inicialmente|primeiramente),? (?:apresenta|são apresentad|é apresentad)/i,
    /\bpor fim,? (?:compara|apresenta|discute|são)/i,
  ];

  // Enumeração em trio ("a, b e c") e cauda de gerúndio depois da vírgula.
  // Itens em minúscula: lista de autores ("Deci, Koestner e Ryan") não é tique de estilo.
  const TRIO = /(?<![\wÀ-ú-])[a-zà-ú][\wÀ-ú-]*(?: [\wÀ-ú-]+)?, [a-zà-ú][\wÀ-ú-]*(?: [\wÀ-ú-]+)?,? e [a-zà-ú][\wÀ-ú-]*/;
  // Só -ando/-endo/-indo/-ondo, tirando palavras comuns que terminam assim sem ser gerúndio.
  const GERUNDIO = /,\s+(?!(?:quando|segundo|mundo|fundo|profundo|oriundo|comando|bando|brando|lindo|vindo|redondo|tremendo|estupendo|horrendo|dividendo|adendo|remendo)\b)(?:[a-zà-ú]+(?:ando|endo|indo|ondo))\b(?! (?:que|se|em|de|a|o)\b)/i;

  // Marcas de oralidade e de escrita espontânea.
  const ORALIDADE = [
    /\b(?:pra|pro|tá|tô|né|aí|cara|tipo assim|a gente|beleza|valeu|daí|meio que|sei lá)\b/i,
    /\b(?:kkk+|rs+|haha+)\b/i, /!/, /\?/, /\.\.\.|…/, /\([^)]{0,40}(?:risos|sic|rs)\)/i,
  ];

  // Primeira pessoa e relato do próprio trabalho.
  const PRIMEIRA_PESSOA = [
    /\b(?:eu|meu|minha|meus|minhas|comigo)\b/i,
    /\b(?:fiz|testei|percebi|observei|tentei|achei|acho|escolhi|decidi|usei|montei|aprendi|errei|notei)\b/i,
    /\b(?:fizemos|testamos|percebemos|observamos|tentamos|escolhemos|decidimos|usamos|montamos|aprendemos|notamos)\b/i,
    /\b(?:I|my|we|our)\b/,
  ];

  /**
   * Analisa um texto e devolve { score, signals:[{name,score,weight,note}], stats }.
   * score alto = mais cara de IA.
   */
  function analisar(texto) {
    texto = String(texto || '').replace(/\r/g, '');
    const palavras = palavrasDe(texto).length;

    // Prosa: parágrafos de verdade (tabelas, títulos e itens soltos ficam de fora).
    const paragrafos = texto.split(/\n+/).map(p => p.trim())
      .filter(p => palavrasDe(p).length >= 12 && /[.!?:;)”"]$/.test(p));
    const frases = paragrafos.flatMap(p => p.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ú"“(])/))
      .map(f => f.trim()).filter(f => palavrasDe(f).length >= 4);
    const prosa = paragrafos.join('\n');
    const palavrasProsa = palavrasDe(prosa).length || palavras;   // porMil usa no mínimo 400

    const signals = [];
    const add = (name, score, weight, note) => signals.push({ name, score: limitar(score), weight, note });

    // 1. Previsibilidade lexical: fórmulas prontas e conectivos abrindo frase.
    const f = contar(prosa, FRASEOLOGIA);
    const taxaF = porMil(f.n, palavrasProsa);
    const comConectivo = frases.filter(x => CONECTIVO_INICIAL.test(x)).length;
    const fracConectivo = frases.length ? comConectivo / frases.length : 0;
    add('Previsibilidade Lexical', 18 + taxaF * 7 + fracConectivo * 120, 1.2,
      `${f.n} fórmula(s) de redação típicas de IA (${taxaF.toFixed(1)} por mil palavras) e ` +
      `${Math.round(fracConectivo * 100)}% das frases abrindo com conectivo pronto.` + citar(f.exemplos));

    // 2. Uniformidade de frases: variação do tamanho das frases e dos parágrafos.
    const tamFrases = frases.map(x => palavrasDe(x).length);
    const cvF = media(tamFrases) ? desvio(tamFrases) / media(tamFrases) : 0;
    const tamPar = paragrafos.map(p => p.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ú"“(])/).length);
    const cvP = media(tamPar) ? desvio(tamPar) / media(tamPar) : 0;
    let uni = cvF < 0.30 ? 85 : cvF < 0.40 ? 70 : cvF < 0.50 ? 55 : cvF < 0.62 ? 40 : cvF < 0.78 ? 28 : 18;
    if (paragrafos.length >= 4 && cvP < 0.35) uni += 8;
    if (frases.length < 5) uni = 50;   // amostra pequena demais para dizer algo
    add('Uniformidade de Frases', uni, 1.0,
      frases.length < 5
        ? 'Poucas frases para medir a variação de tamanho.'
        : `${frases.length} frases, média de ${media(tamFrases).toFixed(0)} palavras, variação de ` +
          `${Math.round(cvF * 100)}% (texto humano costuma passar de 55%; abaixo de 40% é uniforme demais).`);

    // 3. Oralidade: gírias, contrações, exclamação, pergunta, reticências.
    const o = contar(texto, ORALIDADE);
    const taxaO = porMil(o.n, palavras);
    add('Marcadores de Oralidade', taxaO >= 8 ? 10 : taxaO >= 3 ? 28 : taxaO >= 1 ? 48 : 68, 0.6,
      o.n
        ? `${o.n} marca(s) de escrita espontânea (gíria, contração, pergunta, exclamação, reticências).` + citar(o.exemplos)
        : 'Nenhuma marca de oralidade. Em texto acadêmico isso é esperado e pesa pouco.');

    // 4. Ressalvas e avisos.
    const r = contar(prosa, RESSALVAS);
    const taxaR = porMil(r.n, palavrasProsa);
    add('Hedging e Disclaimers', 15 + taxaR * 9, 0.9,
      `${r.n} ressalva(s) ou aviso(s) de manual (${taxaR.toFixed(1)} por mil palavras).` + citar(r.exemplos));

    // 5. Experiência pessoal: primeira pessoa e dados concretos (números, datas, nomes).
    const p1 = contar(texto, PRIMEIRA_PESSOA);
    const taxa1 = porMil(p1.n, palavras);
    const numeros = (prosa.match(/\b\d+(?:[.,]\d+)?\b/g) || []).length;
    const taxaNum = porMil(numeros, palavrasProsa);
    let exp = taxa1 >= 10 ? 15 : taxa1 >= 4 ? 30 : taxa1 >= 1 ? 48 : 66;
    exp -= Math.min(22, taxaNum * 0.9);
    add('Experiência Pessoal', exp, 1.0,
      `${p1.n} marca(s) de primeira pessoa e ${numeros} número(s) ou data(s) na prosa ` +
      `(${taxaNum.toFixed(0)} por mil palavras). Dado concreto e relato próprio puxam para humano.` + citar(p1.exemplos));

    // 6. Estruturas de molde: contraste "não X, mas Y", enumerações em trio, aberturas prontas.
    const c = contar(prosa, CONTRASTE);
    const m = contar(prosa, MOLDE);
    const trios = contar(prosa, [TRIO]).n;
    // Cauda de gerúndio depois da vírgula: ", proporcionando maior...", ", garantindo que...".
    const g = contar(prosa, [GERUNDIO]);
    const taxaC = porMil(c.n, palavrasProsa), taxaT = porMil(trios, palavrasProsa),
      taxaM = porMil(m.n, palavrasProsa), taxaG = porMil(g.n, palavrasProsa);
    add('Estruturas de Molde', 12 + taxaC * 10 + taxaT * 2.2 + taxaM * 12 + taxaG * 3, 1.1,
      `${c.n} contraste(s) do tipo "não X, mas Y" / "e não", ${trios} enumeração(ões) em trio, ` +
      `${g.n} cauda(s) de gerúndio após vírgula e ${m.n} abertura(s) prontas ("Este capítulo apresenta...").` +
      citar([...c.exemplos, ...g.exemplos, ...m.exemplos].slice(0, 4)));

    const pesoTotal = signals.reduce((a, s) => a + s.weight, 0);
    const score = limitar(signals.reduce((a, s) => a + s.score * s.weight, 0) / pesoTotal);
    return {
      score,
      signals,
      stats: { palavras, frases: frases.length, paragrafos: paragrafos.length,
        variacaoFrases: Math.round(cvF * 100), formulas: f.n, ressalvas: r.n,
        contrastes: c.n, trios, primeiraPessoa: p1.n, numeros },
    };
  }

  /** Sugestões tiradas só dos sinais locais. */
  function sugestoes(h) {
    const s = Object.fromEntries(h.signals.map(x => [x.name, x]));
    const out = [];
    if (s['Estruturas de Molde'].score >= 50) out.push('Rever os contrastes "não X, mas Y" / "e não" e as listas de três itens: são o tique mais visível. ' + s['Estruturas de Molde'].note);
    if (s['Previsibilidade Lexical'].score >= 50) out.push('Trocar as fórmulas prontas e os conectivos de abertura por ligações próprias entre as ideias. ' + s['Previsibilidade Lexical'].note);
    if (s['Uniformidade de Frases'].score >= 55) out.push('Variar o tamanho das frases: alternar frases curtas e diretas com outras mais longas. ' + s['Uniformidade de Frases'].note);
    if (s['Hedging e Disclaimers'].score >= 50) out.push('Cortar ressalvas repetidas; deixar o aviso uma vez, onde ele importa. ' + s['Hedging e Disclaimers'].note);
    if (s['Experiência Pessoal'].score >= 50) out.push('Incluir o que você viu e fez de fato: o teste que falhou, a decisão e o porquê, números do seu trabalho.');
    return out.slice(0, 5);
  }

  /** Parágrafo de análise, dizendo de onde vem a nota. */
  function resumo(h) {
    const fortes = [...h.signals].sort((a, b) => b.score * b.weight - a.score * a.weight).slice(0, 2);
    const fracos = [...h.signals].sort((a, b) => a.score - b.score).slice(0, 1);
    return `Nota calculada só pela heurística local (gratuita, offline e menos precisa que a análise do Claude). ` +
      `Pesaram mais: ${fortes.map(x => `${x.name.toLowerCase()} (${x.score}%)`).join(' e ')}. ` +
      `O sinal mais humano foi ${fracos[0].name.toLowerCase()} (${fracos[0].score}%). ` +
      `Texto acadêmico formal tende a pontuar mais alto do que merece, porque não tem oralidade nem primeira pessoa.`;
  }

  // Tipos de trecho marcado no texto: a classe CSS, o nome na legenda e para que lado puxa.
  // A dica diz o que olhar no trecho; quem revisa o texto é a pessoa, a página não reescreve.
  const TIPOS = {
    formula:   { nome: 'Fórmula pronta', lado: 'ia',
      dica: 'Expressão de efeito que não diz nada específico. Corte, ou troque pelo dado concreto ou pela ligação lógica real entre as ideias.' },
    conectivo: { nome: 'Conectivo abrindo a frase', lado: 'ia',
      dica: 'Muitas vezes a frase funciona sem ele. Quando precisar, use a ligação que de fato existe (causa, exemplo, oposição) e varie a abertura das frases.' },
    contraste: { nome: 'Contraste "não X, mas Y"', lado: 'ia',
      dica: 'Afirme diretamente o que é. Guarde a negação para quando o leitor realmente pensaria o contrário.' },
    trio:      { nome: 'Enumeração em trio', lado: 'ia',
      dica: 'Lista de três por hábito. Veja se todos os itens são necessários; às vezes um exemplo concreto vale mais que a lista.' },
    gerundio:  { nome: 'Cauda de gerúndio', lado: 'ia',
      dica: 'O ", garantindo..." pendurado no fim da frase esconde quem faz o quê. Separe em outra frase, com sujeito e verbo.' },
    abertura:  { nome: 'Abertura pronta', lado: 'ia',
      dica: 'Comece pelo conteúdo. Anunciar o que o capítulo ou a seção vai fazer raramente acrescenta.' },
    ressalva:  { nome: 'Ressalva ou aviso', lado: 'ia',
      dica: 'Deixe o aviso uma vez, onde ele importa. Repetido, o texto soa defensivo e genérico.' },
    humano:    { nome: 'Primeira pessoa ou oralidade', lado: 'humano',
      dica: 'Marca de autoria (relato próprio, primeira pessoa, oralidade): puxa a nota para humano.' },
  };

  /**
   * Acha no texto os trechos que mexeram na nota, para marcar na tela.
   * Devolve [{ i, f, tipo }] em ordem, sem sobreposição (fica o que começa antes).
   */
  function trechos(texto) {
    texto = String(texto || '');
    const achados = [];
    const marcar = (lista, tipo, grupo = 0) => {
      for (const re of lista) {
        const flags = (re.flags.includes('g') ? re.flags : re.flags + 'g') + (grupo ? 'd' : '');
        for (const m of texto.matchAll(new RegExp(re.source, flags))) {
          const [i, f] = grupo ? m.indices[grupo] : [m.index, m.index + m[0].length];
          if (f > i) achados.push({ i, f, tipo });
        }
      }
    };
    marcar(MOLDE, 'abertura');
    marcar(CONTRASTE, 'contraste');
    marcar(FRASEOLOGIA, 'formula');
    marcar([new RegExp('(?:^|[.!?]\\s+)(' + CONECTIVO_INICIAL.source.replace(/^\^/, '') + ')', 'im')], 'conectivo', 1);
    marcar(RESSALVAS, 'ressalva');
    marcar([GERUNDIO], 'gerundio');
    marcar([TRIO], 'trio');
    marcar([...PRIMEIRA_PESSOA, ORALIDADE[0], ORALIDADE[1]], 'humano');
    // Só a prosa conta, como na nota: tabelas, títulos e itens soltos ficam sem marca.
    const prosa = [];
    let pos = 0;
    for (const linha of texto.split('\n')) {
      const t = linha.trim();
      if (palavrasDe(t).length >= 12 && /[.!?:;)”"]$/.test(t)) prosa.push([pos, pos + linha.length]);
      pos += linha.length + 1;
    }
    const naProsa = a => prosa.some(([i, f]) => a.i >= i && a.f <= f);
    achados.sort((a, b) => a.i - b.i || (b.f - b.i) - (a.f - a.i));
    const out = [];
    for (const a of achados) if (naProsa(a) && (!out.length || a.i >= out[out.length - 1].f)) out.push(a);
    return out;
  }

  return { analisar, sugestoes, resumo, trechos, TIPOS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = HT;

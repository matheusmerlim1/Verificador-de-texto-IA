/**
 * app.js — Modo "Texto"
 *
 * Detecta probabilidade de autoria por IA em texto corrido e, diferente do
 * modo "Código", permite REESCREVER o texto para reduzir os marcadores
 * de geração automática, com reanálise imediata do resultado.
 *
 * Depende de core.js (App, callClaude, helpers).
 */

'use strict';

// ════════════════════════════════════════════════
//  EXEMPLOS
// ════════════════════════════════════════════════
const EXAMPLES = {
  human: `Cara, tentei usar aquele sistema que você me indicou e não funcionou de jeito nenhum. Fiquei mais de duas horas tentando configurar e nada. Acho que o problema é na parte de autenticação porque o erro aparece logo quando eu boto o endereço da carteira. Já tentei reinstalar tudo e ainda assim aparece o mesmo negócio. Alguém sabe o que pode ser? Cheguei a desconfiar que era problema do meu computador, mas meu colega testou no dele e deu o mesmo pau. Fico irritado com essas coisas porque perco tempo que poderia usar pra outras coisas.`,

  ai: `A implementação de sistemas de gestão de direitos digitais baseados em tecnologia blockchain representa um avanço significativo no contexto da proteção de propriedade intelectual no ambiente digital contemporâneo. Através da utilização de contratos inteligentes, é possível garantir a unicidade e a rastreabilidade dos ativos digitais, estabelecendo um paradigma inovador para a comercialização e distribuição de conteúdo. Esta abordagem oferece vantagens substanciais em relação aos modelos tradicionais de DRM, proporcionando maior transparência, segurança e autonomia aos usuários. Os resultados demonstram que a solução proposta apresenta escalabilidade adequada para múltiplas editoras, mantendo a integridade dos direitos autorais.`,

  academic: `O presente trabalho tem como objetivo propor um modelo de empréstimo digital baseado na tecnologia Blockchain. A metodologia empregada seguiu a abordagem Design Science Research, conforme proposto por Hevner et al. (2004). Os dados foram coletados por meio de testes em ambiente controlado utilizando o simulador Ganache, resultando em tempo médio de validação de 1,2 segundos por transação. Conclui-se que o modelo apresenta viabilidade técnica para o contexto proposto, embora apresente limitações decorrentes da dependência de conectividade de rede para a execução das validações em tempo real.`,

  mixed: `Quando comecei a estudar blockchain achei muito complicado, mas depois fui entendendo melhor. A tecnologia de contratos inteligentes permite que as transações sejam executadas de forma automática e transparente, eliminando a necessidade de intermediários. Isso é muito útil pra revenda de ebooks, por exemplo. O sistema que a gente desenvolveu funciona assim: o arquivo fica criptografado e só abre se a blockchain confirmar que você é o dono. Testamos em rede local e funcionou bem, com latência em torno de 1,2 segundos.`,
};

/** Última análise, usada para comparar antes/depois da reescrita. */
const TextState = {
  lastScore: null,
  partes: [],        // última análise, parte a parte, para o detalhe
  parteAtual: 0,
  original: '',
  forensics: null,
};

// ════════════════════════════════════════════════
//  TEXTAREA — contagem de palavras
// ════════════════════════════════════════════════
function initTextarea() {
  const txtEl = $('txt');
  const wcEl  = $('wc');

  txtEl.addEventListener('input', () => {
    wcEl.textContent = countWords(txtEl.value);
    updateAnalyzeBtn();
  });

  $('btn-clear').addEventListener('click', () => {
    txtEl.value = '';
    wcEl.textContent = '0';
    mostrarStatusArquivo('');
    TextState.lastScore = null;
    TextState.original = '';
    updateAnalyzeBtn();
    resetUI();
  });

  document.addEventListener('apikeychange', updateAnalyzeBtn);
}

function updateAnalyzeBtn() {
  const words = countWords($('txt').value);
  // Como no modo Código: sem chave, a análise sai só pela heurística local.
  $('btn-analyze').disabled = words < MIN_WORDS;
  let dica = '';
  if (words > 0 && words < MIN_WORDS) dica = `O Analisar libera a partir de ${MIN_WORDS} palavras.`;
  else if (words >= MIN_WORDS && !App.keyOk) dica = 'Sem chave da API: a análise sai só pela heurística local (gratuita e menos precisa). Para a análise do Claude, cole a chave no alto da página.';
  $('analisar-dica').textContent = dica;
}

// ════════════════════════════════════════════════
//  ABRIR ARQUIVO (Word, PDF, .txt) — leitura em arquivo.js
// ════════════════════════════════════════════════
function mostrarStatusArquivo(msg, erro = false) {
  const el = $('arquivo-status');
  el.textContent = msg;
  el.classList.toggle('erro', erro);
}

async function carregarArquivo(file) {
  if (!file) return;
  const btn = $('btn-abrir-arquivo');
  btn.disabled = true;
  mostrarStatusArquivo(`Lendo ${file.name}...`);
  try {
    const r = await lerArquivoTexto(file);
    $('txt').value = r.texto;
    $('txt').dispatchEvent(new Event('input'));
    TextState.lastScore = null;
    resetUI();
    const palavras = countWords(r.texto);
    const partes = dividirEmPartes(r.texto).length;
    mostrarStatusArquivo(
      `${file.name} (${r.tipo}${r.paginas ? `, ${r.paginas} página${r.paginas > 1 ? 's' : ''}` : ''}): ` +
      `${palavras.toLocaleString('pt-BR')} palavras` +
      (partes > 1 ? ` — será analisado em ${partes} partes` : '') + '. Confira o texto e clique em Analisar.');
  } catch (err) {
    mostrarStatusArquivo(err.message, true);
    console.error('[arquivo]', err);
  }
  btn.disabled = false;
}

function initArquivo() {
  const input = $('arquivo-input');
  $('btn-abrir-arquivo').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    carregarArquivo(input.files[0]);
    input.value = '';   // permite abrir o mesmo arquivo de novo
  });

  // Arrastar o arquivo para a caixa de texto
  const alvo = $('txt');
  const temArquivo = ev => ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes('Files');
  alvo.addEventListener('dragover', ev => {
    if (!temArquivo(ev)) return;
    ev.preventDefault();
    alvo.classList.add('arrastando');
  });
  alvo.addEventListener('dragleave', () => alvo.classList.remove('arrastando'));
  alvo.addEventListener('drop', ev => {
    alvo.classList.remove('arrastando');
    if (!temArquivo(ev)) return;
    ev.preventDefault();
    carregarArquivo(ev.dataTransfer.files[0]);
  });
}

// ════════════════════════════════════════════════
//  TEXTO LONGO — divisão em partes
// ════════════════════════════════════════════════
/** O prompt leva até 8000 caracteres; acima disso o texto é analisado em partes. */
const PARTE_MAX = 7500;

/** Divide nos parágrafos (ou, num parágrafo enorme, nas frases) em blocos de até PARTE_MAX. */
function dividirEmPartes(texto, max = PARTE_MAX) {
  texto = texto.trim();
  if (texto.length <= 8000) return [texto];
  const pedacos = [];
  for (const par of texto.split(/\n+/)) {
    if (par.length <= max) { pedacos.push(par); continue; }
    let buf = '';
    for (const fr of par.split(/(?<=[.!?])\s+/)) {
      if (buf && buf.length + fr.length + 1 > max) { pedacos.push(buf); buf = ''; }
      buf = buf ? buf + ' ' + fr : fr;
      while (buf.length > max) { pedacos.push(buf.slice(0, max)); buf = buf.slice(max); }
    }
    if (buf) pedacos.push(buf);
  }
  const partes = [];
  let atual = '';
  for (const p of pedacos) {
    if (atual && atual.length + p.length + 1 > max) { partes.push(atual); atual = ''; }
    atual = atual ? atual + '\n' + p : p;
  }
  if (atual) {
    // Sobra muito curta não vale uma análise própria: vai junto da parte anterior.
    if (partes.length && countWords(atual) < 120) partes[partes.length - 1] += '\n' + atual;
    else partes.push(atual);
  }
  return partes;
}

/**
 * Analisa cada parte e junta numa nota só: média dos scores ponderada pelo número
 * de palavras de cada parte, o mesmo para cada indicador.
 */
async function analisarEmPartes(partes) {
  const res = [];
  for (let i = 0; i < partes.length; i++) {
    showLoading(`ANALISANDO PARTE ${i + 1} DE ${partes.length}...`);
    const f = runForensics(partes[i], { mode: 'text' });
    let r;
    try {
      r = await callClaudeJSON(buildPrompt(partes[i], f), { maxTokens: 1500, etapa: 'análise de texto' });
    } catch (err) {
      err.message = `Parte ${i + 1} de ${partes.length}: ${err.message}`;
      throw err;
    }
    res.push({ n: i + 1, texto: partes[i], palavras: countWords(partes[i]), score: Math.round(Number(r.score) || 0), r });
  }

  const pesoTotal = res.reduce((s, p) => s + p.palavras, 0) || 1;
  const media = val => res.reduce((s, p) => s + val(p) * p.palavras, 0) / pesoTotal;
  const maior = res.reduce((a, b) => (b.score > a.score ? b : a));

  const nomes = [];
  res.forEach(p => (p.r.indicators || []).forEach(ind => { if (!nomes.includes(ind.name)) nomes.push(ind.name); }));
  const indicators = nomes.map(nome => {
    const doNome = p => (p.r.indicators || []).find(x => x.name === nome);
    const comNome = res.filter(doNome);
    const pior = comNome.reduce((a, b) => (doNome(b).score > doNome(a).score ? b : a));
    const peso = comNome.reduce((s, p) => s + p.palavras, 0) || 1;
    return {
      name: nome,
      score: Math.round(comNome.reduce((s, p) => s + (Number(doNome(p).score) || 0) * p.palavras, 0) / peso),
      description: `Média das ${comNome.length} partes; mais alto na parte ${pior.n} (${doNome(pior).score}%): ${doNome(pior).description}`,
    };
  });

  const suggestions = [...res].sort((a, b) => b.score - a.score)
    .flatMap(p => (p.r.suggestions || []).slice(0, 2).map(s => `[Parte ${p.n}] ${s}`))
    .slice(0, 6);

  return {
    score: Math.round(media(p => p.score)),
    indicators,
    analysis: `Texto analisado em ${res.length} partes; a nota geral é a média ponderada pelo número de palavras de cada parte. ` +
      `A parte com a nota mais alta foi a ${maior.n} (${maior.score}%): ${maior.r.analysis || ''}`,
    suggestions,
    partes: res,
  };
}

/**
 * Junta a heurística local e a análise do Claude, do mesmo jeito que o modo Código:
 * com o Claude, 70% dele e 30% da heurística; sem ele, só a heurística.
 */
function combinarTexto(local, ia, forensics, partes, erroIA) {
  // Cada parte leva a própria heurística: é ela que explica a nota no detalhe da parte.
  const hs = partes.length > 1 ? partes.map(t => HT.analisar(t)) : [local];
  let r;
  if (ia) {
    const notaIA = Math.round(Number(ia.score));
    const nota = Math.round(notaIA * 0.7 + local.score * 0.3);
    r = { ...ia, score: nota,
      analysis: (ia.analysis || '') + ` Nota final ${nota}%: 70% da análise do Claude (${notaIA}%) ` +
        `e 30% da heurística local (${local.score}%).` };
    r.partes = ia.partes
      ? ia.partes.map((p, i) => ({ ...p, h: hs[i], notaIA: p.score,
          score: Math.round(p.score * 0.7 + hs[i].score * 0.3) }))
      : [{ n: 1, texto: partes[0], palavras: countWords(partes[0]), h: local, r: ia, notaIA, score: nota }];
  } else {
    r = {
      score: local.score,
      indicators: local.signals.map(s => ({ name: s.name, score: s.score, description: s.note })),
      analysis: HT.resumo(local),
      suggestions: HT.sugestoes(local),
      partes: partes.map((t, i) => ({ n: i + 1, texto: t, palavras: countWords(t), h: hs[i], r: null,
        notaIA: null, score: hs[i].score })),
    };
    r.aviso = erroIA
      ? `A análise do Claude não rodou: ${erroIA} A nota abaixo é só da heurística local.`
      : 'Sem chave da API: a nota é só da heurística local (gratuita, offline e menos precisa). Com a chave, o Claude entra com 70% da nota.';
  }
  // Rastro material não entra na média: ele a substitui (mesma regra do modo Código).
  if (forensics && forensics.conclusive) r.score = Math.max(r.score, 95);
  else if (forensics && forensics.score > 0) r.score = Math.min(100, Math.round(r.score + forensics.score * 0.15));
  return r;
}

/** Aviso no alto da análise: de onde veio a nota e por que a API não entrou. */
function mostrarAviso(msg) {
  let el = $('analise-aviso');
  if (!el) {
    el = document.createElement('div');
    el.id = 'analise-aviso';
    el.className = 'rw-audit warn analise-aviso';
    $('analysis-box').insertBefore(el, $('analysis-box').firstChild);
  }
  el.textContent = msg || '';
  el.style.display = msg ? 'block' : 'none';
}

/** Lista a nota de cada parte; clicar abre o detalhe com o porquê e os trechos marcados. */
function mostrarPartes(partes) {
  const box = $('partes-box');
  TextState.partes = partes || [];
  if (!partes || !partes.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  const unica = partes.length === 1;
  const linhas = partes.map((p, i) => {
    const c = getColor(p.score);
    const v = getVerdict(p.score);
    const ini = p.texto.replace(/\s+/g, ' ').slice(0, 110);
    return `<button type="button" class="parte-linha" data-i="${i}">
      <span class="parte-num">${unica ? 'Texto inteiro' : 'Parte ' + p.n} · ${p.palavras} palavras</span>
      <span class="parte-nota" style="color:${c}">${p.score}% · ${escHtml(v.label)}</span>
      <span class="parte-trecho">“${escHtml(ini)}…”</span>
      <span class="parte-ver">Ver o porquê e os trechos marcados ›</span>
    </button>`;
  }).join('');
  box.innerHTML = `<div class="ind-label">${unica ? 'Trechos marcados' : 'Nota de cada parte'}</div>
    <div class="partes-nota">${unica ? '' : `Texto longo: dividido em ${partes.length} partes nos parágrafos, para mostrar onde a nota sobe. `}` +
    `Clique ${unica ? 'abaixo' : 'numa parte'} para ver por que a nota ficou assim, com o texto completo e os trechos que a subiram marcados.</div>
    ${linhas}`;
  box.style.display = 'block';
  box.querySelectorAll('.parte-linha').forEach(b =>
    b.addEventListener('click', () => abrirParte(Number(b.dataset.i))));
}

/** Texto da parte com os trechos da heurística marcados (tudo escapado). */
function textoMarcado(texto) {
  let html = '', pos = 0;
  const contagem = {}, exemplos = {};
  for (const t of HT.trechos(texto)) {
    const tipo = HT.TIPOS[t.tipo];
    const trecho = texto.slice(t.i, t.f);
    contagem[t.tipo] = (contagem[t.tipo] || 0) + 1;
    (exemplos[t.tipo] = exemplos[t.tipo] || []);
    if (exemplos[t.tipo].length < 3 && !exemplos[t.tipo].includes(trecho)) exemplos[t.tipo].push(trecho);
    html += escHtml(texto.slice(pos, t.i)) +
      `<mark class="m-${t.tipo}" title="${escHtml(tipo.nome + ': ' + tipo.dica)}">${escHtml(trecho)}</mark>`;
    pos = t.f;
  }
  html += escHtml(texto.slice(pos));
  return { html, contagem, exemplos };
}

/** Abre o detalhe de uma parte: por que a nota, análise do Claude (se houver) e o texto marcado. */
function abrirParte(i) {
  const partes = TextState.partes || [];
  const p = partes[i];
  if (!p) return;
  TextState.parteAtual = i;
  const v = getVerdict(p.score);
  const unica = partes.length === 1;
  $('pd-titulo').textContent = `${unica ? 'Texto inteiro' : `Parte ${p.n} de ${partes.length}`} — ${p.score}% · ${v.label}`;
  $('pd-anterior').disabled = i === 0;
  $('pd-proxima').disabled = i === partes.length - 1;
  $('pd-anterior').hidden = $('pd-proxima').hidden = unica;

  const h = p.h || HT.analisar(p.texto);
  const conta = p.r
    ? `A nota da parte é 70% da análise do Claude (${p.notaIA}%) e 30% da heurística local (${h.score}%).`
    : 'A nota é só da heurística local: a média ponderada dos seis sinais abaixo, do que mais puxou para cima ao que mais puxou para baixo.';
  const sinais = [...h.signals].sort((a, b) => b.score * b.weight - a.score * a.weight).map(s => {
    const c = getColor(s.score);
    const lado = s.score >= 55 ? 'sobe a nota' : s.score <= 35 ? 'puxa para humano' : 'neutro';
    return `<li class="pd-sinal">
      <div class="pd-s-topo"><span class="pd-s-nome">${escHtml(s.name)}</span>
        <span class="pd-s-lado">${lado}</span>
        <span class="pd-s-nota" style="color:${c}">${s.score}%</span></div>
      <div class="ind-mini-bar"><div class="ind-mini-fill" style="width:${s.score}%;background:${c}"></div></div>
      <div class="pd-s-txt">${escHtml(s.note)}</div>
    </li>`;
  }).join('');

  let claude = '';
  if (p.r) {
    const inds = (p.r.indicators || []).map(ind =>
      `<li><b>${escHtml(ind.name)}</b> (${escHtml(ind.score)}%): ${escHtml(ind.description || ind.evidence || '')}</li>`).join('');
    const sugs = (p.r.suggestions || []).map(x => `<li>${escHtml(typeof x === 'string' ? x : x.action || '')}</li>`).join('');
    claude = `<section class="pd-bloco"><h3 class="pd-h">Análise do Claude para esta parte (${p.notaIA}%)</h3>
      <p class="pd-p">${escHtml(p.r.analysis || '')}</p>
      ${inds ? `<ul class="pd-lista">${inds}</ul>` : ''}
      ${sugs ? `<div class="ind-label">O que o Claude sugere</div><ul class="pd-lista">${sugs}</ul>` : ''}</section>`;
  }

  const { html, contagem, exemplos } = textoMarcado(p.texto);
  const ordem = Object.keys(HT.TIPOS).filter(t => contagem[t]);
  const legenda = ordem.length
    ? ordem.map(t => `<span class="pd-chip m-${t}" title="${escHtml(HT.TIPOS[t].dica)}">${escHtml(HT.TIPOS[t].nome)} · ${contagem[t]}</span>`).join('')
    : '<span class="pd-p">Nenhum trecho marcado nesta parte.</span>';

  // O que pode melhorar: a dica de cada tipo encontrado, do mais frequente ao menos, com exemplos desta parte.
  const melhorar = ordem.filter(t => HT.TIPOS[t].lado === 'ia').sort((a, b) => contagem[b] - contagem[a]);
  const sinal = Object.fromEntries(h.signals.map(s => [s.name, s]));
  const extras = [];
  if (sinal['Uniformidade de Frases'] && sinal['Uniformidade de Frases'].score >= 55)
    extras.push('<li><b>Tamanho das frases</b>: as frases têm tamanho parecido demais. Alterne frases curtas e diretas com outras mais longas.</li>');
  if (sinal['Experiência Pessoal'] && sinal['Experiência Pessoal'].score >= 55)
    extras.push('<li><b>Relato próprio</b>: inclua o que foi visto e feito de fato (o teste que falhou, a decisão e o porquê, números do próprio trabalho).</li>');
  const melhorarHtml = melhorar.length || extras.length
    ? `<section class="pd-bloco"><h3 class="pd-h">O que pode melhorar nesta parte</h3>
        <p class="pd-p">Pontos para você revisar, do mais frequente ao menos. São orientações de escrita: a página não reescreve o texto.</p>
        <ul class="pd-melhorar">${melhorar.map(t => `<li>
          <span class="pd-chip m-${t}">${escHtml(HT.TIPOS[t].nome)} · ${contagem[t]}</span>
          <div class="pd-dica">${escHtml(HT.TIPOS[t].dica)}</div>
          <div class="pd-ex">Nesta parte: ${exemplos[t].map(e => `“${escHtml(e.trim())}”`).join(' · ')}</div>
        </li>`).join('')}${extras.join('')}</ul></section>`
    : '';

  $('pd-corpo').innerHTML = `
    <section class="pd-bloco"><h3 class="pd-h">Por que ${p.score}%</h3>
      <p class="pd-p">${conta}</p>
      <ul class="pd-sinais">${sinais}</ul></section>
    ${claude}
    ${melhorarHtml}
    <section class="pd-bloco"><h3 class="pd-h">Texto completo com os trechos marcados</h3>
      <p class="pd-p">Em cor quente: o que subiu a nota. Em verde: o que puxa para humano.
        A variação do tamanho das frases não tem trecho para marcar; ela aparece nos sinais acima.</p>
      <div class="pd-legenda">${legenda}</div>
      <div class="pd-texto">${html}</div></section>`;
  const dlg = $('parte-dialogo');
  if (!dlg.open) dlg.showModal();
  $('pd-corpo').scrollTop = 0;
}

function initParteDialogo() {
  const dlg = $('parte-dialogo');
  if (!dlg) return;
  $('pd-fechar').addEventListener('click', () => dlg.close());
  $('pd-anterior').addEventListener('click', () => abrirParte((TextState.parteAtual || 0) - 1));
  $('pd-proxima').addEventListener('click', () => abrirParte((TextState.parteAtual || 0) + 1));
  // Clique no fundo escurecido fecha (o alvo é o próprio dialog, fora da caixa).
  dlg.addEventListener('click', ev => { if (ev.target === dlg) dlg.close(); });
}

// ════════════════════════════════════════════════
//  EXEMPLOS
// ════════════════════════════════════════════════
function initExamples() {
  $$('.example-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      $('txt').value = EXAMPLES[chip.dataset.id] || '';
      $('txt').dispatchEvent(new Event('input'));
    });
  });
}

// ════════════════════════════════════════════════
//  UI
// ════════════════════════════════════════════════
function resetUI() {
  show('empty-state', 'flex');
  hide('loading-state');
  hide('gauge-wrap');
  hide('indicators');
  hide('analysis-box');
  hide('rewrite-box');
  hide('text-actions');
  hide('trace-box');
  hide('partes-box');
}

function showLoading(msg = 'ANALISANDO PADRÕES LINGUÍSTICOS...') {
  hide('empty-state');
  show('loading-state', 'flex');
  $('loading-msg').textContent = msg;
  hide('gauge-wrap');
  hide('indicators');
  hide('analysis-box');
  hide('text-actions');
  hide('partes-box');
}

function showError(msg) {
  showLoading('');
  $('loading-msg').innerHTML = `<span style="color:var(--accent-texto)">❌ ${escHtml(msg)}</span>`;
}

function showResults(data) {
  hide('loading-state');

  // ── Gauge ──
  show('gauge-wrap', 'block');
  const score   = Math.round(data.score);
  const color   = getColor(score);
  const verdict = getVerdict(score);

  $('gauge-score').textContent   = score + '%';
  $('gauge-score').style.color   = color;
  $('gauge-verdict').textContent = verdict.label;
  $('gauge-verdict').style.color = verdict.color;

  // Comparação com a análise anterior (útil após uma reescrita)
  const delta = $('gauge-delta');
  if (TextState.lastScore !== null && TextState.lastScore !== score) {
    const d = score - TextState.lastScore;
    delta.textContent = `${d > 0 ? '▲' : '▼'} ${Math.abs(d)} pontos em relação à análise anterior (${TextState.lastScore}%)`;
    delta.style.color = d < 0 ? 'var(--green-texto)' : 'var(--accent-texto)';
    delta.style.display = 'block';
  } else {
    delta.style.display = 'none';
  }
  TextState.lastScore = score;

  requestAnimationFrame(() => {
    $('gauge-fill').style.width      = score + '%';
    $('gauge-fill').style.background = color;
  });

  // ── Indicadores ──
  show('indicators', 'flex');
  const indList = $('ind-list');
  indList.innerHTML = '';

  (data.indicators || []).forEach(ind => {
    const c  = getColor(ind.score);
    const el = document.createElement('div');
    el.className = 'indicator';
    el.innerHTML = `
      <div class="ind-top">
        <div class="ind-name">${escHtml(ind.name)}</div>
        <div class="ind-badge" style="background:${c}18;color:${c};border:1px solid ${c}44">
          ${ind.score}%
        </div>
      </div>
      <div class="ind-desc">${escHtml(ind.description)}</div>
      <div class="ind-mini-bar">
        <div class="ind-mini-fill" style="width:0%;background:${c}" data-w="${ind.score}"></div>
      </div>`;
    indList.appendChild(el);
  });

  requestAnimationFrame(() => {
    indList.querySelectorAll('.ind-mini-fill').forEach(el => {
      el.style.width = el.dataset.w + '%';
    });
  });

  // ── Análise ──
  show('analysis-box', 'block');
  $('analysis-text').textContent = data.analysis || '';

  // ── Sugestões de alteração ──
  const sugg = $('text-suggestions');
  if (Array.isArray(data.suggestions) && data.suggestions.length) {
    sugg.innerHTML =
      '<div class="ind-label">O que alterar para reduzir o percentual</div>' +
      data.suggestions.map(s => `<div class="text-sugg">• ${escHtml(s)}</div>`).join('');
    sugg.style.display = 'block';
  } else {
    sugg.style.display = 'none';
  }

  // ── Ações ──
  show('text-actions', 'flex');
  $('btn-rewrite').disabled = score < 25;
  $('btn-rewrite').title = score < 25
    ? 'O texto já apresenta marcadores humanos — reescrita desnecessária.'
    : 'Gerar versão reescrita com menos marcadores de IA';
}

// ════════════════════════════════════════════════
//  PROMPTS
// ════════════════════════════════════════════════
/** Renderiza o painel de rastros técnicos (determinístico, roda sem API). */
function showTraces(f) {
  const box = $('trace-box');
  if (!f.traces.length && !(f.english && f.english.issues.length)) {
    box.style.display = 'none';
    return;
  }
  box.style.display = 'block';

  const badge = f.conclusive
    ? '<span class="trace-verdict conclusive">RASTRO MATERIAL ENCONTRADO</span>'
    : '<span class="trace-verdict">vestígios, nenhum conclusivo</span>';

  const rows = f.traces.map(t => `
    <div class="trace sev-${escHtml(t.severity)}">
      <div class="trace-top">
        <span class="trace-name">${escHtml(t.name)}</span>
        <span class="trace-count">${t.count}×${t.line ? ' · linha ' + t.line : ''}</span>
      </div>
      <div class="trace-note">${escHtml(t.note)}</div>
    </div>`).join('');

  const eng = f.english && f.english.issues.length ? `
    <div class="trace-eng">
      <div class="ind-label">Padrões em inglês — motor avoid-ai-writing (${f.english.score}/100, ${escHtml(f.english.label)})</div>
      ${f.english.issues.map(i =>
        `<span class="tag" title="${escHtml(i.label)}">${escHtml(i.text || i.label)}</span>`).join(' ')}
    </div>` : '';

  box.innerHTML =
    `<div class="rw-head"><div class="ind-label" style="margin:0">Rastros técnicos</div>${badge}</div>` +
    `<div class="trace-summary">${escHtml(f.summary)}</div>` +
    rows + eng;
}

/** Resumo dos rastros para injetar no prompt, ancorando a análise em fatos. */
function tracesBrief(f) {
  if (!f.traces.length) return 'Varredura local: nenhum rastro tecnico encontrado.';
  const linhas = f.traces.map(t =>
    `- ${t.name}: ${t.count} ocorrencia(s)${t.line ? ` (1a na linha ${t.line})` : ''}`);
  const aviso = f.conclusive
    ? '\nAO MENOS UM DESTES E MATERIAL, NAO ESTATISTICO.'
    : '';
  return 'Varredura local deterministica encontrou:\n' + linhas.join('\n') + aviso;
}

function buildPrompt(text, forensics) {
  return `Você é um especialista em linguística computacional e detecção de texto gerado por IA. Analise o texto abaixo e determine a probabilidade de ter sido escrito por uma IA (como ChatGPT, Claude, Gemini, etc.) versus um humano.

EVIDÊNCIA TÉCNICA JÁ COLETADA (varredura local, determinística):
${tracesBrief(forensics)}
Use isso como âncora factual. Rastro material (caractere invisível, homóglifo, assinatura de ferramenta) vale mais que qualquer impressão estilística.

Texto a analisar:
"""
${text.slice(0, 8000)}
"""

Analise estes indicadores específicos:
1. Perplexidade e previsibilidade lexical (vocabulário muito uniforme e "seguro" sugere IA)
2. Variância de comprimento de frases (frases muito uniformes em tamanho sugerem IA)
3. Marcadores de oralidade e informalidade (gírias, contrações, erros leves — sugerem humano)
4. Hedging excessivo e linguagem de disclaimers ("é importante notar", "vale ressaltar" — sugere IA)
5. Expressões de experiência pessoal genuína (anedotas específicas, contexto situado — sugerem humano)

Responda APENAS com um JSON válido neste formato exato (sem markdown, sem texto fora do JSON):
{
  "score": <inteiro de 0 a 100, onde 0=certamente humano e 100=certamente IA>,
  "indicators": [
    { "name": "Previsibilidade Lexical",  "score": <0-100>, "description": "<1-2 frases sobre o que foi observado>" },
    { "name": "Uniformidade de Frases",   "score": <0-100>, "description": "<1-2 frases>" },
    { "name": "Marcadores de Oralidade",  "score": <0-100>, "description": "<1-2 frases>" },
    { "name": "Hedging e Disclaimers",    "score": <0-100>, "description": "<1-2 frases>" },
    { "name": "Experiência Pessoal",      "score": <0-100>, "description": "<1-2 frases>" }
  ],
  "analysis": "<parágrafo de 3-5 frases em português explicando os principais sinais que levaram à conclusão>",
  "suggestions": ["<3 a 5 alterações concretas que reduziriam os marcadores de IA neste texto específico, citando trechos>"]
}`;
}

// ════════════════════════════════════════════════
//  ANALISAR
// ════════════════════════════════════════════════
function initAnalyzeButton() {
  $('btn-analyze').addEventListener('click', async () => {
    const text = $('txt').value.trim();
    if (countWords(text) < MIN_WORDS) return;

    const btn = $('btn-analyze');
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span> Analisando...';
    hide('rewrite-box');
    showLoading();

    try {
      TextState.original = text;
      // Varredura local primeiro: é instantânea, gratuita e não depende da API.
      const forensics = runForensics(text, { mode: 'text' });
      TextState.forensics = forensics;
      const partes = dividirEmPartes(text);
      // Heurística local: sempre roda, de graça, e segura a análise quando a API falha.
      const local = HT.analisar(text);

      let ia = null, erroIA = '';
      if (App.keyOk) {
        try {
          ia = partes.length > 1
            ? await analisarEmPartes(partes)
            : await callClaudeJSON(buildPrompt(text, forensics),
                { maxTokens: 1500, etapa: 'análise de texto' });
          if (!ia || !Number.isFinite(Number(ia.score))) throw new Error('A resposta do Claude veio sem nota.');
        } catch (err) {
          console.error('[analyze]', err);
          ia = null;
          erroIA = err.message;
        }
      }

      const result = combinarTexto(local, ia, forensics, partes, erroIA);
      showResults(result);
      mostrarAviso(result.aviso);
      mostrarPartes(result.partes);
      showTraces(forensics);
      if (!ia) {
        $('btn-rewrite').disabled = true;
        $('btn-rewrite').title = 'A reescrita usa o Claude: precisa da chave da API com saldo.';
      } else if (partes.length > 1) {
        // A reescrita devolve o texto inteiro numa resposta só: não cabe num texto deste tamanho.
        $('btn-rewrite').disabled = true;
        $('btn-rewrite').title = 'A reescrita só aceita textos de até 8.000 caracteres; cole um trecho para reescrever.';
      }
    } catch (err) {
      showError(err.message);
      console.error('[analyze]', err);
    }

    btn.innerHTML = '🔍 Analisar';
    updateAnalyzeBtn();
  });
}

// ════════════════════════════════════════════════
//  REESCREVER
// ════════════════════════════════════════════════
function initRewriteButton() {
  $('btn-rewrite').addEventListener('click', async () => {
    const text = $('txt').value.trim();
    if (countWords(text) < MIN_WORDS || !App.keyOk) return;

    const btn = $('btn-rewrite');
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span> Reescrevendo...';

    try {
      const tone   = $('rewrite-tone').value;
      const sample = $('voice-sample').value;
      const res = await callClaudeJSON(
        buildHumanizePrompt(text, tone, TextState.forensics, sample),
        { maxTokens: 4000, etapa: 'reescrita de texto' });

      // Garantia final: nenhum caractere invisivel sobrevive a reescrita,
      // mesmo que o modelo tenha deixado passar.
      const limpo = stripInvisible(res.rewritten || '');

      show('rewrite-box', 'block');
      $('rewrite-text').textContent = limpo;

      // Reexecuta a varredura sobre o resultado, para mostrar o que sobrou.
      const pos = runForensics(limpo, { mode: 'text' });
      $('rewrite-audit').innerHTML = pos.traces.length
        ? `<div class="ind-label">Auditoria da reescrita</div><div class="rw-audit warn">` +
          `Ainda restam ${pos.traces.length} vestigio(s): ` +
          pos.traces.map(t => escHtml(t.name)).join(', ') + '</div>'
        : '<div class="ind-label">Auditoria da reescrita</div>' +
          '<div class="rw-audit ok">Nenhum rastro tecnico restante na versao reescrita.</div>';

      const marked = (res.marked || []).map(m => `<li>${escHtml(m)}</li>`).join('');
      $('rewrite-marked').innerHTML = marked
        ? `<details class="rw-marked"><summary>Padroes marcados (${res.marked.length})</summary>` +
          `<ul class="rw-list">${marked}</ul></details>`
        : '';

      const kept = (res.kept || []).map(k => `<li>${escHtml(k)}</li>`).join('');
      $('rewrite-kept').innerHTML = kept
        ? `<div class="ind-label">Preservado de proposito</div><ul class="rw-list">${kept}</ul>`
        : '';

      const changes = (res.changes || []).map(c => `<li>${escHtml(c)}</li>`).join('');
      $('rewrite-changes').innerHTML = changes
        ? `<div class="ind-label">Mudanças aplicadas</div><ul class="rw-list">${changes}</ul>`
        : '';

      const warns = (res.warnings || []).map(w => `<li>${escHtml(w)}</li>`).join('');
      $('rewrite-warnings').innerHTML = warns
        ? `<div class="ind-label">Pontos que exigem sua revisão</div><ul class="rw-list warn">${warns}</ul>`
        : '';

      $('rewrite-box').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      showError(err.message);
      console.error('[rewrite]', err);
    }

    btn.innerHTML = '✍️ Reescrever para reduzir IA';
    btn.disabled = false;
  });

  // Substitui o texto original pela versão reescrita e reanalisa
  $('btn-apply-rewrite').addEventListener('click', () => {
    const rewritten = $('rewrite-text').textContent;
    if (!rewritten) return;
    $('txt').value = rewritten;
    $('txt').dispatchEvent(new Event('input'));
    hide('rewrite-box');
    $('btn-analyze').click();
  });

  $('btn-copy-rewrite').addEventListener('click', async () => {
    const btn = $('btn-copy-rewrite');
    try {
      await navigator.clipboard.writeText($('rewrite-text').textContent);
      btn.textContent = '✓ Copiado';
    } catch (_) {
      btn.textContent = '✗ Falhou';
    }
    setTimeout(() => { btn.textContent = '📋 Copiar'; }, 1600);
  });

  $('btn-restore-original').addEventListener('click', () => {
    if (!TextState.original) return;
    $('txt').value = TextState.original;
    $('txt').dispatchEvent(new Event('input'));
    hide('rewrite-box');
  });
}

// ════════════════════════════════════════════════
//  INIT
// ════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  initTextarea();
  initArquivo();
  initParteDialogo();
  initExamples();
  initAnalyzeButton();
  initRewriteButton();
  resetUI();
  updateAnalyzeBtn();
});

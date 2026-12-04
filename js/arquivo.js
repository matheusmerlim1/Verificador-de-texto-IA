/**
 * arquivo.js — Lê o texto de um arquivo .docx, .pdf, .txt ou .md
 *
 * Tudo acontece no navegador: o arquivo não é enviado a lugar nenhum além da
 * análise que o usuário pedir depois. O .docx é um zip com XML dentro e é lido
 * aqui mesmo (DecompressionStream do navegador). O .pdf usa o pdf.js, carregado
 * só quando o primeiro PDF é aberto.
 */

'use strict';

const ARQ_MAX_BYTES = 50 * 1024 * 1024;
const PDFJS_VER = '3.11.174';

/** Extensão em minúsculas, sem o ponto. */
function extensaoDe(nome) {
  const m = /\.([^.]+)$/.exec(nome || '');
  return m ? m[1].toLowerCase() : '';
}

/**
 * Lê o arquivo e devolve { texto, tipo, paginas }.
 * Lança Error com mensagem para o usuário quando não consegue.
 */
async function lerArquivoTexto(file) {
  if (file.size > ARQ_MAX_BYTES) {
    throw new Error(`O arquivo tem ${fmtBytes(file.size)}; o limite é ${fmtBytes(ARQ_MAX_BYTES)}.`);
  }
  const ext = extensaoDe(file.name);
  let r;
  if (ext === 'docx') r = { texto: await lerDocx(file), tipo: 'Word' };
  else if (ext === 'pdf') r = await lerPdf(file);
  else if (ext === 'txt' || ext === 'md') r = { texto: await file.text(), tipo: 'texto' };
  else if (ext === 'doc') {
    throw new Error('O formato .doc antigo não é lido aqui. No Word, use Arquivo → Salvar como → .docx e abra de novo.');
  } else {
    throw new Error('Formato não aceito. Use .docx, .pdf, .txt ou .md.');
  }
  r.texto = r.texto.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!r.texto) {
    throw new Error(ext === 'pdf'
      ? 'O PDF não tem texto selecionável (provavelmente é imagem escaneada). Seria preciso passar um OCR antes.'
      : 'O arquivo não tem texto.');
  }
  return r;
}

// ════════════════════════════════════════════════
//  DOCX
// ════════════════════════════════════════════════
/** Acha um arquivo dentro do zip e devolve os bytes descompactados. */
async function lerDoZip(bytes, nomeProcurado) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Fim do diretório central: assinatura 0x06054b50, nos últimos ~64 KB.
  let fim = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  }
  if (fim < 0) throw new Error('O arquivo não é um .docx válido (não é um zip).');
  const total = dv.getUint16(fim + 10, true);
  let p = dv.getUint32(fim + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < total; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const metodo = dv.getUint16(p + 10, true);
    const tamComp = dv.getUint32(p + 20, true);
    const lenNome = dv.getUint16(p + 28, true);
    const lenExtra = dv.getUint16(p + 30, true);
    const lenCom = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const nome = dec.decode(bytes.subarray(p + 46, p + 46 + lenNome));
    if (nome === nomeProcurado) {
      const ini = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const dados = bytes.subarray(ini, ini + tamComp);
      if (metodo === 0) return dados;
      if (metodo !== 8) throw new Error('Compressão do .docx não suportada.');
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Este navegador é antigo demais para abrir .docx. Atualize o Chrome, Edge, Firefox ou Safari.');
      }
      const fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(fluxo).arrayBuffer());
    }
    p += 46 + lenNome + lenExtra + lenCom;
  }
  return null;
}

async function lerDocx(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const xmlBytes = await lerDoZip(bytes, 'word/document.xml');
  if (!xmlBytes) throw new Error('O arquivo não parece ser um documento do Word (falta word/document.xml).');
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(xmlBytes), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Não foi possível ler o XML do .docx.');

  const paragrafos = [];
  let atual = null;
  // Percorre a árvore em ordem; mc:Fallback repete o conteúdo de caixas de texto, então é pulado.
  const andar = no => {
    for (const filho of no.childNodes) {
      if (filho.nodeType !== 1) continue;
      const nome = filho.localName;
      if (nome === 'Fallback' || nome === 'delText' || nome === 'instrText') continue;
      if (nome === 'p') {
        const anterior = atual;
        atual = [];
        andar(filho);
        paragrafos.push(atual.join(''));
        atual = anterior;
        continue;
      }
      if (atual) {
        if (nome === 't') { atual.push(filho.textContent); continue; }
        if (nome === 'tab') { atual.push('\t'); continue; }
        if (nome === 'br' || nome === 'cr') { atual.push('\n'); continue; }
      }
      andar(filho);
    }
  };
  andar(doc.documentElement);
  return paragrafos.map(s => s.trim()).filter(Boolean).join('\n');
}

// ════════════════════════════════════════════════
//  PDF
// ════════════════════════════════════════════════
function carregarScript(src) {
  return new Promise((ok, falha) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => falha(new Error('Não foi possível carregar o leitor de PDF (' + src + ').'));
    document.head.appendChild(s);
  });
}

let pdfjsPronto = null;
/**
 * Carrega o pdf.js. O worker entra como script comum (define globalThis.pdfjsWorker),
 * e o pdf.js passa a rodar na própria página: assim funciona também aberto do disco
 * (file://), onde o navegador não deixa criar um Worker.
 */
function carregarPdfjs() {
  if (!pdfjsPronto) {
    pdfjsPronto = (async () => {
      // Cópia local primeiro; sem ela (como no artifact do claude.ai), a mesma versão no cdnjs.
      const bases = ['vendor/pdfjs/', `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VER}/`];
      let base = null, ultimoErro = null;
      for (const b of bases) {
        try {
          await carregarScript(`${b}pdf.worker.min.js?v=${PDFJS_VER}`);
          await carregarScript(`${b}pdf.min.js?v=${PDFJS_VER}`);
          base = b;
          break;
        } catch (e) { ultimoErro = e; }
      }
      if (!base) throw ultimoErro;
      const lib = window.pdfjsLib || window['pdfjs-dist/build/pdf'];
      if (!lib) throw new Error('O leitor de PDF não carregou.');
      lib.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.js?v=${PDFJS_VER}`;
      return lib;
    })().catch(e => { pdfjsPronto = null; throw e; });
  }
  return pdfjsPronto;
}

async function lerPdf(file) {
  const lib = await carregarPdfjs();
  const dados = new Uint8Array(await file.arrayBuffer());
  let pdf;
  try {
    // isEvalSupported: false fecha a falha CVE-2024-4367 (PDF malicioso executando
    // código pela fonte) nesta versão 3.x do pdf.js. Só o texto interessa: sem fontes.
    pdf = await lib.getDocument({ data: dados, isEvalSupported: false, disableFontFace: true }).promise;
  } catch (e) {
    if (e && e.name === 'PasswordException') throw new Error('O PDF é protegido por senha.');
    throw new Error('Não foi possível abrir o PDF: ' + (e && e.message || e));
  }

  const paginas = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const pag = await pdf.getPage(n);
    const tc = await pag.getTextContent();
    let linha = '';
    const linhas = [];
    for (const it of tc.items) {
      if (typeof it.str !== 'string') continue;
      linha += it.str;
      if (it.hasEOL) { linhas.push(linha.trim()); linha = ''; }
    }
    if (linha.trim()) linhas.push(linha.trim());
    paginas.push(linhas.filter(Boolean));
    pag.cleanup();
  }
  await pdf.destroy();
  return { texto: juntarPaginasPdf(paginas), tipo: 'PDF', paginas: paginas.length };
}

/**
 * Junta as linhas do PDF em parágrafos: tira número de página e cabeçalho/rodapé
 * que se repete, desfaz a hifenização e emenda a frase que continua na linha seguinte.
 */
function juntarPaginasPdf(paginas) {
  const norm = s => s.replace(/\d+/g, '#').trim();
  const contagem = new Map();
  for (const ls of paginas) {
    const vistas = new Set();
    for (const l of [...ls.slice(0, 3), ...ls.slice(-3)]) vistas.add(norm(l));
    for (const v of vistas) contagem.set(v, (contagem.get(v) || 0) + 1);
  }
  const minimo = Math.max(3, Math.ceil(paginas.length * 0.3));
  const repetida = l => (contagem.get(norm(l)) || 0) >= minimo && l.length < 120;

  const linhas = [];
  for (const ls of paginas) {
    ls.forEach((l, i) => {
      const borda = i < 3 || i >= ls.length - 3;
      if (/^[ivxlc\d]{1,5}$/i.test(l)) return;   // número de página
      if (/(\.\s?){6,}/.test(l)) return;           // sumário e listas (pontilhado até o número)
      if (borda && repetida(l)) return;          // cabeçalho ou rodapé corrido
      linhas.push(l);
    });
  }

  let texto = '';
  let anterior = '';
  for (const l of linhas) {
    if (!texto) { texto = anterior = l; continue; }
    const fimFrase = /[.!?:;)\]»”"]$/.test(texto);
    const comecaItem = /^([•▪◦\-–—*]|\d+[.)]\s|[a-z]\)\s)/.test(l);
    // Linha anterior cheia (larga) sem ponto final: a frase continua, mesmo que a
    // próxima comece com maiúscula (nome próprio). Linha curta sem ponto é título.
    const continua = !fimFrase && !comecaItem && (/^[a-zà-ú0-9(]/.test(l) || anterior.length > 60);
    if (/[a-zà-ú]-$/i.test(texto) && /^[a-zà-ú]/.test(l)) texto = texto.slice(0, -1) + l;
    else if (continua) texto += ' ' + l;
    else texto += '\n' + l;
    anterior = l;
  }
  return texto;
}

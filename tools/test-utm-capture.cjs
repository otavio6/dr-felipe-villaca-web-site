/* Testes da captura de UTMs (assets/js/utm-capture.js) e do payload que
   /api/leads envia ao CRM. Rodar: node tools/test-utm-capture.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const script = fs.readFileSync(path.join(__dirname, '../assets/js/utm-capture.js'), 'utf8');

function pagina(search, store = new Map(), pathname = '/') {
  const c = { URLSearchParams, Date, JSON, Number, Object,
    location: { search, pathname },
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, v) } };
  c.window = c; vm.createContext(c); vm.runInContext(script, c);
  return { api: c.FVGAtribuicao, store };
}
const semData = o => { const { capturado_em, ...resto } = o; return resto; };

// 1. Chegada com UTMs fica salva e continua disponível em outra página sem UTMs.
const store = new Map();
pagina('?utm_source=meta&utm_medium=cpc&utm_campaign=lipo&utm_content=video1&utm_term=x&fbclid=abc&nome=privado', store, '/lp');
let p = pagina('', store, '/blog/post');
assert.deepEqual(semData(p.api.get()), { utm_source: 'meta', utm_medium: 'cpc', utm_campaign: 'lipo', utm_content: 'video1', utm_term: 'x', fbclid: 'abc', landing_page: '/lp' });
assert.ok(!('nome' in p.api.get()), 'parâmetro fora da lista não pode ser salvo');
assert.match(p.api.get().capturado_em, /^\d{4}-\d\d-\d\dT/);

// 2. Nova chegada troca o último toque e preserva o primeiro.
pagina('?utm_source=google&utm_medium=cpc&gclid=g1', store, '/');
p = pagina('', store, '/');
assert.equal(p.api.get().utm_source, 'google');
assert.equal(p.api.get().gclid, 'g1');
assert.equal(p.api.get().utm_campaign, undefined, 'último toque não mistura com o anterior');
assert.equal(p.api.primeiro().utm_source, 'meta');

// 3. Visita sem UTMs não apaga nada.
pagina('?foo=bar', store, '/');
assert.equal(pagina('', store).api.get().utm_source, 'google');

// 4. URL atual tem prioridade sobre o salvo.
assert.equal(pagina('?utm_source=tiktok', new Map(store)).api.get().utm_source, 'tiktok');

// 5. Expiração em 90 dias.
const velho = new Map([['fvg-atribuicao-v1', JSON.stringify({ primeiro: { utm_source: 'x', capturado_em: Date.now() - 91 * 864e5 }, ultimo: { utm_source: 'x', capturado_em: Date.now() - 91 * 864e5 } })]]);
assert.equal(Object.keys(pagina('', velho).api.get()).length, 0);
assert.equal(Object.keys(pagina('', velho).api.primeiro()).length, 0);

// 6. localStorage bloqueado ou corrompido não quebra a página.
assert.doesNotThrow(() => {
  const c = { URLSearchParams, Date, JSON, Number, Object, location: { search: '?utm_source=a', pathname: '/' },
    localStorage: { getItem() { throw Error('bloqueado'); }, setItem() { throw Error('bloqueado'); } } };
  c.window = c; vm.createContext(c); vm.runInContext(script, c);
  assert.equal(c.FVGAtribuicao.get().utm_source, 'a');
});
assert.equal(Object.keys(pagina('', new Map([['fvg-atribuicao-v1', '{ruim']])).api.get()).length, 0);

// 7. Payload da API: UTMs no topo, nas notas e em assets, para qualquer formulário.
(async () => {
  const leads = require('../api/leads/index.js');
  const enviados = [];
  global.fetch = async (url, opts) => { enviados.push(JSON.parse(opts.body)); return { ok: true }; };
  process.env.CRM_WEBHOOK_URL = 'https://exemplo.invalid/webhook';
  const ctx = () => ({ log: { error() {} }, res: null });

  let c = ctx();
  await leads(c, { body: { nome: 'Maria Souza', zap: '31987654321', pagina: '/',
    atribuicao: { utm_source: 'meta', utm_medium: 'cpc', utm_campaign: 'lipo', utm_content: 'v1', utm_term: 't', gclid: 'g', landing_page: '/lp', capturado_em: '2026-12-12T00:00:00.000Z', perigoso: 'x' },
    primeiroToque: { utm_source: 'google', landing_page: '/' } } });
  assert.equal(c.res.status, 201);
  let lead = enviados.pop();
  assert.deepEqual([lead.utm_source, lead.utm_medium, lead.utm_campaign, lead.utm_content, lead.utm_term], ['meta', 'cpc', 'lipo', 'v1', 't']);
  assert.match(lead.dadosLead.leadNotes, /UTM source: meta \| UTM medium: cpc \| UTM campaign: lipo \| UTM content: v1 \| UTM term: t/);
  assert.equal(lead.assets.atribuicao.gclid, 'g');
  assert.equal(lead.assets.atribuicao.landing_page, '/lp');
  assert.ok(!('perigoso' in lead.assets.atribuicao));
  assert.equal(lead.assets.primeiroToque.utm_source, 'google');

  // Sem UTMs: campos do topo existem vazios (mapeamento estável no CRM), assets sem atribuição.
  c = ctx();
  await leads(c, { body: { nome: 'Maria Souza', zap: '31987654321', atribuicao: ['lixo'] } });
  assert.equal(c.res.status, 201);
  lead = enviados.pop();
  assert.equal(lead.utm_source, '');
  assert.ok(!('atribuicao' in lead.assets));
  assert.ok(!/UTM/.test(lead.dadosLead.leadNotes));

  // Toda opção de investimento/prazo oferecida na home e na LP precisa ser aceita pela API.
  for (const arquivo of ['index.html', 'lp.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8');
    for (const campo of ['investimento', 'prazo']) {
      const bloco = html.match(new RegExp('<select[^>]*name="' + campo + '"[\\s\\S]*?</select>'));
      if (!bloco) continue;
      for (const [, valor] of bloco[0].matchAll(/<option(?![^>]*disabled)[^>]*>([^<]+)<\/option>/g)) {
        c = ctx();
        await leads(c, { body: { nome: 'Maria Souza', zap: '31987654321', [campo]: valor.trim() } });
        assert.equal(c.res.status, 201, `${arquivo}: opção "${valor.trim()}" de ${campo} recusada pela API`);
        enviados.pop();
      }
    }
  }

  console.log('ok - utm-capture e payload do /api/leads');
})().catch(e => { console.error(e); process.exit(1); });

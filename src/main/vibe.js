'use strict';

/*
 * Detector de "site vibecodado" (feito por IA).
 * Heurística: mede sinais visuais e de texto muito comuns em páginas geradas por IA.
 * Com 5 ou mais sinais, o navegador mostra um alerta antes da página.
 * É só um palpite: pode errar em ambos os sentidos.
 */

const THRESHOLD = 5;

const LABELS = {
  fonts: 'Fonte Inter ou Geist em toda a página',
  gradientText: 'Títulos com texto em degradê',
  eyebrow: 'Rótulos pequenos em maiúsculas acima dos títulos',
  emoji: 'Emojis como ícones em títulos e botões',
  cards: 'Muitos cards arredondados com sombra suave',
  purple: 'Degradês roxo, índigo ou azul de fundo',
  glow: 'Manchas de brilho (glow) desfocadas no fundo',
  copy: 'Frases genéricas de marketing (“Supercharge”, “Transforme”…)',
  tailwind: 'Paleta padrão do Tailwind (indigo/violet) com degradê',
  glass: 'Painéis de vidro (blur) em cartões',
  pricing: 'Três planos com selo “Mais popular”',
  stats: 'Faixa de números de impacto (“10K+ usuários”, “99,9%”)',
  badge: 'Selo “✨ Novo” sobre o título principal',
  builder: 'Marca de gerador de sites com IA (Lovable, v0, Bolt…)',
  gradients: 'Vários blocos com degradê diagonal de 135°',
  pills: 'Botões em pílula com degradê ou sombra',
  placeholder: 'Texto de modelo não preenchido ({{EMPRESA}}, Lorem ipsum, “Acme”)',
  selfai: 'A própria página diz ser feita por IA',
  testimonials: 'Depoimentos e “confiado por milhares” genéricos',
  emojiMany: 'Emojis espalhados pela página inteira',
  brokenNav: 'Menu e rodapé com links vazios (#)',
  fourIcons: 'Grade de 3 a 6 recursos com ícone/emoji em cima',
  heroCentered: "Hero centralizado com título enorme e dois botões",
  pillBadge: "Selo em pílula pequeno acima do título",
  gradButtons: "Botões com degradê",
  transitions: "Hover em tudo (transition: all / transform)",
  animations: "Animações de entrada (fade-in, slide-up, float)",
  floating: "Elementos flutuantes ou pulsando no fundo",
  glassBorder: "Bordas finas translúcidas em cards escuros",
  glassNav: "Menu fixo translúcido com blur",
  grid3: "Grade de 3 colunas de cards iguais",
  darkNavy: "Fundo escuro azul-marinho padrão (slate/gray 900)",
  emDash: "Muitos travessões (—) no texto, estilo de IA",
  notJust: "Frases do tipo “não é só X, é Y”",
  triplet: "Slogan em três palavras (“Rápido. Seguro. Simples.”)",
  stars: "Avaliações com estrelas ★★★★★",
  checks: "Listas de vantagens com ✓",
  arrowCta: "Botões terminando em seta (→)",
  madeWith: "Rodapé “feito com ❤”",
  ctaTemplate: "Chamada final de modelo (“Pronto para começar?”, lista de espera)",
  newsletter: "Newsletter com “sem spam”",
  steps: "Seção “Como funciona” em 3 passos numerados",
  aiWords: "Vocabulário típico de texto de IA (“delve”, “elevate”, “harness”…)",
  stockImages: "Fotos de banco ou avatares gerados (Unsplash, pravatar…)",
  tailwindHeavy: "Excesso de classes utilitárias do Tailwind (rounded-2xl, shadow-xl…)",
  uiKit: "Ícones Lucide ou componentes shadcn/Radix",
  viteApp: "Projeto Vite + React padrão",
  defaultMeta: "Título ou descrição padrão de gerador (“Vite + React”, “Lovable App”)"
};

/* roda dentro da página; devolve só uma lista de ids */
const DETECT_SCRIPT = `(function (limit) {
  try {
    var hits = [];
    var add = function (id) { if (hits.indexOf(id) === -1) hits.push(id); };
    var body = document.body;
    if (!body) return [];
    var text = (body.innerText || '').slice(0, 60000);
    var lower = text.toLowerCase();
    var all = Array.prototype.slice.call(document.querySelectorAll('body *'), 0, limit);
    var cs = function (el) { return getComputedStyle(el); };

    var fam = (cs(body).fontFamily || '').toLowerCase();
    var headFam = '';
    var h = document.querySelector('h1,h2');
    if (h) headFam = (cs(h).fontFamily || '').toLowerCase();
    if (/(^|[ ,"'])(inter|geist|space grotesk|plus jakarta sans|dm sans|outfit|sora|manrope|jetbrains mono)([ ,"']|$)/.test(fam) || /(^|[ ,"'])(inter|geist|space grotesk|plus jakarta sans|dm sans|outfit|sora|manrope|jetbrains mono)([ ,"']|$)/.test(headFam)) add('fonts');

    var gtext = 0, cards = 0, glass = 0, glow = 0, purple = 0, g135 = 0, pills = 0;
    var purpleRe = /(rgb\\(\\s*(1[0-4]\\d|9\\d|[6-8]\\d),\\s*([0-9]{1,2}|1[0-2]\\d),\\s*(2[0-5]\\d|1[89]\\d)\\))|(rgb\\(\\s*(1[6-9]\\d|2[0-4]\\d),\\s*(8\\d|9\\d|1[0-2]\\d),\\s*(2[0-5]\\d)\\))/;
    for (var i = 0; i < all.length; i++) {
      var el = all[i], s = cs(el);
      var bgi = s.backgroundImage || '';
      var clip = s.webkitBackgroundClip || s.backgroundClip;
      if (clip === 'text' && /gradient/.test(bgi)) gtext++;
      var radius = parseFloat(s.borderTopLeftRadius) || 0;
      var w = el.offsetWidth, hh = el.offsetHeight;
      if (radius >= 14 && s.boxShadow !== 'none' && w > 120 && hh > 80 && w < 700) cards++;
      var bf = s.backdropFilter || s.webkitBackdropFilter || '';
      if (/blur/.test(bf) && w > 120 && hh > 60) glass++;
      var f = s.filter || '';
      var m = /blur\\(([0-9.]+)px\\)/.exec(f);
      if (m && parseFloat(m[1]) >= 40 && (s.position === 'absolute' || s.position === 'fixed')) glow++;
      if (/radial-gradient/.test(bgi) && (s.position === 'absolute' || s.position === 'fixed') && w > 300 && hh > 300 && parseFloat(s.opacity) < 0.9) glow++;
      if (/linear-gradient|radial-gradient/.test(bgi) && purpleRe.test(bgi) && w > 300) purple++;
      if (/linear-gradient\\(\\s*135deg/.test(bgi) && w > 40) g135++;
      if (radius >= 40 && w >= 80 && hh <= 90 && w > hh * 1.5 && (/gradient/.test(bgi) || s.boxShadow !== 'none')) pills++;
    }
    if (gtext >= 1) add('gradientText');
    if (cards >= 5) add('cards');
    if (glass >= 2) add('glass');
    if (glow >= 1) add('glow');
    if (purple >= 1) add('purple');
    if (g135 >= 3) add('gradients');
    if (pills >= 2) add('pills');

    var eyebrows = 0;
    var small = document.querySelectorAll('p,span,div,a');
    var seen = 0;
    for (var j = 0; j < small.length && seen < 600; j++) {
      var e = small[j];
      if (e.children.length) continue;
      var t = (e.textContent || '').trim();
      if (t.length < 3 || t.length > 40) continue;
      seen++;
      var st = cs(e);
      var fs = parseFloat(st.fontSize);
      if (st.textTransform === 'uppercase' && fs <= 14 && (parseFloat(st.letterSpacing) > 0.6 || /mono|consolas|courier/.test((st.fontFamily || '').toLowerCase()))) eyebrows++;
    }
    if (eyebrows >= 2) add('eyebrow');

    var emojiRe = /[\\u{1F300}-\\u{1FAFF}\\u{2600}-\\u{27BF}\\u2728\\u26A1]/u;
    var eh = document.querySelectorAll('h1,h2,h3,h4,button,a[class*=btn],a[class*=button]');
    var emo = 0;
    for (var k = 0; k < eh.length && k < 200; k++) if (emojiRe.test(eh[k].textContent || '')) emo++;
    if (emo >= 3) add('emoji');

    var phrases = ['supercharge', 'unlock the power', 'seamless', 'revolutionize', 'elevate your', 'transform your', 'all-in-one', 'join thousands', 'no credit card required', 'cutting-edge', 'built for the modern', 'take your .* to the next level', 'potencialize', 'transforme seu', 'revolucione', 'tudo o que você precisa', 'sem cartão de crédito', 'leve .* para o próximo nível', 'get started for free', 'comece grátis', 'cutting-edge', 'innovative solutions', 'world-class', 'revolutionary', 'passionate about', 'on a mission', 'disrupt', 'leverage', 'game-changer', 'game changer', 'state-of-the-art', 'next-generation', 'seamlessly', 'empower', 'delight', 'best-in-class', 'soluções inovadoras', 'de ponta', 'apaixonados por', 'nossa missão', 'revolucionário', 'ao próximo nível'];
    var pc = 0;
    for (var p = 0; p < phrases.length; p++) if (new RegExp(phrases[p]).test(lower)) pc++;
    if (pc >= 3) add('copy');

    if (/\\{\\{[a-z_ ]{3,30}\\}\\}|lorem ipsum|\\[(your|company|nome)[^\\]]{0,30}\\]|john doe|jane doe|acme (inc|corp|co)|your company name|seu nome aqui/.test(lower)) add('placeholder');
    if (/(ai[- ]generated|ai[- ]coded|ai[- ]built|ai[- ]made|vibe[- ]?cod|built (with|by) (claude|chatgpt|gpt|ai|cursor|lovable|bolt)|(generated|written|made|created) (by|with) (claude|chatgpt|gpt|ai|an ai)|(gerado|feito|criado|escrito|codificado) (por|com) (ia|inteligência artificial|chatgpt|claude))/.test(lower)) add('selfai');
    if (/(what our (customers|users|clients) (are saying|say)|what people are saying|o que (nossos|os) (clientes|usuários) (estão dizendo|dizem)|loved by|trusted by|confiado por|testimonials|depoimentos)/.test(lower)) add('testimonials');
    var emojiAll = text.match(/[\\u{1F300}-\\u{1FAFF}\\u{2600}-\\u{27BF}]/gu);
    if (emojiAll && emojiAll.length >= 8) add('emojiMany');
    var anchors = document.querySelectorAll('a');
    var dead = 0;
    for (var q = 0; q < anchors.length && q < 200; q++) { var hr = anchors[q].getAttribute('href'); if (hr === '#' || hr === '' || hr === 'javascript:void(0)' || hr === 'javascript:;') dead++; }
    if (dead >= 4) add('brokenNav');
    var emoFirst = 0, blocks = document.querySelectorAll('section > div > div, section div[class*=feature], section div[class*=card], div[class*=feature], div[class*=card], li');
    for (var z = 0; z < blocks.length && z < 150; z++) { var bt = (blocks[z].textContent || '').trim(); if (bt.length > 20 && bt.length < 300 && emojiRe.test(bt.slice(0, 4))) emoFirst++; }
    if (emoFirst >= 3) add('fourIcons');

    var html = document.documentElement.outerHTML.slice(0, 400000);
    if (/(from|via|to)-(indigo|violet|purple|fuchsia)-[0-9]{3}/.test(html) && /bg-gradient-to-|bg-linear-to-/.test(html)) add('tailwind');

    if (/(most popular|mais popular|mais escolhido)/.test(lower) && /(free|grátis|gratuito)/.test(lower) && /(pro|business|enterprise|empresarial)/.test(lower)) add('pricing');
    if (/\\b\\d{1,3}(\\.\\d)?[kKmM]\\+/.test(text) && /(99[.,]9\\s?%|uptime|\\d+\\s?\\+?\\s?(users|usuários|clientes|customers))/i.test(text)) add('stats');

    var top = text.slice(0, 600);
    if (/(✨|🚀)\\s*(new|novo|now|agora|introducing|apresentando)/i.test(top) || /(new|novo)\\s*(✨|🚀)/i.test(top)) add('badge');

    var gen = ((document.querySelector('meta[name=generator]') || {}).content || '').toLowerCase();
    if (/(lovable|bolt\\.new|v0\\.dev|v0 by vercel|replit|gptengineer|websim)/.test(gen + ' ' + lower.slice(-3000)) || /lovable\\.dev|gptengineer|bolt\\.new|v0\\.dev/.test(html.slice(0, 20000))) add('builder');

    var btnGrad = 0, transAll = 0, anim = 0, floatA = 0, gBorder = 0, glassNav = false, grid3 = 0;
    for (var i2 = 0; i2 < all.length; i2++) {
      var e2 = all[i2], s2 = cs(e2), tg = e2.tagName;
      if ((tg === 'A' || tg === 'BUTTON') && /gradient/.test(s2.backgroundImage) && e2.offsetWidth > 40) btnGrad++;
      var tp = s2.transitionProperty || '';
      if ((tp === 'all' || /transform/.test(tp)) && parseFloat(s2.transitionDuration) > 0) transAll++;
      var an = s2.animationName || '';
      if (an !== 'none' && /fade|slide|float|pulse|bounce|glow|shimmer|gradient|blob/i.test(an)) { anim++; if (/float|blob|pulse/i.test(an)) floatA++; }
      if (s2.borderTopWidth === '1px' && /rgba\\(255, 255, 255, 0\\.(0\\d?|1\\d?|2)\\)/.test(s2.borderTopColor) && (parseFloat(s2.borderTopLeftRadius) || 0) >= 8 && e2.offsetWidth > 100) gBorder++;
      if ((s2.position === 'fixed' || s2.position === 'sticky') && /blur/.test(s2.backdropFilter || s2.webkitBackdropFilter || '') && e2.offsetWidth > window.innerWidth * 0.6) glassNav = true;
      if (/^(grid|inline-grid)$/.test(s2.display) && /^(\\S+ ){2}\\S+$/.test((s2.gridTemplateColumns || '').trim()) && e2.children.length >= 3 && e2.children.length % 3 === 0) grid3++;
    }
    if (btnGrad >= 2) add('gradButtons');
    if (transAll >= 8) add('transitions');
    if (anim >= 3) add('animations');
    if (floatA >= 1) add('floating');
    if (gBorder >= 3) add('glassBorder');
    if (glassNav) add('glassNav');
    if (grid3 >= 1) add('grid3');

    var navy = /rgb\\(\\s*(15,\\s*23,\\s*42|17,\\s*24,\\s*39|2,\\s*6,\\s*23|3,\\s*7,\\s*18|9,\\s*9,\\s*11|10,\\s*10,\\s*15|11,\\s*11,\\s*26|15,\\s*15,\\s*35)\\s*\\)/;
    if (navy.test(cs(document.documentElement).backgroundColor) || navy.test(cs(body).backgroundColor)) add('darkNavy');

    var h1 = document.querySelector('h1');
    if (h1) {
      var h1s = cs(h1);
      if (h1s.textAlign === 'center' && parseFloat(h1s.fontSize) >= 40) {
        var hc = h1.parentElement, cta = 0;
        for (var up = 0; up < 3 && hc; up++, hc = hc.parentElement) {
          var bs = hc.querySelectorAll('a,button'); cta = 0;
          for (var bi = 0; bi < bs.length && bi < 40; bi++) {
            var bw = bs[bi];
            if (bw.offsetWidth > 80 && bw.offsetHeight > 34 && bw.offsetHeight < 80 && (parseFloat(cs(bw).borderTopLeftRadius) || 0) >= 6) cta++;
          }
          if (cta >= 2) break;
        }
        if (cta >= 2) add('heroCentered');
      }
      var pillOK = function (el) {
        var s = cs(el), t = (el.textContent || '').trim();
        return t.length >= 3 && t.length <= 45 && parseFloat(s.fontSize) <= 15 && (parseFloat(s.borderTopLeftRadius) || 0) >= 14 && (s.borderTopWidth !== '0px' || s.backgroundColor !== 'rgba(0, 0, 0, 0)');
      };
      var cand = [h1.previousElementSibling, h1.parentElement && h1.parentElement.previousElementSibling];
      for (var ci = 0; ci < cand.length; ci++) {
        var ce = cand[ci];
        if (ce && (pillOK(ce) || (ce.firstElementChild && pillOK(ce.firstElementChild)))) { add('pillBadge'); break; }
      }
    }

    if ((text.match(/ — /g) || []).length >= 8) add('emDash');
    if (/(not just|more than just|isn't just|it's not (about )?[^.]{3,40}, it's|não é apenas|mais do que apenas|não é só)[^.]{3,80}/i.test(text)) add('notJust');
    if (/^\\s*([A-Za-zÀ-ú]{3,12})\\. ([A-Za-zÀ-ú]{3,12})\\. ([A-Za-zÀ-ú]{3,12})\\.?\\s*$/m.test(text)) add('triplet');
    if (/(★{4,}|⭐{3,})/.test(text)) add('stars');
    if ((text.match(/[✓✔✅]/g) || []).length >= 4) add('checks');
    var arr = 0, ab = document.querySelectorAll('a,button');
    for (var ax = 0; ax < ab.length && ax < 150; ax++) { var at = (ab[ax].textContent || '').trim(); if (at.length < 40 && /(→|->|›|»)\\s*$/.test(at)) arr++; }
    if (arr >= 2) add('arrowCta');
    if (/(made|built|crafted|feito|criado|desenvolvido) (with|com) (❤|♥|💜|💙|💖|🔥|☕|love|amor)/i.test(text)) add('madeWith');
    if (/(ready to (get started|transform|take|elevate|build|launch|revolutionize)|pronto para (começar|transformar|levar)|still have questions|ainda tem dúvidas|join the waitlist|entre na lista de espera|early access|acesso antecipado|start your free trial|comece seu teste gr)/.test(lower)) add('ctaTemplate');
    if (/(no spam|sem spam|stay (up to date|in the loop)|fique por dentro|subscribe to our newsletter|assine nossa newsletter)/.test(lower)) add('newsletter');
    if (/(how it works|como funciona)/.test(lower) && /(step 3|passo 3|\\b03\\b)/.test(lower)) add('steps');
    var aiw = ['delve', 'tapestry', 'testament to', "in today's fast-paced", "in today's digital", 'ever-evolving', 'navigate the complexities', 'unlock the full potential', 'harness the power', 'embark on a', 'dive into', 'meticulously', 'crafted with', 'elevate your', 'no mundo digital de hoje', 'desbloqueie', 'potencial máximo'];
    var aic = 0;
    for (var aw = 0; aw < aiw.length; aw++) if (lower.indexOf(aiw[aw]) !== -1) aic++;
    if (aic >= 2) add('aiWords');

    var stock = 0, imgs = document.querySelectorAll('img');
    for (var im = 0; im < imgs.length && im < 100; im++) if (/(unsplash|pexels|picsum\\.photos|placehold|placeholder\\.com|pravatar|dicebear|ui-avatars|randomuser\\.me|loremflickr|placekitten)/i.test(imgs[im].currentSrc || imgs[im].src || '')) stock++;
    if (stock || /(images\\.unsplash\\.com|source\\.unsplash|picsum\\.photos|placehold\\.co|pravatar\\.cc|dicebear)/.test(html)) add('stockImages');
    if ((html.match(/\\b(rounded-(xl|2xl|3xl|full)|shadow-(lg|xl|2xl)|backdrop-blur|hover:scale-|hover:-translate-y|text-(slate|gray|zinc)-[3-6]00|bg-white\\/\\d+|border-white\\/\\d+)/g) || []).length >= 15) add('tailwindHeavy');
    if (/(data-lucide|class="[^"]*lucide|lucide-react|data-radix|radix-ui|shadcn|data-state="(open|closed)")/.test(html)) add('uiKit');
    if (/id="root"/.test(html) && /\\/assets\\/index-[\\w-]{6,}\\./.test(html)) add('viteApp');
    var meta = (document.title || '') + ' ' + ((document.querySelector('meta[name=description]') || {}).content || '');
    if (/(vite \\+ react|create next app|lovable (app|generated)|generated by create|my app$)/i.test(meta)) add('defaultMeta');

    return hits;
  } catch (e) { return []; }
})`;

function detectCode(limit) {
  return `${DETECT_SCRIPT}(${Number(limit) || 1200})`;
}

function cleanSignals(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(id => typeof id === 'string' && Object.prototype.hasOwnProperty.call(LABELS, id)))];
}

module.exports = { THRESHOLD, LABELS, detectCode, cleanSignals };

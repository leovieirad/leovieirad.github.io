(function(){
  "use strict";
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var currentLang = "pt";
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* ============ SONS DE UI (Web Audio, 100% sintetizados) ============
     Paleta inspirada na interface de Cyberpunk 2077, sem nenhum arquivo do
     jogo: blips metálicos curtos (parciais inarmônicos), varredura de scan,
     glitch digital breve, pulso grave de confirmação e arpejo sintético.
     Ganho master 1.0 (um pouco mais baixo) com drive suave (soft-clip)
     e compressor de segurança: presente sem estourar. Paleta grave: alturas cerca de uma
     oitava abaixo, parciais agudos contidos, sub-grave no blip e pulso
     de confirmação mais fundo, menos estridente e mais encorpado. */
  // som desligado por padrão ao abrir (botão SOM OFF): nada toca até o
  // visitante ligar no botão. Ao ligar, o contexto é criado/retomado
  // dentro do próprio clique (gesto do usuário), que é o caminho que os
  // navegadores aceitam para desbloquear o áudio.
  var audioCtx = null, masterGain = null, soundOn = false, interacted = false;
  var introSoundPlayed = false, introSoundPending = false;
  var resumePromise = null, silentUnlockedFor = null;
  var lastHover = 0, lastSectionSound = 0;
  function ensureAudio(){
    if (!soundOn) return null;
    if (!audioCtx){
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 1.0;
      // drive suave estilo interface cyberpunk: levanta o volume percebido
      // e dá o grão metálico, arredondando os picos em vez de clipar
      var drive = audioCtx.createWaveShaper();
      var curve = new Float32Array(256);
      for (var i = 0; i < 256; i++){
        var x = i / 128 - 1;
        curve[i] = Math.tanh(1.6 * x) / Math.tanh(1.6);
      }
      drive.curve = curve;
      var comp = audioCtx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.knee.value = 18; comp.ratio.value = 6;
      comp.attack.value = 0.003; comp.release.value = 0.18;
      masterGain.connect(drive); drive.connect(comp); comp.connect(audioCtx.destination);
    }
    return audioCtx;
  }
  // retoma um contexto suspenso (uma tentativa por vez, compartilhada)
  function resumeAudio(ctx){
    if (!ctx || ctx.state === "running") return Promise.resolve();
    if (ctx.state !== "suspended" || !ctx.resume) return Promise.resolve();
    if (!resumePromise){
      var p;
      try { p = ctx.resume(); } catch (e) { p = null; }
      resumePromise = Promise.resolve(p).then(
        function(){ resumePromise = null; },
        function(){ resumePromise = null; });
    }
    return resumePromise;
  }
  // buffer silencioso dentro do gesto: desbloqueio extra que alguns
  // navegadores móveis exigem além do resume()
  function silentUnlock(ctx){
    if (!ctx || silentUnlockedFor === ctx) return;
    silentUnlockedFor = ctx;
    try {
      var src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
    } catch (e) {}
  }
  // porta única de todo som: se o contexto estiver suspenso, tenta
  // retomar e só agenda o som quando ele estiver rodando (sons pedidos
  // muito antes do desbloqueio expiram, para não tocar em rajada depois)
  function playAudio(fn){
    if (!soundOn) return;
    var ctx = ensureAudio(); if (!ctx) return;
    if (ctx.state === "running"){ fn(ctx); return; }
    var requestedAt = Date.now();
    resumeAudio(ctx).then(function(){
      if (soundOn && ctx === audioCtx && ctx.state === "running" &&
          Date.now() - requestedAt < 600) fn(ctx);
    });
  }
  function tone(freq, dur, type, vol, slideTo, delay){
    playAudio(function(ctx){
    var t = ctx.currentTime + (delay || 0);
    var osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol || 0.02, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain); gain.connect(masterGain);
    osc.start(t); osc.stop(t + dur + 0.02);
    });
  }
  // blip metálico: quadrada + parciais inarmônicos (2.76x e 5.4x), o timbre
  // "de interface" dos menus cyberpunk, com decaimento bem curto
  function blip(freq, dur, vol, delay, slideTo){
    playAudio(function(ctx){
    var t = ctx.currentTime + (delay || 0);
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol || 0.04, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    gain.connect(masterGain);
    [[0.5, 0.55, "sine"], [1, 1, "square"], [2.76, 0.16, "sawtooth"], [5.4, 0.04, "sine"]].forEach(function(part){
      var osc = ctx.createOscillator(), og = ctx.createGain();
      osc.type = part[2];
      osc.frequency.setValueAtTime(freq * part[0], t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo * part[0], t + dur);
      og.gain.value = part[1];
      osc.connect(og); og.connect(gain);
      osc.start(t); osc.stop(t + dur + 0.02);
    });
    });
  }
  // varredura de scan: serra filtrada subindo, estilo scanner de interface
  function scan(dur, vol, delay, from, to){
    playAudio(function(ctx){
    var t = ctx.currentTime + (delay || 0);
    var osc = ctx.createOscillator(), gain = ctx.createGain(), filt = ctx.createBiquadFilter();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(from || 140, t);
    osc.frequency.exponentialRampToValueAtTime(to || 1100, t + dur);
    filt.type = "bandpass"; filt.Q.value = 6;
    filt.frequency.setValueAtTime((from || 140) * 2, t);
    filt.frequency.exponentialRampToValueAtTime((to || 1100) * 1.6, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol || 0.012, t + dur * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(filt); filt.connect(gain); gain.connect(masterGain);
    osc.start(t); osc.stop(t + dur + 0.02);
    });
  }
  // glitch digital breve: ruído filtrado em rajadas curtas
  function glitch(vol, delay){
    playAudio(function(ctx){
    var t0 = ctx.currentTime + (delay || 0);
    [0, 0.035, 0.075].forEach(function(off, i){
      var len = 0.022, buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
      var data = buf.getChannelData(0);
      for (var j = 0; j < data.length; j++) data[j] = (Math.random() * 2 - 1) * (1 - j / data.length);
      var src = ctx.createBufferSource(); src.buffer = buf;
      var filt = ctx.createBiquadFilter(); filt.type = "highpass";
      filt.frequency.value = 650 + i * 320;
      var gain = ctx.createGain(); gain.gain.value = (vol || 0.01) * (1 - i * 0.25);
      src.connect(filt); filt.connect(gain); gain.connect(masterGain);
      src.start(t0 + off);
    });
    });
    tone(840, .035, "square", .022, 300, delay || 0);
  }
  // pulso grave de confirmação
  function pulse(vol, delay){
    tone(82, .24, "sine", vol || 0.035, 47, delay || 0);
    tone(164, .13, "triangle", (vol || 0.035) * 0.5, 94, delay || 0);
  }
  var sfx = {
    // hover único do site inteiro: navegação, projetos, stack, contato e
    // botões usam exatamente esta função e este timbre
    hover: function(){
      var n = Date.now(); if (n - lastHover < 70) return; lastHover = n;
      blip(830, .06, .042, 0, 610);
    },
    click: function(){
      blip(430, .06, .07);
      blip(720, .07, .06, .04);
      pulse(.09, 0);
    },
    open: function(){
      scan(.36, .05, 0, 130, 1150);
      glitch(.04, .05);
      [164.8, 246.9, 329.6, 493.9].forEach(function(f, i){
        tone(f, .16, "triangle", .07, null, .1 + i * .07);
      });
      pulse(.13, .16);
    },
    section: function(){
      var n = Date.now(); if (n - lastSectionSound < 1400) return; lastSectionSound = n;
      scan(.24, .034, 0, 210, 850);
      blip(520, .06, .045, .1, 700);
    },
    term: function(){
      blip(560, .055, .055, 0, 760);
      glitch(.03, .03);
    },
    key: function(){ blip(680 + Math.random() * 140, .035, .018, 0, 520); },
    lang: function(){
      scan(.22, .04, 0, 900, 260);
      [293.7, 440].forEach(function(f, i){ tone(f, .13, "triangle", .06, null, .09 + i * .07); });
      pulse(.09, .1);
    },
    error: function(){
      tone(98, .2, "sawtooth", .06, 65);
      tone(104, .2, "sawtooth", .045, 69, .012);
      glitch(.045, 0);
    },
    ok: function(){
      pulse(.13, 0);
      [329.6, 493.9, 659.3].forEach(function(f, i){
        tone(f, .17, "triangle", .07, null, .05 + i * .07);
      });
    }
  };
  // tenta o som de abertura já na abertura; se o navegador bloquear o
  // autoplay, ele fica pendente e toca na primeira interação, em qualquer
  // lugar da página, sem precisar alternar o botão de som
  function tryIntroSound(){
    if (introSoundPlayed || !soundOn) return;
    var ctx = ensureAudio();
    if (!ctx){ introSoundPending = true; return; }
    if (ctx.state === "running"){
      introSoundPlayed = true; introSoundPending = false;
      sfx.open();
      return;
    }
    introSoundPending = true;
    resumeAudio(ctx).then(function(){
      if (introSoundPending && soundOn && ctx === audioCtx &&
          ctx.state === "running") tryIntroSound();
    });
  }
  // primeira interação em qualquer lugar: se o contexto nasceu suspenso
  // antes do gesto, recria dentro do gesto; depois cria/retoma e
  // desbloqueia. Nas interações seguintes, só garante que está rodando.
  function unlockAudio(ev){
    var first = !interacted;
    interacted = true;
    if (!soundOn) return;
    if (first && audioCtx && audioCtx.state !== "running"){
      var old = audioCtx;
      audioCtx = null; masterGain = null; resumePromise = null;
      if (old.close){
        var closed = old.close();
        if (closed && closed.catch) closed.catch(function(){});
      }
    }
    var ctx = ensureAudio();
    if (ctx){ silentUnlock(ctx); resumeAudio(ctx); }
    if (first && introSoundPending){
      // clicar justamente no botão de som para desligar não dispara a abertura
      if (ev && ev.target && ev.target.closest &&
          ev.target.closest("#soundBtn")) introSoundPending = false;
      else tryIntroSound();
    }
  }
  document.addEventListener("pointerdown", unlockAudio, true);
  document.addEventListener("touchstart", unlockAudio, true);
  document.addEventListener("touchend", unlockAudio, true);
  document.addEventListener("keydown", unlockAudio, true);
  document.addEventListener("click", unlockAudio, true);

  var soundBtn = document.getElementById("soundBtn");
  var soundLabel = document.getElementById("soundLabel");
  function setSound(on){
    soundOn = on;
    soundBtn.classList.toggle("off", !on);
    soundBtn.setAttribute("aria-pressed", String(on));
    soundLabel.textContent = currentLang === "en" ? (on ? "SOUND ON" : "SOUND OFF") : (on ? "SOM ON" : "SOM OFF");
    if (!on){
      // OFF silencia de verdade: suspende o contexto, cortando até o
      // que já estava agendado; nenhum som novo é criado com soundOn falso
      introSoundPending = false;
      if (audioCtx && audioCtx.state === "running" && audioCtx.suspend){
        var suspended = audioCtx.suspend();
        if (suspended && suspended.catch) suspended.catch(function(){});
      }
      return;
    }
    // ON volta a tocar na hora: retoma (ou cria) dentro do próprio clique
    interacted = true;
    var ctx = ensureAudio();
    if (ctx){ silentUnlock(ctx); resumeAudio(ctx); }
    sfx.ok();
  }
  soundBtn.addEventListener("click", function(){ setSound(!soundOn); });

  document.querySelectorAll("a, button").forEach(function(el){
    el.addEventListener("mouseenter", function(){ sfx.hover(); });
    el.addEventListener("click", function(){
      if (el === soundBtn || el.hasAttribute("data-cmd") ||
          el.id === "langPt" || el.id === "langEn") return;
      sfx.click();
    });
  });
  // caixas da stack e cards de contato não são links/botões: mouseenter toca
  // uma vez por entrada em cada caixa, sem repetir ao mover o mouse dentro
  // dela, com o mesmo sfx.hover do restante do site (sem som próprio)
  document.querySelectorAll(".stack-box").forEach(function(box){
    box.addEventListener("mouseenter", function(){ sfx.hover(); });
  });
  document.querySelectorAll(".contact-card").forEach(function(card){
    card.addEventListener("mouseenter", function(){ sfx.hover(); });
  });

  /* ============ ABERTURA ============
     Nome, linha e percentual discreto; ao fechar 100%, as colunas se
     recolhem em cascata revelando a home. Sem opção de pular. */
  var pre = document.getElementById("preloader");
  var loadPct = document.getElementById("loadPct");
  var finished = false;

  function finishIntro(){
    if (finished) return;
    finished = true;
    if (loadPct) loadPct.textContent = "100%";
    document.body.classList.remove("locked");
    document.body.classList.add("loaded");
    pre.classList.add("done");
    tryIntroSound();
    setTimeout(function(){ if (pre.parentNode) pre.parentNode.removeChild(pre); }, 1750);
    setTimeout(function(){ document.body.classList.add("settled"); }, 1600);
  }

  if (reduced){
    finishIntro();
  } else {
    document.body.classList.add("locked");
    var start = null, DURATION = 2100;
    function step(ts){
      if (finished) return;
      if (!start) start = ts;
      var p = Math.min(1, (ts - start) / DURATION);
      var eased = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      if (loadPct) loadPct.textContent = Math.round(eased * 100) + "%";
      if (p < 1) requestAnimationFrame(step);
      else setTimeout(finishIntro, 380); // segura o 100% um instante
    }
    requestAnimationFrame(step);
    setTimeout(finishIntro, 5000); // segurança: nunca trava a página
  }

  /* ============ REVEAL AO ROLAR (com fallbacks: nunca fica invisível) ============ */
  var revealEls = document.querySelectorAll(".reveal");
  function revealAll(){
    revealEls.forEach(function(el){ el.classList.add("in"); });
  }
  function revealVisible(){
    var vh = window.innerHeight || document.documentElement.clientHeight;
    revealEls.forEach(function(el){
      if (el.classList.contains("in")) return;
      var r = el.getBoundingClientRect();
      if (r.top < vh * 1.05 && r.bottom > 0) el.classList.add("in");
    });
  }
  if (reduced || !("IntersectionObserver" in window)){
    revealAll();
  } else {
    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(en){
        if (en.isIntersecting){ en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { threshold: 0.08, rootMargin: "0px 0px 12% 0px" });
    revealEls.forEach(function(el){ io.observe(el); });
    // backup caso o observer falhe/atrase (captura de página inteira, salto por âncora)
    window.addEventListener("scroll", revealVisible, { passive: true });
    window.addEventListener("resize", revealVisible);
    window.addEventListener("load", revealVisible);
    revealVisible();
    // fallback temporizado: passado esse tempo, tudo é exibido de qualquer forma
    setTimeout(revealAll, 3600);
  }
  window.addEventListener("beforeprint", revealAll);
  if (!reduced && "IntersectionObserver" in window){
    var sectionIo = new IntersectionObserver(function(entries){
      entries.forEach(function(en){
        if (en.isIntersecting){
          sectionIo.unobserve(en.target);
          if (soundOn) sfx.section();
        }
      });
    }, { threshold: 0.22 });
    document.querySelectorAll("main section").forEach(function(sec){ sectionIo.observe(sec); });
  }

  /* ============ MARQUEE (duplica p/ loop) ============ */
  var track = document.getElementById("marqueeTrack");
  track.innerHTML += track.innerHTML;

  /* ============ PARALLAX LEVE DA FOTO ============
     O listener fica na janela inteira, não só no .hero: o hero tem a
     largura limitada do .wrap, então à direita da foto o cursor saía
     dele e o efeito parava de acompanhar. Na janela, acompanha em
     qualquer ponto, inclusive nas margens ao lado da foto. */
  var photo = document.getElementById("photoFrame");
  if (!reduced && finePointer && photo){
    var photoTick = false;
    window.addEventListener("mousemove", function(ev){
      if (photoTick) return;
      photoTick = true;
      var cx = ev.clientX, cy = ev.clientY;
      requestAnimationFrame(function(){
        photoTick = false;
        var x = (cx / window.innerWidth - .5) * 14;
        var y = (cy / window.innerHeight - .5) * 10;
        photo.style.transform = "translate(" + x + "px," + y + "px)";
      });
    }, { passive: true });
    document.documentElement.addEventListener("mouseleave", function(){
      photo.style.transform = "";
    });
  }

  /* ============ TILT + GLOW NOS PROJETOS ============ */
  if (!reduced && finePointer){
    document.querySelectorAll(".project").forEach(function(card){
      card.addEventListener("mousemove", function(ev){
        var r = card.getBoundingClientRect();
        var px = (ev.clientX - r.left) / r.width, py = (ev.clientY - r.top) / r.height;
        card.style.setProperty("--mx", (px * 100) + "%");
        card.style.setProperty("--my", (py * 100) + "%");
        card.style.transform = "perspective(900px) rotateX(" + ((.5 - py) * 3.2) + "deg) rotateY(" + ((px - .5) * 3.2) + "deg) translateY(-3px)";
      });
      card.addEventListener("mouseleave", function(){ card.style.transform = ""; });
    });
  }

  /* ============ BRILHO DO CURSOR NA STACK E NO CONTATO ============ */
  if (!reduced && finePointer){
    document.querySelectorAll(".stack-box, .contact-card").forEach(function(box){
      box.addEventListener("mousemove", function(ev){
        var r = box.getBoundingClientRect();
        box.style.setProperty("--mx", ((ev.clientX - r.left) / r.width * 100) + "%");
        box.style.setProperty("--my", ((ev.clientY - r.top) / r.height * 100) + "%");
      });
    });
  }

  /* ============ MÁQUINA DE ESCREVER ============ */
  var rolesByLang = {
    pt: ["Desenvolvedor de Software", "Aplicações Web", "Integrações com IA", "Automações"],
    en: ["Software Developer", "Web Applications", "AI Integrations", "Automations"]
  };
  var roleEl = document.getElementById("roleText");
  var roleTimer = null;
  function restartRoles(){
    if (!roleEl) return;
    clearTimeout(roleTimer);
    var roles = rolesByLang[currentLang];
    roleEl.textContent = roles[0];
    if (reduced) return;
    var ri = 0, ci = roles[0].length, deleting = true;
    function typeLoop(){
      var word = roles[ri];
      if (deleting){
        ci--; roleEl.textContent = word.slice(0, ci);
        if (ci === 0){ deleting = false; ri = (ri + 1) % roles.length; roleTimer = setTimeout(typeLoop, 380); return; }
        roleTimer = setTimeout(typeLoop, 32);
      } else {
        word = roles[ri]; ci++; roleEl.textContent = word.slice(0, ci);
        if (ci === word.length){ deleting = true; roleTimer = setTimeout(typeLoop, 2600); return; }
        roleTimer = setTimeout(typeLoop, 66);
      }
    }
    roleTimer = setTimeout(typeLoop, 3200);
  }
  restartRoles();

  /* ============ IDIOMA PT / EN ============ */
  var EN = {
    "Sobre":"About","Projetos":"Projects","Trajetória":"Journey","Contato":"Contact",
    "SOM ON":"SOUND ON","SOM OFF":"SOUND OFF",
    "> Olá, mundo. Eu sou":"> Hello, world. I am",
    "Desenvolvedor de Software":"Software Developer",
    "Formado em":"I am a",
    "Ciência da Computação":"Computer Science graduate",
    ", construo":". I build",
    "aplicações web":"web applications",
    "integrações com IA":"AI integrations",
    "automações":"automations",
    "Ver projetos":"View projects","Currículo (PDF)":"Resume (PDF)",
    "Online · Aberto a oportunidades":"Online · Open to opportunities",
    "ROLE":"SCROLL",
    "Sou desenvolvedor de software e, ao longo de":"I am a software developer and, over",
    "quatro anos de programação":"four years of programming",
    ", desenvolvi":", I have developed",
    "soluções de software":"software solutions",
    "que vão de":"ranging from complete",
    "completas a":"to",
    "integrações com Inteligência Artificial":"Artificial Intelligence integrations",
    "e":"and",
    "que simplificam rotinas e processos. Meu trabalho atravessa o ciclo inteiro, da ideia e da arquitetura ao banco de dados, à interface e aos testes.":
      "that simplify routines and processes. My work spans the whole cycle, from the idea and the architecture to the database, the interface and testing.",
    "Atuei como":"I worked as an",
    "estagiário de TI no iluMinas":"IT intern at iluMinas",
    ", o laboratório de inovação do":", the innovation lab of",
    "(Tribunal Regional Federal da 6ª Região), de julho de 2025 a dezembro de 2026. Lá participei das etapas de criação e desenvolvimento, testes, gestão e manutenção de sites, além de trabalhar com ferramentas de Inteligência Artificial e bibliotecas de prompts para apoiar as equipes do setor jurídico.":
      "(Federal Regional Court of the 6th Region), from July 2025 to December 2026. There I took part in the creation and development stages, testing, website management and maintenance, and worked with Artificial Intelligence tools and prompt libraries to support legal teams.",
    "Busco":"I am looking for",
    "oportunidades de nível júnior na área de TI":"junior level opportunities in IT",
    ". Estou em":". I am based in",
    ", com disponibilidade para trabalho":", available for",
    "presencial ou híbrido":"on site or hybrid work",
    "na cidade e":"locally and",
    "remoto para todo o Brasil":"remote work across Brazil and internationally",
    "Formação":"Education","Ciência da Computação, 2026":"Computer Science, 2026",
    "Experiência anterior":"Previous experience","Estágio de TI no iluMinas, TRF6":"IT internship at iluMinas, TRF6",
    "Foco":"Focus","Aplicações web, IA e automações":"Web applications, AI and automations",
    "Inglês":"English","Intermediário":"Intermediate",
    "Local":"Location","Belo Horizonte, MG ou remoto":"Belo Horizonte, Brazil, or remote worldwide",
    "Projetos reais do meu GitHub. Clique em um card para ver o código, os commits e a evolução de cada um.":
      "Real projects from my GitHub. Click a card to see the code, the commits and how each one evolved.",
    "Sistema Kanban":"Kanban System",
    "Quadro online para organizar tarefas pessoais em colunas como A Fazer, Em Andamento e Concluído, com quadros personalizáveis, cadastro e login, e arrastar e soltar para mover cada tarefa.":
      "An online board for organizing personal tasks into columns such as To Do, In Progress and Done, with customizable boards, sign up and login, and drag and drop to move each task.",
    "Plataforma de Cursos":"Course Platform",
    "Plataforma para estudar online com aulas em vídeo, catálogo de cursos, comentários por aula e acompanhamento de progresso, com pontos, insígnias e ranking para manter a motivação.":
      "A platform for studying online with video lessons, a course catalog, comments on each lesson and progress tracking, with points, badges and a ranking to keep learners motivated.",
    "Loja Virtual":"Online Store",
    "Loja online com cadastro e login, catálogo de produtos administrável, carrinho com total atualizado em tempo real e finalização de pedidos com opções de pagamento simuladas.":
      "An online store with sign up and login, a manageable product catalog, a cart with a real time total and checkout with simulated payment options for completing orders.",
    "Agenda":"Scheduler",
    "Agenda para criar, editar e visualizar compromissos e eventos, com calendário integrado, busca e filtros por data ou tipo e lembretes simulados para não perder nenhum compromisso.":
      "A scheduler for creating, editing and viewing appointments and events, with an integrated calendar, search and filters by date or type, and simulated reminders so nothing is missed.",
    "Plataforma para publicar e ler conteúdos, com criação, edição e exclusão de postagens, formatação básica e navegação organizada entre os artigos para leitores e administradores.":
      "A platform for publishing and reading content, with post creation, editing and deletion, basic formatting and organized navigation between articles for readers and administrators.",
    "Linguagens":"Languages","Ferramentas":"Tools",
    "2023":"2023","Início da graduação":"Started my degree",
    "Iniciei a graduação em Ciência da Computação e passei a transformar estudo em prática, com projetos desde os primeiros períodos.":
      "I began my Computer Science degree and started turning study into practice, building projects from the very first terms.",
    "Durante a graduação":"During the degree","Projetos e cursos":"Projects and courses",
    "Construí sistemas, interfaces web e automações, e complementei a formação com certificações como Google Cloud e Cisco, além de cursos de Python, Java e JavaScript.":
      "I built systems, web interfaces and automations, and complemented my studies with certifications such as Google Cloud and Cisco, as well as Python, Java and JavaScript courses.",
    "Julho de 2025 a dezembro de 2026":"July 2025 to December 2026",
    "Estágio de TI no iluMinas":"IT internship at iluMinas",
    "Atuei no laboratório de inovação do TRF6, participando das etapas de criação e desenvolvimento, testes, gestão e manutenção de sites, além de trabalhar com ferramentas de Inteligência Artificial e bibliotecas de prompts para apoiar as equipes do setor jurídico.":
      "I worked at the TRF6 innovation lab, taking part in the creation and development stages, testing, website management and maintenance, and working with Artificial Intelligence tools and prompt libraries to support legal teams.",
    "Conclusão da graduação":"Degree completed",
    "Fechei o ciclo iniciado em 2023 com a base que a graduação me deu em algoritmos, estruturas de dados, sistemas e Inteligência Artificial, e com a prática de transformar esse conhecimento em projetos reais. É dessa combinação de fundamento e mão na massa que parto para construir produtos que as pessoas usam de verdade.":
      "I closed the cycle that began in 2023 with the foundation my degree gave me in algorithms, data structures, systems and Artificial Intelligence, and with the practice of turning that knowledge into real projects. It is from that combination of fundamentals and practical building that I set out to create products people actually use.",
    "Uma pequena parte interativa do portfólio. Digite um comando e explore meu perfil pelo teclado.":
      "A small interactive part of the portfolio. Type a command and explore my profile from the keyboard.",
    "Atalhos:":"Shortcuts:","Ajuda":"Help","Limpar":"Clear",
    "Vamos":"Let us","construir":"build","algo?":"something?",
    "Estou em":"I am based in",
    "Belo Horizonte, MG":"Belo Horizonte",
    ", e aberto a oportunidades de nível júnior na área de TI. Aceito trabalho presencial ou híbrido em BH e remoto para todo o Brasil.":
      ", Brazil, and open to junior level opportunities in IT. I accept on site or hybrid work in Belo Horizonte and remote work across Brazil and internationally.",
    "Copiar e-mail":"Copy email","Abrir e-mail":"Open email","Copiado ✓":"Copied ✓",
    "Ver perfil":"View profile","Conectar":"Connect",
    "Currículo":"Resume","Baixar PDF":"Download PDF",
    "HTML, CSS e JavaScript, com sons sintetizados no navegador":
      "HTML, CSS and JavaScript, with sounds synthesized in the browser",
    "Voltar ao topo ↑":"Back to top ↑"
  };
  var langPtBtn = document.getElementById("langPt");
  var langEnBtn = document.getElementById("langEn");
  function applyLang(lang){
    currentLang = lang;
    var en = lang === "en";
    document.documentElement.lang = en ? "en" : "pt-BR";
    document.title = en ? "Leonardo Vieira · Software Developer" : "Leonardo Vieira · Desenvolvedor de Software";
    var meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", en
      ? "Leonardo Vieira, software developer and Computer Science graduate. Web applications, AI integrations and automations. Previous experience as an IT intern at iluMinas, the TRF6 innovation lab. Belo Horizonte, Brazil, or remote across Brazil and internationally."
      : "Leonardo Vieira, desenvolvedor de software formado em Ciência da Computação. Aplicações web, integrações com IA e automações. Experiência anterior como estagiário de TI no iluMinas, laboratório de inovação do TRF6. Belo Horizonte ou remoto.");
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function(node){
        var t = node.parentNode && node.parentNode.tagName;
        if (t === "SCRIPT" || t === "STYLE") return NodeFilter.FILTER_REJECT;
        if (node.parentNode && node.parentNode.closest && node.parentNode.closest("#termOut")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function(node){
      if (node.__pt === undefined) node.__pt = node.nodeValue;
      if (!en){ node.nodeValue = node.__pt; return; }
      var raw = node.__pt, key = raw.trim();
      if (key && EN[key] !== undefined){
        node.nodeValue = raw.replace(key, EN[key]);
      } else {
        node.nodeValue = raw;
      }
    });
    document.querySelectorAll(".resume-link").forEach(function(a){
      a.setAttribute("href", en ? "assets/curriculos/Resume-Leonardo-Vieira.pdf" : "assets/curriculos/Curriculo-Leonardo-Vieira.pdf");
      a.setAttribute("download", en ? "Resume-Leonardo-Vieira.pdf" : "Curriculo-Leonardo-Vieira.pdf");
    });
    var ti = document.getElementById("termInput");
    if (ti){ ti.placeholder = en ? "Type 'help'" : "Digite 'ajuda'";
             ti.setAttribute("aria-label", en ? "Terminal command" : "Comando do terminal"); }
    var nav = document.querySelector(".nav-links");
    if (nav) nav.setAttribute("aria-label", en ? "Sections" : "Seções");
    var img = document.querySelector(".photo-frame img");
    if (img) img.alt = en ? "Photo of Leonardo Vieira" : "Foto de Leonardo Vieira";
    soundBtn.title = en ? "Toggle navigation sounds" : "Ligar/desligar sons de navegação";
    soundLabel.textContent = en ? (soundOn ? "SOUND ON" : "SOUND OFF") : (soundOn ? "SOM ON" : "SOM OFF");
    langPtBtn.classList.toggle("active", !en);
    langEnBtn.classList.toggle("active", en);
    langPtBtn.setAttribute("aria-pressed", String(!en));
    langEnBtn.setAttribute("aria-pressed", String(en));
    restartRoles();
    if (typeof termOut !== "undefined" && termOut && termOut.children.length){
      termOut.innerHTML = "";
      printWelcome();
    }
    sfx.lang();
    showToast(en ? "> Language: English" : "> Idioma: Português");
  }
  langPtBtn.addEventListener("click", function(){ if (currentLang !== "pt") applyLang("pt"); });
  langEnBtn.addEventListener("click", function(){ if (currentLang !== "en") applyLang("en"); });

  /* ============ COPIAR E-MAIL ============ */
  var toast = document.getElementById("toast"), toastTimer;
  function showToast(msg, ms){
    toast.textContent = msg; toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toast.classList.remove("show"); }, ms || 2600);
  }
  var copyBtn = document.getElementById("copyEmail");
  function fallbackCopy(text){
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0"; ta.style.left = "0";
    ta.style.width = "2em"; ta.style.height = "2em";
    ta.style.padding = "0"; ta.style.border = "none";
    ta.style.outline = "none"; ta.style.boxShadow = "none";
    ta.style.background = "transparent"; ta.style.opacity = "0.01";
    document.body.appendChild(ta);
    var ok = false;
    try {
      ta.focus({ preventScroll: true });
      ta.select();
      ta.setSelectionRange(0, text.length);
      ok = document.execCommand("copy");
    } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
  copyBtn.addEventListener("click", function(){
    var email = "contatoleovieirad@gmail.com";
    var en = currentLang === "en";
    function done(){
      copyBtn.textContent = en ? "Copied \u2713" : "Copiado \u2713";
      copyBtn.classList.remove("failed"); copyBtn.classList.add("done");
      sfx.ok();
      showToast((en ? "> Email copied: " : "> E-mail copiado: ") + email);
      setTimeout(function(){
        copyBtn.textContent = currentLang === "en" ? "Copy email" : "Copiar e-mail";
        copyBtn.classList.remove("done");
      }, 2400);
    }
    function failed(){
      copyBtn.textContent = en ? "Copy failed" : "Não copiou";
      copyBtn.classList.remove("done"); copyBtn.classList.add("failed");
      sfx.error();
      showToast(en
        ? "> Could not copy automatically. Email: " + email
        : "> Não consegui copiar automaticamente. E-mail: " + email, 5200);
      setTimeout(function(){
        copyBtn.textContent = currentLang === "en" ? "Copy email" : "Copiar e-mail";
        copyBtn.classList.remove("failed");
      }, 3200);
    }
    function tryFallback(){ if (fallbackCopy(email)) done(); else failed(); }
    if (navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(email).then(done, tryFallback);
    } else {
      tryFallback();
    }
  });

  document.getElementById("year").textContent = new Date().getFullYear();

  /* ============ TERMINAL ============ */
  var termOut = document.getElementById("termOut");
  var termInput = document.getElementById("termInput");
  function print(html){
    var p = document.createElement("p");
    p.className = "line"; p.innerHTML = html;
    termOut.appendChild(p);
    termOut.scrollTop = termOut.scrollHeight;
  }
  function printCmd(cmd){
    print('<span class="prompt">leonardo@portfolio:~$</span> <span class="cmd"></span>');
    termOut.lastChild.querySelector(".cmd").textContent = cmd;
  }
  function L(pt, en){ return currentLang === "en" ? en : pt; }
  function printWelcome(){
    print(L("VIEIRA_OS v2.0, terminal do portfólio.", "VIEIRA_OS v2.0, portfolio terminal."));
    print(L("Digite <b>ajuda</b> para listar os comandos.", "Type <b>help</b> to list the commands."));
  }
  var commands = {
    ajuda: function(){
      print(L("Comandos disponíveis:", "Available commands:"));
      print(L("  <b>sobre</b> · <b>projetos</b> · <b>stack</b> · <b>trajetoria</b> · <b>contato</b>",
              "  <b>about</b> · <b>projects</b> · <b>stack</b> · <b>journey</b> · <b>contact</b>"));
      print(L("  <b>github</b> · <b>linkedin</b> · <b>curriculo</b> · <b>email</b>",
              "  <b>github</b> · <b>linkedin</b> · <b>resume</b> · <b>email</b>"));
      print(L("  <b>som on</b> ou <b>som off</b> · <b>data</b> · <b>limpar</b>",
              "  <b>sound on</b> or <b>sound off</b> · <b>date</b> · <b>clear</b>"));
    },
    sobre: function(){
      print(L("Leonardo Vieira, desenvolvedor de software formado em Ciência da Computação em 2026.",
              "Leonardo Vieira, software developer and Computer Science graduate, class of 2026."));
      print(L("Experiência anterior: estagiário de TI no iluMinas, laboratório de inovação do TRF6, de julho de 2025 a dezembro de 2026, com criação e desenvolvimento, testes, gestão e manutenção de sites, ferramentas de IA e bibliotecas de prompts para apoiar as equipes do setor jurídico.",
              "Previous experience: IT intern at iluMinas, the TRF6 innovation lab, from July 2025 to December 2026, working on creation and development, testing, website management and maintenance, AI tools and prompt libraries to support legal teams."));
      print(L("Belo Horizonte, MG. Busco oportunidades de nível júnior na área de TI, com disponibilidade para trabalho presencial ou híbrido em BH e remoto para todo o Brasil.",
              "Based in Belo Horizonte, Brazil. I am looking for junior level opportunities in IT, available for on site or hybrid work locally and remote work across Brazil and internationally."));
    },
    projetos: function(){
      print('01 · <a href="https://github.com/leovieirad/Projeto-Kanban" target="_blank" rel="noopener">' + L("Sistema Kanban", "Kanban System") + '</a>: ' + L("quadro de tarefas em colunas, com quadros personalizáveis, login e arrastar e soltar", "task board with columns, customizable boards, login and drag and drop"));
      print('02 · <a href="https://github.com/leovieirad/Projeto-PlataformaCursos-Django" target="_blank" rel="noopener">' + L("Plataforma de Cursos", "Course Platform") + '</a>: ' + L("aulas em vídeo, comentários, progresso, pontos, insígnias e ranking", "video lessons, comments, progress, points, badges and ranking"));
      print('03 · <a href="https://github.com/leovieirad/Projeto-E-commerce-Django" target="_blank" rel="noopener">' + L("Loja Virtual", "Online Store") + '</a>: ' + L("catálogo de produtos, carrinho em tempo real e finalização de pedidos", "product catalog, real time cart and checkout"));
      print('04 · <a href="https://github.com/leovieirad/Projeto-Agenda-Django" target="_blank" rel="noopener">' + L("Agenda", "Scheduler") + '</a>: ' + L("compromissos e eventos com calendário, busca, filtros e lembretes", "appointments and events with calendar, search, filters and reminders"));
      print('05 · <a href="https://github.com/leovieirad/Projeto-Blog-Django" target="_blank" rel="noopener">Blog</a>: ' + L("criação, edição e exclusão de postagens, com navegação entre artigos", "post creation, editing and deletion, with navigation between articles"));
    },
    stack: function(){
      print(L("Linguagens: Python, Java, JavaScript, TypeScript e SQL.",
              "Languages: Python, Java, JavaScript, TypeScript and SQL."));
      print("Web: Django, React, Node.js, HTML, CSS, Bootstrap.");
      print(L("Ferramentas: Selenium, Git, Docker e WordPress.", "Tools: Selenium, Git, Docker and WordPress."));
    },
    trajetoria: function(){
      print(L("2023: início da graduação em Ciência da Computação.",
              "2023: started my Computer Science degree."));
      print(L("Durante a graduação: projetos, certificações como Google Cloud e Cisco e cursos de Python, Java e JavaScript.",
              "During the degree: projects, certifications such as Google Cloud and Cisco, and Python, Java and JavaScript courses."));
      print(L("Julho de 2025 a dezembro de 2026: estágio de TI no iluMinas, laboratório de inovação do TRF6, com criação e desenvolvimento, testes, gestão e manutenção de sites, ferramentas de IA e bibliotecas de prompts para apoiar as equipes do setor jurídico.",
              "July 2025 to December 2026: IT internship at iluMinas, the TRF6 innovation lab, working on creation and development, testing, website management and maintenance, AI tools and prompt libraries to support legal teams."));
      print(L("2026: conclusão da graduação, fechando o ciclo iniciado em 2023.", "2026: degree completed, closing the cycle that began in 2023."));
    },
    contato: function(){
      print('E-mail: <a href="mailto:contatoleovieirad@gmail.com">contatoleovieirad@gmail.com</a>');
      print('GitHub: <a href="https://github.com/leovieirad" target="_blank" rel="noopener">github.com/leovieirad</a>');
      print('LinkedIn: <a href="https://www.linkedin.com/in/leovieirads/" target="_blank" rel="noopener">linkedin.com/in/leovieirads</a>');
      print(L('Currículo: <a href="assets/curriculos/Curriculo-Leonardo-Vieira.pdf" download>Curriculo-Leonardo-Vieira.pdf</a>',
              'Resume: <a href="assets/curriculos/Resume-Leonardo-Vieira.pdf" download>Resume-Leonardo-Vieira.pdf</a>'));
      print(L("Belo Horizonte, MG, aberto a oportunidades de nível júnior na área de TI: presencial ou híbrido em BH e remoto para todo o Brasil.",
              "Based in Belo Horizonte, Brazil, open to junior level opportunities in IT: on site or hybrid locally and remote across Brazil and internationally."));
    },
    github: function(){
      print('GitHub: <a href="https://github.com/leovieirad" target="_blank" rel="noopener">github.com/leovieirad</a>');
    },
    linkedin: function(){
      print('LinkedIn: <a href="https://www.linkedin.com/in/leovieirads/" target="_blank" rel="noopener">linkedin.com/in/leovieirads</a>');
    },
    curriculo: function(){
      print(L('Currículo em PDF: <a href="assets/curriculos/Curriculo-Leonardo-Vieira.pdf" download>Curriculo-Leonardo-Vieira.pdf</a>',
              'Resume PDF: <a href="assets/curriculos/Resume-Leonardo-Vieira.pdf" download>Resume-Leonardo-Vieira.pdf</a>'));
    },
    email: function(){
      print('E-mail: <a href="mailto:contatoleovieirad@gmail.com">contatoleovieirad@gmail.com</a>');
    },
    data: function(){ print(new Date().toLocaleString(currentLang === "en" ? "en-US" : "pt-BR")); },
    limpar: function(){ termOut.innerHTML = ""; },
    ola: function(){ print(L("Olá! Digite <b>ajuda</b> para ver o que eu sei fazer.",
                              "Hello! Type <b>help</b> to see what I can do.")); },
    sudo: function(){ print(L("Permissão negada. Este portfólio já é seu para explorar :)",
                               "Permission denied. This portfolio is already yours to explore :)")); }
  };
  commands.help = commands.ajuda;
  commands.about = commands.sobre;
  commands.projects = commands.projetos;
  commands.journey = commands.trajetoria;
  commands.contact = commands.contato;
  commands.resume = commands.curriculo;
  commands.date = commands.data;
  commands.clear = commands.limpar;
  commands.cls = commands.limpar;
  commands.hello = commands.ola;
  commands["olá"] = commands.ola;
  commands["trajetória"] = commands.trajetoria;
  commands["currículo"] = commands.curriculo;

  function runCommand(raw){
    var cmd = raw.trim().toLowerCase();
    if (!cmd) return;
    printCmd(raw.trim());
    if (cmd === "som on" || cmd === "sound on"){ setSound(true); print(L("Sons de navegação ligados.", "Navigation sounds on.")); return; }
    if (cmd === "som off" || cmd === "sound off"){ setSound(false); print(L("Sons de navegação desligados.", "Navigation sounds off.")); return; }
    if (commands[cmd]){ sfx.term(); commands[cmd](); }
    else { sfx.error();
           print(L("Comando não reconhecido: <b></b>. Digite <b>ajuda</b>.",
                   "Unknown command: <b></b>. Type <b>help</b>."));
           termOut.lastChild.querySelector("b").textContent = cmd; }
  }
  document.getElementById("termForm").addEventListener("submit", function(ev){
    ev.preventDefault();
    runCommand(termInput.value);
    termInput.value = "";
  });
  document.querySelectorAll("[data-cmd]").forEach(function(btn){
    btn.addEventListener("click", function(){
      runCommand(btn.dataset.cmd);
      termInput.focus({ preventScroll: true });
    });
  });
  var lastKeySound = 0;
  termInput.addEventListener("keydown", function(ev){
    if (ev.key && ev.key.length === 1){
      var now = Date.now();
      if (now - lastKeySound > 70){ lastKeySound = now; sfx.key(); }
    }
  });
  printWelcome();
})();

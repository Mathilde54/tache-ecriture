/* game.js — Jeu de frappe (30s)
   - Score = nb de caracteres corrects
   - Erreurs = toute touche qui n’est pas le caractere attendu (y compris touches speciales)
   - Aucun caractere faux n’est affiche, on n’avance pas tant que la bonne touche n’est pas pressée
   - Focus force sur input (ouvre clavier mobile) au debut + a chaque nouveau mot
   - Tirage aleatoire:
       * jamais le meme mot 2x de suite
       * jamais singulier/pluriel a la suite (ex: point -> points interdit)
   - Score affiché:
       * caracteres corrects
       * caracteres totaux (uniquement touches "caractere", pas touches speciales)
       * CPM net (caracteres corrects / minute) avec 2 decimales
   - Classement:
       * 1er: CPM le plus élevé
       * si egalité CPM: moins d'erreurs d'abord
*/

/* ------------------ LISTE (100 mots, validée) ------------------ */
const WORDS = [
  "bonjour","salut","merci","cordial","client",
  "courrier","courriers","message","messages","contact",
  "contacts","objet","sujet","retour","envoi",
  "lecture","lire","relire","noter","note",
  "notes","plan","plans","point","points",
  "liste","listes","dossier","dossiers","fichier",
  "fichiers","document","documents","rapport","rapports",
  "lien","liens","page","pages","site",
  "projet","projets","guide","regle","regles",
  "outil","outils","service","support","demande",
  "besoin","preuve","valider","confirmer","modifier",
  "corriger","ajouter","retirer","envoyer","joindre",
  "signer","payer","lancer","fermer","ouvrir",
  "traiter","suivre","revoir","verifier","appeler",
  "rappeler","planifier","organiser","urgent","simple",
  "stable","rapide","utile","exact","complet",
  "final","total","budget","devis","facture",
  "achat","achats","vente","ventes","solde",
  "frais","marge","prix","date","jour",
  "jours","absent","manque","actif","statut"
];

const WORD_SET = new Set(WORDS);

/* ------------------ DOM ------------------ */
const zone = document.getElementById('zone-jeu');

const accueil = document.getElementById('accueil');
const accueilDemarrer = document.getElementById('accueil-demarrer');
const accueilScores = document.getElementById('accueil-scores');

const infosElt = document.getElementById('infos');
const scoreElt = document.getElementById('score');
const touchesElt = document.getElementById('touches');
const tempsElt = document.getElementById('temps');
const messageCentreElt = document.getElementById('message-centre');

const motWrapper = document.getElementById('mot-wrapper');
const motAffiche = document.getElementById('mot-affiche');
const typingInput = document.getElementById('typing-input');

const finContainer = document.getElementById('fin-container');
const finResultatElt = document.getElementById('fin-resultat');
const finMessageInfo = document.getElementById('fin-message-info');
const boutonEnregistrerScore = document.getElementById('enregistrer-score');
const boutonRecommencerFin = document.getElementById('recommencer-fin');
const boutonMenuFin = document.getElementById('menu-fin');
const scoresTbody = document.getElementById('scores-tbody');
const scoresContainer = document.getElementById('scores-container');

/* ------------------ ETAT JEU ------------------ */
const dureeJeu = 30;
let tempsRestant = dureeJeu;

let timerId = null;
let compteAReboursId = null;
let jeuActif = false;

let caracteresCorrects = 0;
let caracteresTotaux = 0; // uniquement frappes "caractere"
let nbTouches = 0;        // toutes les touches, y compris speciales
let erreurs = 0;

let motCourant = "";
let indexChar = 0;

let dernierMot = "";
let derniereRacine = "";

/* Chrono haute precision -> CPM decimales */
let startTimeMs = null;

/* ------------------ SCORES (localStorage) ------------------ */
let scores = [];
let indexDernierScore = -1;

function safeNumber(n, fallback = 0) {
  return (typeof n === 'number' && Number.isFinite(n)) ? n : fallback;
}

const scoresJson = localStorage.getItem('scoresJeu1');
if (scoresJson) {
  try {
    const parsed = JSON.parse(scoresJson) || [];
    scores = parsed.map(s => {
      const caracteres = safeNumber(s.caracteres, safeNumber(s.cibles, 0));
      const err = safeNumber(s.erreurs, 0);

      // si ancien score sans CPM: on approx sur 30s -> CPM = caracteres * 2
      const cpm = safeNumber(s.cpm, caracteres * 2);

      return {
        pseudo: s.pseudo || 'Anonyme',
        cpm,
        caracteres,
        erreurs: err
      };
    });
  } catch (e) {
    scores = [];
  }
}
let dernierPseudo = localStorage.getItem('dernierPseudo') || '';

/* ------------------ UI / CPM ------------------ */
function getTempsEcouleSec() {
  if (startTimeMs === null) return 0;
  return Math.max(0, (performance.now() - startTimeMs) / 1000);
}

function getCPMNet() {
  const ecoule = getTempsEcouleSec();
  if (ecoule <= 0) return 0;
  return (caracteresCorrects * 60) / ecoule;
}

function majStats() {
  const cpm = getCPMNet();
  scoreElt.textContent =
    'Caractères corrects : ' + caracteresCorrects +
    ' / Caractères totaux : ' + caracteresTotaux +
    ' / CPM : ' + cpm.toFixed(2);

  touchesElt.textContent =
    'Touches totales : ' + nbTouches +
    ' (Erreurs : ' + erreurs + ')';
}

function majTemps() {
  tempsElt.textContent = 'Temps restant : ' + tempsRestant + ' s';
}

/* Flash erreur (mot + contour ecran) */
let flashLock = false;
function flashErreur() {
  if (flashLock) return;
  flashLock = true;

  motWrapper.classList.add('flash-red');
  zone.classList.add('screen-flash');

  void motWrapper.offsetWidth;
  void zone.offsetWidth;

  setTimeout(() => {
    motWrapper.classList.remove('flash-red');
    zone.classList.remove('screen-flash');
    flashLock = false;
  }, 200);
}

/* ------------------ AUDIO (optionnel) ------------------ */
const audioCtx = (typeof window.AudioContext !== 'undefined') ? new window.AudioContext() : null;
function playTone(freq=440, time=0.06) {
  if (!audioCtx) return;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.value = 0.0001;
  o.connect(g);
  g.connect(audioCtx.destination);
  const now = audioCtx.currentTime;
  g.gain.exponentialRampToValueAtTime(0.10, now + 0.01);
  o.start(now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + time);
  o.stop(now + time + 0.02);
}
document.addEventListener('pointerdown', function unlockAudio() {
  audioCtx?.resume?.().catch(()=>{});
  document.removeEventListener('pointerdown', unlockAudio);
}, { once:true });

/* ------------------ TIRAGE MOTS ------------------ */
function racineMot(w) {
  if (w.endsWith('s')) {
    const base = w.slice(0, -1);
    if (WORD_SET.has(base)) return base;
  }
  return w;
}

function choisirMot() {
  if (WORDS.length === 0) return { mot: "vide", racine: "vide" };
  if (WORDS.length === 1) {
    const w = WORDS[0];
    return { mot: w, racine: racineMot(w) };
  }

  let essais = 0;
  while (essais < 2000) {
    const w = WORDS[Math.floor(Math.random() * WORDS.length)];
    const r = racineMot(w);
    if (w !== dernierMot && r !== derniereRacine) {
      dernierMot = w;
      derniereRacine = r;
      return { mot: w, racine: r };
    }
    essais++;
  }

  for (const w of WORDS) {
    const r = racineMot(w);
    if (w !== dernierMot) {
      dernierMot = w;
      derniereRacine = r;
      return { mot: w, racine: r };
    }
  }
  const w = WORDS[0];
  return { mot: w, racine: racineMot(w) };
}

function renderMot(mot) {
  motAffiche.innerHTML = '';
  for (let i = 0; i < mot.length; i++) {
    const sp = document.createElement('span');
    sp.className = 'char' + (i === 0 ? ' current' : '');
    sp.textContent = mot[i].toUpperCase();
    motAffiche.appendChild(sp);
  }
}

function setCurrentIndex(newIndex) {
  const chars = motAffiche.querySelectorAll('.char');
  chars.forEach((c, i) => c.classList.toggle('current', i === newIndex));
}

function marquerCorrect(index) {
  const chars = motAffiche.querySelectorAll('.char');
  if (chars[index]) chars[index].classList.add('correct');
}

function forceFocusInput() {
  typingInput.focus({ preventScroll:true });
  requestAnimationFrame(() => typingInput.focus({ preventScroll:true }));
}

function motSuivant() {
  const pick = choisirMot();
  motCourant = pick.mot;
  indexChar = 0;

  renderMot(motCourant);
  setCurrentIndex(0);

  typingInput.value = '';
  forceFocusInput();
}

/* ------------------ SAISIE ------------------ */
function traiterActionInvalide() {
  nbTouches++;
  erreurs++;
  majStats();
  playTone(220, 0.05);
  flashErreur();
}

function traiterCaractere(ch) {
  nbTouches++;
  caracteresTotaux++;

  const attendu = motCourant[indexChar] || "";
  const c = (ch || "").toLowerCase();
  const a = (attendu || "").toLowerCase();

  if (!a) {
    erreurs++;
    majStats();
    flashErreur();
    typingInput.value = '';
    forceFocusInput();
    return;
  }

  if (c === a) {
    caracteresCorrects++;
    majStats();
    playTone(880, 0.05);

    marquerCorrect(indexChar);
    indexChar++;

    if (indexChar >= motCourant.length) {
      motSuivant();
    } else {
      setCurrentIndex(indexChar);
      typingInput.value = '';
      forceFocusInput();
    }
  } else {
    erreurs++;
    majStats();
    playTone(220, 0.05);
    flashErreur();
    typingInput.value = '';
    forceFocusInput();
  }
}

/* Clavier physique */
typingInput.addEventListener('keydown', (e) => {
  if (!jeuActif) return;
  e.preventDefault();

  if (typeof e.key === 'string' && e.key.length === 1) {
    traiterCaractere(e.key);
  } else {
    traiterActionInvalide();
  }
});

/* Mobile: beforeinput */
typingInput.addEventListener('beforeinput', (e) => {
  if (!jeuActif) return;
  e.preventDefault();

  if (e.inputType && e.inputType.startsWith('insert')) {
    const data = (e.data || "");
    if (data.length === 0) {
      traiterActionInvalide();
      return;
    }
    for (const ch of data) {
      traiterCaractere(ch);
      if (!jeuActif) break;
    }
    return;
  }
  traiterActionInvalide();
});

zone.addEventListener('pointerdown', () => {
  if (!jeuActif) return;
  forceFocusInput();
});

/* ------------------ TIMER / PARTIE ------------------ */
function demarrerJeu() {
  jeuActif = true;
  startTimeMs = performance.now();

  motWrapper.style.display = 'block';
  motWrapper.setAttribute('aria-hidden','false');

  motSuivant();
  majStats();
  majTemps();

  timerId = setInterval(() => {
    tempsRestant--;
    if (tempsRestant <= 0) {
      tempsRestant = 0;
      majTemps();
      terminerJeu();
    } else {
      majTemps();
    }
  }, 1000);

  forceFocusInput();
}

function lancerNouvellePartie() {
  if (timerId !== null) { clearInterval(timerId); timerId = null; }
  if (compteAReboursId !== null) { clearInterval(compteAReboursId); compteAReboursId = null; }

  caracteresCorrects = 0;
  caracteresTotaux = 0;
  nbTouches = 0;
  erreurs = 0;

  tempsRestant = dureeJeu;
  jeuActif = false;

  startTimeMs = null;
  dernierMot = "";
  derniereRacine = "";

  majStats();
  majTemps();

  infosElt.style.display = 'block';
  finContainer.style.display = 'none';
  finContainer.setAttribute('aria-hidden','true');

  motWrapper.style.display = 'none';
  motWrapper.setAttribute('aria-hidden','true');

  messageCentreElt.style.display = 'block';
  let t = 3;
  messageCentreElt.textContent = 'Le jeu commence dans ' + t + '…';

  compteAReboursId = setInterval(() => {
    t--;
    if (t > 0) {
      messageCentreElt.textContent = 'Le jeu commence dans ' + t + '…';
    } else {
      clearInterval(compteAReboursId);
      compteAReboursId = null;
      messageCentreElt.style.display = 'none';
      demarrerJeu();
    }
  }, 1000);
}

function terminerJeu() {
  jeuActif = false;
  if (timerId !== null) { clearInterval(timerId); timerId = null; }

  motWrapper.style.display = 'none';
  motWrapper.setAttribute('aria-hidden','true');

  infosElt.style.display = 'none';
  finContainer.style.display = 'block';
  finContainer.setAttribute('aria-hidden','false');

  const cpmFinal = getCPMNet();
  const cpmFinalRounded = Number(cpmFinal.toFixed(2));

  finResultatElt.textContent =
    'Caractères corrects : ' + caracteresCorrects + '\n' +
    'Caractères totaux : ' + caracteresTotaux + '\n' +
    'CPM : ' + cpmFinalRounded.toFixed(2) + '\n' +
    'Touches totales : ' + nbTouches + '\n' +
    'Erreurs : ' + erreurs;

  finMessageInfo.textContent = '';
  boutonEnregistrerScore.style.display = 'inline-block';

  indexDernierScore = -1;
  rafraichirAffichageScoresAvecPerformanceCourante(cpmFinalRounded);

  boutonRecommencerFin.style.display = 'inline-block';
  boutonMenuFin.style.display = 'inline-block';

  const btnDemarrer = document.getElementById('demarrer-score');
  if (btnDemarrer) btnDemarrer.remove();

  typingInput.blur();
}

/* ------------------ CLASSEMENT ------------------ */
function trierScores(a) {
  a.sort((x, y) => {
    if (y.cpm !== x.cpm) return y.cpm - x.cpm;       // CPM desc
    if (x.erreurs !== y.erreurs) return x.erreurs - y.erreurs; // erreurs asc
    return y.caracteres - x.caracteres;             // petit tie-break
  });
}

function sauvegarderScores() {
  localStorage.setItem('scoresJeu1', JSON.stringify(scores));
}

function getClassementAvecCourantVirtuel(cpmFinalRounded) {
  const temp = scores.slice();
  const perfVirtuelle = {
    pseudo: '...',
    cpm: cpmFinalRounded,
    caracteres: caracteresCorrects,
    erreurs: erreurs
  };
  temp.push(perfVirtuelle);

  trierScores(temp);

  const index = temp.findIndex(s =>
    s.pseudo === '...' &&
    s.cpm === cpmFinalRounded &&
    s.caracteres === caracteresCorrects &&
    s.erreurs === erreurs
  );
  return { liste: temp, index, cpmFinalRounded };
}

function afficherListeScores(liste, indexPerf) {
  scoresTbody.innerHTML = '';
  if (liste.length === 0) return;

  for (let i = 0; i < liste.length; i++) {
    const s = liste[i];
    const tr = document.createElement('tr');

    const tdRang = document.createElement('td');
    const tdPseudo = document.createElement('td');
    const tdCpm = document.createElement('td');
    const tdCar = document.createElement('td');
    const tdErr = document.createElement('td');

    tdRang.textContent = i + 1;
    tdCpm.textContent = safeNumber(s.cpm, 0).toFixed(2);
    tdCar.textContent = safeNumber(s.caracteres, 0);
    tdErr.textContent = safeNumber(s.erreurs, 0);

    if (i === indexPerf && s.pseudo === '...') {
      tr.classList.add('ligne-dernier');

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'pseudo-input';
      input.placeholder = 'Pseudo';
      input.value = dernierPseudo;

      const btnValider = document.createElement('button');
      btnValider.textContent = 'Valider';
      btnValider.className = 'valider-btn';

      tdPseudo.appendChild(input);
      tdPseudo.appendChild(btnValider);

      btnValider.addEventListener('click', () => {
        const pseudo = input.value.trim() || 'Anonyme';
        validerEnregistrementScore(pseudo, s.cpm, s.caracteres, s.erreurs);
      });
    } else {
      tdPseudo.textContent = s.pseudo || 'Anonyme';
    }

    tr.appendChild(tdRang);
    tr.appendChild(tdPseudo);
    tr.appendChild(tdCpm);
    tr.appendChild(tdCar);
    tr.appendChild(tdErr);

    if (i === 0) tr.classList.add('ligne-meilleur');
    scoresTbody.appendChild(tr);
  }

  if (indexPerf >= 0) {
    const ligne = scoresTbody.children[indexPerf];
    if (ligne) {
      const offsetTop = ligne.offsetTop;
      scoresContainer.scrollTop = Math.max(0, offsetTop - scoresContainer.clientHeight / 2);
    }
  } else {
    scoresContainer.scrollTop = 0;
  }
}

function rafraichirAffichageScoresAvecPerformanceCourante(cpmFinalRounded) {
  const { liste, index } = getClassementAvecCourantVirtuel(cpmFinalRounded);
  indexDernierScore = index;
  afficherListeScores(liste, indexDernierScore);
}

function enregistrerScoreActuel() {
  // On recalcule au cas où, mais à l'écran de fin c'est stable.
  const cpmFinalRounded = Number(getCPMNet().toFixed(2));
  rafraichirAffichageScoresAvecPerformanceCourante(cpmFinalRounded);
  boutonEnregistrerScore.style.display = 'none';
}

function validerEnregistrementScore(pseudo, cpmPerf, caracteresPerf, erreursPerf) {
  const perf = { pseudo, cpm: safeNumber(cpmPerf, 0), caracteres: safeNumber(caracteresPerf, 0), erreurs: safeNumber(erreursPerf, 0) };

  // retire la ligne virtuelle
  scores = scores.filter(s => !(s.pseudo === '...' && s.cpm === perf.cpm && s.caracteres === perf.caracteres && s.erreurs === perf.erreurs));

  scores.push(perf);
  trierScores(scores);
  sauvegarderScores();

  dernierPseudo = pseudo;
  localStorage.setItem('dernierPseudo', dernierPseudo);

  const index = scores.findIndex(s =>
    s.pseudo === perf.pseudo &&
    s.cpm === perf.cpm &&
    s.caracteres === perf.caracteres &&
    s.erreurs === perf.erreurs
  );
  afficherListeScores(scores, index);

  finMessageInfo.textContent = '';
}

/* styles pseudo */
(function injectPseudoStyle(){
  const css = `
    .pseudo-input{
      width:120px;
      max-width:42vw;
      padding:8px 10px;
      border-radius:10px;
      border:1px solid rgba(255,255,255,0.10);
      background:rgba(0,0,0,0.22);
      color: var(--text);
      outline:none;
      margin-right:8px;
      font-family: var(--font-sans);
      font-size:12px;
    }
    .valider-btn{
      padding:8px 10px;
      border-radius:10px;
      border:1px solid rgba(255,255,255,0.10);
      background:linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02));
      color: var(--text);
      cursor:pointer;
      font-weight:700;
      font-size:12px;
    }
    .valider-btn:active{ transform: translateY(1px); }
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
})();

/* ------------------ MENU / BOUTONS ------------------ */
accueilDemarrer.addEventListener('click', () => {
  accueil.style.display = 'none';
  lancerNouvellePartie();
});

accueilScores.addEventListener('click', () => {
  accueil.style.display = 'none';
  infosElt.style.display = 'none';
  finContainer.style.display = 'block';
  finContainer.setAttribute('aria-hidden','false');
  messageCentreElt.style.display = 'none';
  motWrapper.style.display = 'none';

  finResultatElt.textContent = '';
  finMessageInfo.textContent = '';
  boutonEnregistrerScore.style.display = 'none';

  boutonRecommencerFin.style.display = 'none';
  boutonMenuFin.style.display = 'inline-block';

  if (!document.getElementById('demarrer-score')) {
    const btnDemarrer = document.createElement('button');
    btnDemarrer.id = 'demarrer-score';
    btnDemarrer.textContent = 'Démarrer';
    btnDemarrer.className = 'btn';
    finContainer.querySelector('#fin-boutons').prepend(btnDemarrer);

    btnDemarrer.addEventListener('click', () => {
      btnDemarrer.remove();
      boutonMenuFin.style.display = 'none';
      lancerNouvellePartie();
    });
  }

  trierScores(scores);
  afficherListeScores(scores, -1);
});

boutonRecommencerFin.addEventListener('click', lancerNouvellePartie);

function retourAccueil() {
  finContainer.style.display = 'none';
  finContainer.setAttribute('aria-hidden','true');
  accueil.style.display = 'flex';
  infosElt.style.display = 'none';
  messageCentreElt.style.display = 'block';
  motWrapper.style.display = 'none';
  typingInput.blur();
}
boutonMenuFin.addEventListener('click', retourAccueil);

boutonEnregistrerScore.addEventListener('click', enregistrerScoreActuel);

/* Init */
trierScores(scores);
afficherListeScores(scores, -1);
majStats();
majTemps();

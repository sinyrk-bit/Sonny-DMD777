const socket = io();
let state = null;
let lastNoticeId = null;

const q = s => document.querySelector(s);
const suitLabel = { sword:'Sword', map:'Map', key:'Key', chest:'Chest', cannon:'Cannon', anchor:'Anchor', hook:'Hook', oracle:'Oracle', kraken:'Kraken', mermaid:'Mermaid' };
const artPath = suit => '/assets/cards/' + suit + '.png';

function miniCard(card) {
  return `<div class="mini" title="${suitLabel[card.suit]} ${card.value}" style="background-image:url(${artPath(card.suit)})">${card.value}</div>`;
}

function cardHTML(card, extra = '') {
  return `
    <div class="card" data-cardid="${card.id}" ${extra}>
      <img class="cardBgImg" src="${artPath(card.suit)}" alt="${suitLabel[card.suit]}">
      <div class="cardOverlay">
        <div class="cardTop"><span class="cardSuit">${suitLabel[card.suit]}</span><span class="cardValue">${card.value}</span></div>
        <div class="cardBottom">${suitLabel[card.suit]}</div>
      </div>
    </div>`;
}

function traitCardHTML(trait, action = '') {
  if (!trait) return '';
  return `
    <div class="traitCard" ${action}>
      <img class="traitImg" src="${trait.image}" alt="${trait.name}">
      <div class="traitMeta">
        <div class="traitName">${trait.name}</div>
        <div class="traitSuit">${trait.suit ? (suitLabel[trait.suit] || trait.suit) : 'Special'}</div>
        <div class="traitDesc">${trait.description}</div>
      </div>
    </div>`;
}

function setInvite(id) {
  const url = window.location.origin + '/?room=' + id;
  q('#inviteBox').innerHTML = `Einladungslink: <a href="${url}" target="_blank">${url}</a>`;
}

function showToast(text) {
  if (!text) return;
  const el = q('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 4200);
}

function renderDiscard() {
  q('#discardCount').textContent = state.discardCount;
}

function renderPlayers() {
  const me = state.players.find(p => p.id === state.you);
  const others = state.players.filter(p => p.id !== state.you);

  q('#opponents').innerHTML = others.map(p => {
    const topCards = Object.values(p.bankTop || {}).filter(Boolean).map(c => miniCard(c)).join('');
    return `
      <div class="playerCard ${p.index === state.turn && state.state === 'live' ? 'active' : ''}">
        <div class="playerTop">
          <img class="avatar" src="${p.avatar}">
          <div>
            <div class="name">${p.index === state.turn && state.state === 'live' ? '👉 ' : ''}${p.name}</div>
            <div class="small">${p.connected ? 'Online' : 'Offline'}</div>
          </div>
          <div class="score">${p.score}</div>
        </div>
        ${p.trait ? `
        <div class="trait inlineTrait">
          <img src="${p.trait.image}" class="traitThumb" alt="${p.trait.name}">
          <div><b>${p.trait.name}</b><br>${p.trait.description}</div>
        </div>` : '<div class="trait">Noch kein Trait</div>'}
        <div class="bankPreview">${topCards}</div>
      </div>`;
  }).join('');

  if (!me) {
    q('#mePanel').innerHTML = '<div class="small">Du bist noch keinem Raum beigetreten.</div>';
    return;
  }

  const stacks = Object.entries(me.bank)
    .filter(([, cards]) => cards && cards.length)
    .map(([suit, cards]) => `<div class="bankStack"><h4>${suitLabel[suit]} × ${cards.length}</h4><div class="stackCards">${cards.map(miniCard).join('')}</div></div>`)
    .join('');

  q('#mePanel').innerHTML = `
    <div class="meHeader">
      <img class="avatar" src="${me.avatar}">
      <div>
        <div class="meName">${me.index === state.turn && state.state === 'live' ? '👉 ' : ''}${me.name}</div>
        <div class="small">Deine Bank • ${me.bankTotalCards} Karten</div>
      </div>
      <div class="meScore">${me.score} Punkte</div>
    </div>
    ${me.trait ? `
    <div class="trait meTrait inlineTrait"><img src="${me.trait.image}" class="traitThumb" alt="${me.trait.name}"><div><b>${me.trait.name}</b><br>${me.trait.description}</div></div>` : ''}
    <div class="myBanks">${stacks || '<div class="notice">Noch keine gebankten Karten.</div>'}</div>`;
}

function renderChoices() {
  let pendingText = 'Ziehe Karten, aber buste nicht.';
  q('#peekBox').textContent = 'Oracle Peek: -';
  q('#choices').innerHTML = '';

  const p = state.pending;
  if (!p) {
    if (state.forcedAddsRemaining > 0) pendingText = `Kraken aktiv: noch ${state.forcedAddsRemaining} zusätzliche Karte(n).`;
    q('#pendingInfo').innerHTML = pendingText;
    return;
  }

  if ((state.oraclePeek && state.oraclePeek.length) || (p?.type === 'oraclePeek' && p.peek?.length)) {
    const peekCards = state.oraclePeek?.length ? state.oraclePeek : p.peek;
    q('#peekBox').textContent = 'Oracle Peek: ' + peekCards.map(c => `${suitLabel[c.suit]} ${c.value}`).join(' • ');
    pendingText = 'Oracle aktiv: Ziehen oder banken.';
  }
  if (p.type === 'kraken') pendingText = `Kraken aktiv: noch ${p.remaining} zusätzliche Karte(n) in die Play Area bringen.`;
  if (p.type === 'mapChoice') {
    pendingText = 'Map: Wähle 1 Karte aus dem Ablagestapel.';
    q('#choices').innerHTML = `<div class="choiceTitle">Map-Auswahl</div><div class="choiceGrid">${(p.options || []).map(c => cardHTML(c, `data-action="map" data-card="${c.id}"`)).join('')}</div>`;
  }
  if (p.type === 'hookChoice') {
    pendingText = `Hook: Wähle ${p.picksLeft} Top-Karte(n) aus deiner Bank.`;
    q('#choices').innerHTML = `<div class="choiceTitle">Hook-Auswahl</div><div class="choiceGrid">${(p.options || []).map(c => cardHTML(c, `data-action="hook" data-suit="${c.suit}"`)).join('')}</div>`;
  }
  if (p.type === 'cannonChoice') {
    pendingText = p.selfOnly ? 'Misfire: Wähle 1 Top-Karte aus deiner eigenen Bank.' : 'Cannon: Wähle 1 gegnerische Top-Karte.';
    q('#choices').innerHTML = `<div class="choiceTitle">Cannon-Ziel</div><div class="choiceGrid">${(p.options || []).map(o => cardHTML(o.card, `data-action="cannon" data-owner="${o.ownerId}" data-suit="${o.suit}"`)).join('')}</div>`;
  }
  if (p.type === 'swordChoice') {
    pendingText = 'Sword: Wähle 1 gegnerische Top-Karte zum Stehlen.';
    q('#choices').innerHTML = `<div class="choiceTitle">Sword-Ziel</div><div class="choiceGrid">${(p.options || []).map(o => cardHTML(o.card, `data-action="sword" data-owner="${o.ownerId}" data-suit="${o.suit}"`)).join('')}</div>`;
  }
  if (p.type === 'mermaidChoice') {
    pendingText = 'Mermaid: Wähle 1 Karte in der Play Area zum erneuten Aktivieren.';
    q('#choices').innerHTML = `<div class="choiceTitle">Mermaid-Wahl</div><div class="choiceGrid">${(p.options || []).map(c => cardHTML(c, `data-action="mermaid" data-card="${c.id}"`)).join('')}</div>`;
  }
  if (p.type === 'plundererChoice') {
    pendingText = `Plunderer: Wähle einen Gegner für ${p.bonusCount} Bonuskarte(n).`;
    q('#choices').innerHTML = `<div class="choiceTitle">Plunderer-Ziel</div><div class="simpleChoiceList">${(p.options || []).map(o => `<button class="choiceBtn" data-action="plunderer" data-player="${o.id}"><img class="avatar smallAvatar" src="${o.avatar}"> ${o.name}</button>`).join('')}</div>`;
  }

  q('#pendingInfo').innerHTML = pendingText;
}

function renderTraitOverlay() {
  q('#traitGrid').innerHTML = state.players.map(p => `
    <div class="traitPlayerPanel">
      <div class="playerTop"><img class="avatar" src="${p.avatar}"><div><div class="name">${p.name}</div><div class="small">${p.score} Punkte</div></div></div>
      ${p.trait ? traitCardHTML(p.trait) : '<div class="notice">Noch kein Trait gewählt.</div>'}
    </div>`).join('');
}

function renderTraitPick() {
  const choices = state.traitChoices || [];
  q('#pickTraitOverlay').classList.toggle('show', state.state === 'trait_select' && choices.length > 0);
  q('#traitPickGrid').innerHTML = choices.map(t => traitCardHTML(t, `data-action="choose-trait" data-trait="${t.id}"`)).join('');
}

function renderDavyPick() {
  const isOpen = state.pending?.type === 'davyTargetChoice';
  q('#davyOverlay').classList.toggle('show', !!isOpen);
  q('#davyList').innerHTML = isOpen ? state.pending.options.map(p => `<button class="choiceBtn" data-action="davy" data-player="${p.id}"><img class="avatar smallAvatar" src="${p.avatar}"> ${p.name}</button>`).join('') : '';
}

function render() {
  if (!state) return;
  q('#roomId').textContent = state.id || '-';
  q('#status').textContent = state.state === 'lobby' ? 'Lobby' : state.state === 'trait_select' ? 'Traits wählen' : state.state === 'live' ? 'Läuft' : 'Beendet';
  q('#deckCount').textContent = state.deckCount;
  q('#rulesetLabel').textContent = state.settings?.ruleset === 'mermaid' ? 'Mermaid' : 'Original';
  q('#traitPoolLabel').textContent = state.settings?.traitPool === 'official' ? 'Offiziell' : state.settings?.traitPool === 'custom' ? 'Varianten' : 'Gemischt';
  renderDiscard();
  if (state.id) setInvite(state.id);

  q('#rulesetSelect').value = state.settings?.ruleset || 'classic';
  q('#traitPoolSelect').value = state.settings?.traitPool || 'merged';

  renderPlayers();
  q('#playArea').innerHTML = state.playArea.map(c => cardHTML(c)).join('');
  q('#chat').innerHTML = state.chat.map(m => `<p class="chatMsg"><b>${m.name}:</b> ${m.text}</p>`).join('');
  q('#log').innerHTML = state.log.map(m => `<p class="logMsg">${m}</p>`).join('');
  q('#chat').scrollTop = q('#chat').scrollHeight;
  q('#log').scrollTop = q('#log').scrollHeight;
  renderChoices();
  renderTraitOverlay();
  renderTraitPick();
  renderDavyPick();

  const me = state.players.find(p => p.id === state.you);
  if (me) q('#name').value = me.name;

  const isHost = state.hostSocketId === state.you;
  const current = state.players[state.turn];
  const isMyTurn = current && current.id === state.you;
  q('#startBtn').disabled = !(isHost && state.state === 'lobby' && state.players.length >= 2);
  q('#drawBtn').disabled = !(isMyTurn && state.state === 'live' && (!state.pending || ['oraclePeek', 'kraken'].includes(state.pending.type)));
  q('#bankBtn').disabled = !(isMyTurn && state.state === 'live' && state.playArea.length > 0 && (!state.pending || !state.pending.required) && (state.forcedAddsRemaining || 0) === 0);
  q('#rulesetSelect').disabled = !(isHost && state.state === 'lobby');
  q('#traitPoolSelect').disabled = !(isHost && state.state === 'lobby');

  const latestNotice = state.notifications?.[state.notifications.length - 1];
  if (latestNotice && latestNotice.id !== lastNoticeId) {
    lastNoticeId = latestNotice.id;
    showToast(latestNotice.text);
  }

  q('#winScreen').classList.toggle('show', state.state === 'ended' && !!state.winner);
  if (state.state === 'ended' && state.winner) {
    q('#winnerName').textContent = state.winner.name;
    q('#winnerScore').textContent = state.winner.score;
    q('#rank').innerHTML = state.winnerTable.map((r, i) => `<div class="rankRow"><span>#${i + 1} ${r.name}</span><b>${r.score} Punkte</b></div>`).join('');
  }
}

function getName() { return q('#name').value.trim() || 'Pirate'; }

q('#createBtn').onclick = () => socket.emit('createRoom', { name: getName() });
q('#joinBtn').onclick = () => socket.emit('joinRoom', { roomId: q('#roomCode').value.trim().toUpperCase(), name: getName() });
q('#renameBtn').onclick = () => socket.emit('renamePlayer', { name: getName() });
q('#startBtn').onclick = () => socket.emit('startGame');
q('#drawBtn').onclick = () => { q('#sDraw').play().catch(() => {}); socket.emit('drawCard'); };
q('#bankBtn').onclick = () => { q('#sBank').play().catch(() => {}); socket.emit('bankCards'); };
q('#sendChatBtn').onclick = () => {
  const text = q('#chatInput').value.trim();
  if (!text) return;
  socket.emit('chat', { text });
  q('#chatInput').value = '';
};
q('#showTraitsBtn').onclick = () => q('#traitOverlay').classList.add('show');
q('#closeTraitOverlay').onclick = () => q('#traitOverlay').classList.remove('show');
q('#closeTraitOverlayBottom').onclick = () => q('#traitOverlay').classList.remove('show');
q('#rulesetSelect').onchange = () => socket.emit('updateSettings', { ruleset: q('#rulesetSelect').value, traitPool: q('#traitPoolSelect').value });
q('#traitPoolSelect').onchange = () => socket.emit('updateSettings', { ruleset: q('#rulesetSelect').value, traitPool: q('#traitPoolSelect').value });
q('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') q('#sendChatBtn').click(); });
q('#name').addEventListener('keydown', e => { if (e.key === 'Enter') q('#renameBtn').click(); });

document.addEventListener('click', e => {
  const node = e.target.closest('[data-action]');
  if (!node) return;
  const action = node.dataset.action;
  if (action === 'map') socket.emit('chooseMap', { cardId: node.dataset.card });
  if (action === 'hook') socket.emit('chooseHook', { suit: node.dataset.suit });
  if (action === 'cannon') socket.emit('chooseCannon', { ownerId: node.dataset.owner, suit: node.dataset.suit });
  if (action === 'sword') socket.emit('chooseSword', { ownerId: node.dataset.owner, suit: node.dataset.suit });
  if (action === 'mermaid') socket.emit('chooseMermaid', { cardId: node.dataset.card });
  if (action === 'plunderer') socket.emit('choosePlunderer', { playerId: node.dataset.player });
  if (action === 'choose-trait') socket.emit('chooseTrait', { traitId: node.dataset.trait });
  if (action === 'davy') socket.emit('chooseDavyTarget', { playerId: node.dataset.player });
});

socket.on('state', s => { state = s; render(); });
socket.on('errorMessage', msg => alert(msg));

const params = new URLSearchParams(location.search);
const roomFromUrl = params.get('room');
if (roomFromUrl) q('#roomCode').value = roomFromUrl.toUpperCase();

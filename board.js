// =====================================================================
// 餐廳大富翁：board.js
// 負責：棋盤畫面、棋子移動動畫、操作按鈕、點格子看資料、事件彈窗、超時檢查
// （用到 app.js 裡的 sb、state、toast、errorText）
// =====================================================================
const GROUP_COLORS = {
  
1: '#8d5524', 2: '#5dade2', 3: '#ec7fb6', 4: '#f39c12',
  
5: '#e74c3c', 6: '#f1c40f', 7: '#27ae60', 8: '#1f3a93',
};
const KIND_LABEL = {
  
go: '起點', restaurant: '餐廳', fastfood: '速食店', utility: '公用事業', tax: '稅金',
  
fate: '命運', chance: '機會', jail: '停業整頓', goto_jail: '衛生局稽查', food_fair: '美食展',
};
const POPUP_TYPES = ['card', 'buy', 'auction_start', 'auction_won', 'bankrupt', 'game_over', 'jail', 'debt', 'build'];
const Game = {
  
board: [],          // 40 格資料
  
cells: [],          // 40 個格子的 DOM
  
animPos: {},        // 動畫中的棋子位置 { playerId: position }
  
lastEventId: null,  // 已經看過的最新事件
  
popupQueue: [],
  
lastTimeoutCall: 0,
  
bidDraft: null,
};
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const nameOf = (id) => (state.players.find((p) => p.id === id) || {}).nickname || '銀行';
const myPlayer = () => state.players.find((p) => p.id === state.playerId);
const ownershipAt = (pos) => state.ownerships.find((o) => o.position === pos);
function el(tag, cls, text) {
  
const e = document.createElement(tag);
  
if (cls) e.className = cls;
  
if (text !== undefined && text !== null) e.textContent = text;
  
return e;
}
function button(text, onClick, cls) {
  
const b = el('button', 'btn ' + (cls || ''), text);
  
b.addEventListener('click', onClick);
  
return b;
}
// 呼叫資料庫函式，錯誤就跳提示
async function act(fn, args) {
  
const { error } = await sb.rpc(fn, Object.assign({ p_room_id: state.roomId }, args || {}));
  
if (error) toast(errorText(error));
  
refresh();  // 不等即時通知，自己先更新畫面
  
refreshEvents();
  
return !error;
}
// ---------- 棋盤 ----------
function gridPos(i) {
  
if (i <= 10) return { row: 11, col: 11 - i };
  
if (i <= 20) return { row: 11 - (i - 10), col: 1 };
  
if (i <= 30) return { row: 1, col: 1 + (i - 20) };
  
return { row: 1 + (i - 30), col: 11 };
}
async function loadBoard() {
  
if (Game.board.length) return;
  
const { data, error } = await sb.from('board_squares').select('*').order('position');
  
if (error) throw error;
  
Game.board = data;
  
buildBoard();
}
function buildBoard() {
  
const boardEl = document.getElementById('board');
  
Game.cells = Game.board.map((sq) => {
    
const c = el('div', 'cell' + ([0, 10, 20, 30].includes(sq.position) ? ' corner' : ''));
    
const g = gridPos(sq.position);
    
c.style.gridRow = g.row;
    
c.style.gridColumn = g.col;
    
if (sq.color_group) {
      
const strip = el('div', 'strip');
      
strip.style.background = GROUP_COLORS[sq.color_group];
      
c.append(strip);
    
}
    
c.append(el('div', 'cell-emoji', sq.emoji || ''));
    
c.append(el('div', 'cell-name', sq.name));
    
c.append(el('div', 'cell-branches'));
    
c.append(el('div', 'cell-tokens'));
    
c.addEventListener('click', () => openSquare(sq.position));
    
boardEl.append(c);
    
return c;
  
});
}
// ---------- 整體畫面 ----------
function renderGame() {
  
if (!state.room || !Game.board.length) return;
  
document.getElementById('game-code').textContent = state.room.code;
  
renderCells();
  
renderPlayersBar();
  
renderCenter();
  
renderClock();
  
if (document.getElementById('sheet').classList.contains('show')) openSquare(Game.sheetPos);
}
function renderCells() {
  
Game.board.forEach((sq, i) => {
    
const c = Game.cells[i];
    
const o = ownershipAt(sq.position);
    
const owner = o && state.players.find((p) => p.id === o.owner_id);
    
c.style.boxShadow = owner ? `inset 0 0 0 3px ${owner.color}` : '';
    
c.classList.toggle('mortgaged', !!(o && o.is_mortgaged));
    
const br = c.querySelector('.cell-branches');
    
br.textContent = !o || !o.branches ? '' : o.branches === 5 ? '⭐' : '•'.repeat(o.branches);
  
});
  
renderTokens();
}
function renderTokens() {
  
Game.cells.forEach((c) => (c.querySelector('.cell-tokens').innerHTML = ''));
  
state.players.filter((p) => !p.is_bankrupt).forEach((p) => {
    
const pos = Game.animPos[p.id] ?? p.position;
    
const t = el('span', 'tok', p.token);
    
t.style.borderColor = p.color;
    
if (p.id === state.room.turn_player_id) t.classList.add('active');
    
Game.cells[pos].querySelector('.cell-tokens').append(t);
  
});
}
// 棋子一格一格走（距離太遠或往回走就直接跳）
function animateTokens() {
  
let moved = false;
  
state.players.forEach((p) => {
    
const cur = Game.animPos[p.id];
    
if (cur === undefined) { Game.animPos[p.id] = p.position; return; }
    
if (cur === p.position) return;
    
const dist = (p.position - cur + 40) % 40;
    
Game.animPos[p.id] = dist > 0 && dist <= 12 ? (cur + 1) % 40 : p.position;
    
moved = true;
  
});
  
if (moved && Game.cells.length) renderTokens();
}
setInterval(animateTokens, 160);
function renderPlayersBar() {
  
const bar = document.getElementById('players-bar');
  
bar.innerHTML = '';
  
const isHost = state.room.host_player_id === state.playerId;
  
state.players.forEach((p) => {
    
const chip = el('div', 'pchip');
    
if (p.id === state.room.turn_player_id) chip.classList.add('turn');
    
if (p.is_bankrupt) chip.classList.add('dead');
    
const tok = el('span', 'token small', p.token);
    
tok.style.color = p.color;
    
const info = el('div', 'pinfo');
    
const nm = el('div', 'pname2', p.nickname + (p.id === state.playerId ? '（你）' : ''));
    
const flags = [];
    
if (p.is_bankrupt) flags.push('💀 破產');
    
if (p.jail_turns > 0) flags.push('🚧');
    
if (p.pardon_cards > 0) flags.push('🎫×' + p.pardon_cards);
    
if (p.is_auto) flags.push('🤖 託管');
    
if (!isOnline(p)) flags.push('離線');
    
if (p.final_rank && state.room.status === 'finished') flags.unshift('第 ' + p.final_rank + ' 名');
    
const money = el('div', 'pmoney', p.is_bankrupt ? '' : '$' + fmt(p.money));
    
info.append(nm, el('div', 'pflags', flags.join(' ')));
    
chip.append(tok, info, money);
    
// 房主可以把離線超過 3 分鐘的人設成託管
    
if (isHost && state.room.status === 'playing' && !p.is_auto && !p.is_bankrupt
        
&& Date.now() - new Date(p.last_seen).getTime() > 180000) {
      
chip.append(button('託管', async (e) => {
        
e.stopPropagation();
        
if (confirm(`要把 ${p.nickname} 設成託管嗎？系統會自動幫他行動，他回來就會取消。`)) act('set_auto', { p_player_id: p.id });
      
}, 'small'));
    
}
    
bar.append(chip);
  
});
}
function secondsLeft(ts) {
  
if (!ts) return null;
  
return Math.ceil((new Date(ts).getTime() - Date.now()) / 1000);
}
function renderClock() {
  
const r = state.room;
  
const parts = [];
  
if (r.status === 'playing') {
    
const left = secondsLeft(r.turn_deadline);
    
if (left !== null) parts.push('⏱ ' + Math.max(0, left) + ' 秒');
    
const lim = r.settings && r.settings.time_limit_minutes;
    
if (lim && r.started_at) {
      
const rest = Math.max(0, Math.floor((new Date(r.started_at).getTime() + lim * 60000 - Date.now()) / 1000));
      
parts.push('剩 ' + Math.floor(rest / 60) + ':' + String(rest % 60).padStart(2, '0'));
    
}
  
}
  
document.getElementById('game-clock').textContent = parts.join('　');
}
// ---------- 中間的操作區 ----------
function renderCenter() {
  
const box = document.getElementById('board-center');
  
const r = state.room;
  
const me = myPlayer();
  
const myTurn = r.turn_player_id === state.playerId;
  
const turnName = nameOf(r.turn_player_id);
  
const pending = r.pending || {};
  
// 拍賣出價時不要整個重畫，免得輸入框被清掉
  
const keepBid = r.turn_phase === 'auction' && box.dataset.phase === 'auction' && document.activeElement && document.activeElement.id === 'bid-input';
  
if (keepBid) { renderAuctionInfo(); return; }
  
box.dataset.phase = r.turn_phase || r.status;
  
box.innerHTML = '';
  
if (r.status === 'finished') {
    
box.append(el('div', 'center-title', '🎉 遊戲結束'));
    
const ranks = [...state.players].sort((a, b) => (a.final_rank || 99) - (b.final_rank || 99));
    
const ol = el('ol', 'rank-list');
    
ranks.forEach((p) => ol.append(el('li', '', `${p.token} ${p.nickname}`)));
    
box.append(ol, button('回首頁', backToHome, 'primary'));
    
return;
  
}
  
const dice = r.dice ? `🎲 ${r.dice[0]} + ${r.dice[1]}` : '';
  
box.append(el('div', 'center-title', myTurn ? '輪到你了！' : `輪到 ${turnName}`));
  
if (dice) box.append(el('div', 'dice', dice));
  
if (r.turn_phase === 'roll') {
    
if (myTurn) {
      
if (me.jail_turns > 0) {
        
box.append(el('div', 'center-text', `你在停業整頓（第 ${me.jail_turns} 回合）。擲出相同點數就能出來。`));
        
box.append(button('擲骰子', () => act('roll_dice'), 'primary'));
        
box.append(button('付 1,000 元出來', () => act('pay_jail_fine')));
        
if (me.pardon_cards > 0) box.append(button(`用特赦券（${me.pardon_cards} 張）`, () => act('use_pardon_card')));
      
} else {
        
box.append(button('擲骰子', () => act('roll_dice'), 'primary big'));
        
box.append(el('div', 'hint', '點你的餐廳可以蓋分店或抵押'));
      
}
    
} else {
      
box.append(el('div', 'center-text', `等 ${turnName} 擲骰…`));
    
}
  
} else if (r.turn_phase === 'buy') {
    
const sq = Game.board[pending.buy.position];
    
box.append(el('div', 'center-text', `${sq.emoji} ${sq.name}　售價 $${fmt(sq.price)}`));
    
if (myTurn) {
      
const b = button(`買下（$${fmt(sq.price)}）`, () => act('buy_property'), 'primary');
      
if (me.money < sq.price) { b.disabled = true; b.textContent = '錢不夠買'; }
      
box.append(b, button('不買', () => act('decline_property')));
    
} else {
      
box.append(el('div', 'center-text muted', `${turnName} 正在考慮要不要買…`));
    
}
  
} else if (r.turn_phase === 'end') {
    
if (myTurn) {
      
box.append(button('結束回合', () => act('end_turn'), 'primary'));
      
box.append(el('div', 'hint', '結束前可以點你的餐廳蓋分店、抵押或贖回'));
    
} else {
      
box.append(el('div', 'center-text muted', `${turnName} 準備結束回合…`));
    
}
  
} else if (r.turn_phase === 'debt') {
    
const d = pending.debt;
    
if (myTurn) {
      
box.append(el('div', 'center-text warn', `你要付 $${fmt(d.amount)} ${d.reason || ''}，現金只有 $${fmt(me.money)}`));
      
box.append(el('div', 'hint', '點你的餐廳：拆分店、抵押，或拿出來拍賣。錢夠了會自動付款。'));
      
box.append(button('宣告破產', () => {
        
if (confirm('確定要宣告破產嗎？')) act('declare_bankruptcy');
      
}, 'danger'));
    
} else {
      
box.append(el('div', 'center-text warn', `${turnName} 要付 $${fmt(d.amount)}，現金不夠，正在想辦法…`));
    
}
  
} else if (r.turn_phase === 'auction') {
    
box.append(el('div', 'auction-info', ''));
    
renderAuctionInfo();
    
const a = pending.auction;
    
if (a.seller_id !== state.playerId && me && !me.is_bankrupt) {
      
const row = el('div', 'row bid-row');
      
const input = el('input');
      
input.id = 'bid-input';
      
input.type = 'number';
      
input.inputMode = 'numeric';
      
input.placeholder = '出價金額';
      
row.append(input, button('出價', () => bid(parseInt(input.value, 10)), 'primary'));
      
const quick = el('div', 'quick-bids');
      
[10, 100, 500].forEach((n) => quick.append(button('+' + n, () => bid((state.room.pending.auction.high_bid || 0) + n), 'small')));
      
box.append(row, quick);
    
} else if (a.seller_id === state.playerId) {
      
box.append(el('div', 'hint', '等其他人出價…'));
    
}
  
}
}
function renderAuctionInfo() {
  
const info = document.querySelector('#board-center .auction-info');
  
const a = state.room.pending && state.room.pending.auction;
  
if (!info || !a) return;
  
const sq = Game.board[a.position];
  
const o = ownershipAt(a.position);
  
const extra = o ? (o.branches === 5 ? '（含旗艦店）' : o.branches ? `（含 ${o.branches} 間分店）` : '') + (o.is_mortgaged ? '（抵押中）' : '') : '';
  
const left = Math.max(0, secondsLeft(a.ends_at));
  
info.innerHTML = '';
  
info.append(
    
el('div', 'center-text', `🔨 ${nameOf(a.seller_id)} 拍賣 ${sq.emoji} ${sq.name}${extra}`),
    
el('div', 'center-text big-num', a.high_bidder ? `$${fmt(a.high_bid)}（${nameOf(a.high_bidder)}）` : '還沒有人出價'),
    
el('div', 'center-text muted', `剩 ${left} 秒`),
  
);
}
async function bid(amount) {
  
if (!amount || amount <= 0) return toast('請輸入出價金額');
  
if (await act('place_bid', { p_amount: amount })) {
    
const input = document.getElementById('bid-input');
    
if (input) { input.value = ''; input.blur(); }
  
}
}
// ---------- 點格子：看資料、管理自己的店 ----------
function openSquare(pos) {
  
Game.sheetPos = pos;
  
const sq = Game.board[pos];
  
const o = ownershipAt(pos);
  
const body = document.getElementById('sheet-body');
  
body.innerHTML = '';
  
const head = el('div', 'sheet-head');
  
if (sq.color_group) head.style.borderTopColor = GROUP_COLORS[sq.color_group];
  
head.append(el('div', 'sheet-emoji', sq.emoji), el('div', 'sheet-title', sq.name));
  
body.append(head, el('div', 'muted center-text', KIND_LABEL[sq.kind]));
  
const info = el('div', 'sheet-info');
  
const line = (k, v) => { const d = el('div', 'kv'); d.append(el('span', '', k), el('b', '', v)); info.append(d); };
  
if (sq.price) line('售價', '$' + fmt(sq.price));
  
if (sq.kind === 'restaurant') {
    
const labels = ['無分店', '1 間分店', '2 間分店', '3 間分店', '4 間分店', '旗艦店'];
    
sq.rents.forEach((v, i) => line('餐費・' + labels[i], '$' + fmt(v)));
    
line('（整區都是自己的、沒分店）', '$' + fmt(sq.rents[0] * 2));
    
line('每間分店', '$' + fmt(sq.branch_cost));
  
} else if (sq.kind === 'fastfood') {
    
sq.rents.forEach((v, i) => line(`擁有 ${i + 1} 間`, '$' + fmt(v)));
  
} else if (sq.kind === 'utility') {
    
line('擁有 1 間', '骰子點數 × ' + sq.rents[0]);
    
line('2 間都有', '骰子點數 × ' + sq.rents[1]);
  
} else if (sq.kind === 'tax') {
    
line('要繳', '$' + fmt(sq.tax_amount));
  
}
  
if (sq.price) {
    
line('抵押可拿', '$' + fmt(sq.price / 2));
    
line('擁有者', o ? nameOf(o.owner_id) : '沒有人');
    
if (o && o.branches) line('分店', o.branches === 5 ? '旗艦店' : o.branches + ' 間');
    
if (o && o.is_mortgaged) line('狀態', '抵押中');
  
}
  
body.append(info);
  
// 自己的店、自己的回合：管理按鈕
  
const r = state.room;
  
const mine = o && o.owner_id === state.playerId;
  
const myTurn = r.status === 'playing' && r.turn_player_id === state.playerId;
  
if (mine && myTurn) {
    
const ph = r.turn_phase;
    
const actions = el('div', 'sheet-actions');
    
const doAct = (fn, args) => async () => { await act(fn, Object.assign({ p_position: pos }, args)); };
    
const groupAll = Game.board.filter((x) => x.color_group && x.color_group === sq.color_group)
      
.every((x) => { const ox = ownershipAt(x.position); return ox && ox.owner_id === state.playerId; });
    
if (sq.kind === 'restaurant' && groupAll && ['roll', 'end'].includes(ph) && o.branches < 5) {
      
actions.append(button(o.branches === 4 ? `升級旗艦店（$${fmt(sq.branch_cost)}）` : `開分店（$${fmt(sq.branch_cost)}）`, doAct('build_branch'), 'primary'));
    
}
    
if (o.branches > 0 && ['roll', 'end', 'debt'].includes(ph)) {
      
actions.append(button(`拆${o.branches === 5 ? '旗艦店' : '分店'}（拿回 $${fmt(sq.branch_cost / 2)}）`, doAct('sell_branch')));
    
}
    
if (!o.is_mortgaged && ['roll', 'end', 'debt'].includes(ph)) {
      
actions.append(button(`抵押（拿 $${fmt(sq.price / 2)}）`, doAct('mortgage_property')));
    
}
    
if (o.is_mortgaged && ['roll', 'end'].includes(ph)) {
      
actions.append(button(`贖回（付 $${fmt(Math.ceil(sq.price / 2 * 1.1))}）`, doAct('unmortgage_property')));
    
}
    
if (ph === 'debt') {
      
actions.append(button('拿出來拍賣', async () => { if (await act('start_auction', { p_position: pos })) closeSheet(); }, 'danger'));
    
}
    
if (actions.children.length) body.append(actions);
  
}
  
body.append(button('關閉', closeSheet, 'ghost'));
  
document.getElementById('sheet').classList.add('show');
}
function closeSheet() {
  
document.getElementById('sheet').classList.remove('show');
}
document.getElementById('sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
// ---------- 事件彈窗 ----------
function handleNewEvents(events) {
  
// events：由舊到新
  
if (Game.lastEventId === null) {
    
Game.lastEventId = events.length ? events[events.length - 1].id : 0;
    
return;
  
}
  
const fresh = events.filter((e) => e.id > Game.lastEventId);
  
if (!fresh.length) return;
  
Game.lastEventId = fresh[fresh.length - 1].id;
  
fresh.filter((e) => POPUP_TYPES.includes(e.type)).forEach((e) => Game.popupQueue.push(e));
  
Game.popupQueue = Game.popupQueue.slice(-3);
  
if (!Game.popupShowing) nextPopup();
}
function nextPopup() {
  
const e = Game.popupQueue.shift();
  
const pop = document.getElementById('popup');
  
if (!e) { pop.classList.remove('show'); Game.popupShowing = false; return; }
  
Game.popupShowing = true;
  
const icons = { card: '🃏', buy: '🏪', auction_start: '🔨', auction_won: '🔨', bankrupt: '💸', game_over: '🏆', jail: '🚧', debt: '😱', build: '🏗️' };
  
const body = document.getElementById('popup-body');
  
body.innerHTML = '';
  
body.append(el('div', 'popup-icon', icons[e.type] || '📣'), el('div', 'popup-text', e.message));
  
pop.classList.add('show');
  
clearTimeout(Game.popupTimer);
  
Game.popupTimer = setTimeout(nextPopup, e.type === 'game_over' ? 6000 : 2600);
}
document.getElementById('popup').addEventListener('click', () => { clearTimeout(Game.popupTimer); nextPopup(); });
// ---------- 每秒：更新倒數、檢查超時 ----------
setInterval(() => {
  
if (!state.room || state.room.status !== 'playing') return;
  
renderClock();
  
if (state.room.turn_phase === 'auction') renderAuctionInfo();
  
const r = state.room;
  
const overdue = r.turn_deadline && Date.now() > new Date(r.turn_deadline).getTime() + 1000;
  
const lim = r.settings && r.settings.time_limit_minutes;
  
const timeUp = lim && r.started_at && Date.now() > new Date(r.started_at).getTime() + lim * 60000;
  
if ((overdue || timeUp) && Date.now() - Game.lastTimeoutCall > 3000) {
    
Game.lastTimeoutCall = Date.now();
    
sb.rpc('check_timeout', { p_room_id: state.roomId });
  
}
}, 1000);

// =====================================================================
// 餐旅大亨：board.js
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
const DICE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const Game = {
  
board: [],          // 40 格資料
  
cells: [],          // 40 個格子的 DOM
  
animPos: {},        // 動畫中的棋子位置 { playerId: position }
  
lastEventId: null,  // 已經看過的最新事件
  
queue: [],          // 等著播放的事件
  
busy: false,        // 正在播放事件動畫
  
tokenTarget: {},    // 播放中棋子要走到的位置
  
recent: [],         // 棋盤中間顯示的最近結果
  
lastRoller: null,
  
acting: false,      // 按了按鈕、等伺服器回應中
  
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
  
if (Game.acting) return false;
  
Game.acting = true;
  
document.querySelectorAll('#board-center button, #sheet-body button').forEach((b) => (b.disabled = true));
  
const { error } = await sb.rpc(fn, Object.assign({ p_room_id: state.roomId }, args || {}));
  
Game.acting = false;
  
if (error) document.querySelectorAll('#board-center button, #sheet-body button').forEach((b) => (b.disabled = false));
  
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
    
c.append(el('div', 'cell-tokens'));
    
c.addEventListener('click', () => openSquare(sq.position));
    
boardEl.append(c);
    
return c;
  
});
  
// 分店／旗艦店的標記：放在格子內側那一圈（棋盤中間區的邊上），比較大、比較明顯
  
Game.badges = {};
  
Game.board.forEach((sq) => {
    
if (sq.kind !== 'restaurant') return;
    
const g = gridPos(sq.position);
    
const b = el('div', 'branch-badge');
    
const i = sq.position;
    
if (i < 10) { b.style.gridRow = 10; b.style.gridColumn = g.col; b.classList.add('side-bottom'); }
    
else if (i < 20) { b.style.gridRow = g.row; b.style.gridColumn = 2; b.classList.add('side-left'); }
    
else if (i < 30) { b.style.gridRow = 2; b.style.gridColumn = g.col; b.classList.add('side-top'); }
    
else { b.style.gridRow = g.row; b.style.gridColumn = 10; b.classList.add('side-right'); }
    
boardEl.append(b);
    
Game.badges[sq.position] = b;
  
});
}
// ---------- 整體畫面 ----------
function renderGame() {
  
if (!state.room || !Game.board.length) return;
  
document.getElementById('game-code').textContent = state.room.code;
  
const meP = myPlayer();
  
document.getElementById('btn-quit').textContent =
    
state.room.status === 'playing' && meP && !meP.is_bankrupt ? '退出遊戲' : '回首頁';
  
renderCells();
  
renderPlayersBar();
  
if (!Game.busy) renderCenter();
  
renderClock();
  
if (document.getElementById('sheet').classList.contains('show')) {
    
if (Game.sheetPos === null) openMyShops(Game.sheetPlayer); else openSquare(Game.sheetPos);
  
}
}
function renderCells() {
  
Game.board.forEach((sq, i) => {
    
const c = Game.cells[i];
    
const o = ownershipAt(sq.position);
    
const owner = o && state.players.find((p) => p.id === o.owner_id);
    
c.style.boxShadow = owner ? `inset 0 0 0 3px ${owner.color}` : '';
    
c.classList.toggle('mortgaged', !!(o && o.is_mortgaged));
    
const b = Game.badges && Game.badges[sq.position];
    
if (b) {
      
const n = o ? o.branches : 0;
      
b.textContent = !n ? '' : n === 5 ? '⭐旗艦' : '🏠' + n;
      
b.classList.toggle('show', !!n);
      
b.classList.toggle('flagship', n === 5);
      
b.style.background = owner ? owner.color : '';
    
}
  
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
// 播放事件時走到 tokenTarget，沒在播放時走到資料庫裡的位置
function tokenGoal(p) {
  
if (Game.busy) return Game.tokenTarget[p.id] ?? Game.animPos[p.id] ?? p.position;
  
return p.position;
}
function animateTokens() {
  
let moved = false;
  
state.players.forEach((p) => {
    
const cur = Game.animPos[p.id];
    
const goal = tokenGoal(p);
    
if (cur === undefined) { Game.animPos[p.id] = goal; moved = true; return; }
    
if (cur === goal) return;
    
const dist = (goal - cur + 40) % 40;
    
Game.animPos[p.id] = dist > 0 && dist <= 12 ? (cur + 1) % 40 : goal;
    
moved = true;
  
});
  
if (moved && Game.cells.length) renderTokens();
}
setInterval(animateTokens, 230);
function renderPlayersBar() {
  
const bar = document.getElementById('players-bar');
  
const isHost = state.room.host_player_id === state.playerId;
  
// 內容沒變就不重畫：手機點名牌時，如果剛好重畫，點擊會不見
  
const sig = JSON.stringify([state.room.turn_player_id, state.room.status, isHost, state.playerId,
    
state.players.map((p) => [p.id, p.nickname, p.money, p.is_bankrupt, p.has_left, p.jail_turns, p.pardon_cards, p.is_auto,
      
isOnline(p), p.final_rank, nowMs() - new Date(p.last_seen).getTime() > 180000])]);
  
if (bar.dataset.sig === sig) return;
  
bar.dataset.sig = sig;
  
bar.innerHTML = '';
  
if (!bar.dataset.bound) {
    
bar.dataset.bound = '1';
    
bar.addEventListener('click', (e) => {
      
if (e.target.closest('button')) return;
      
const chip = e.target.closest('.pchip');
      
if (chip && chip.dataset.pid) openMyShops(chip.dataset.pid);
    
});
  
}
  
state.players.forEach((p) => {
    
const chip = el('div', 'pchip');
    
chip.dataset.pid = p.id;
    
chip.setAttribute('role', 'button');
    
if (p.id === state.room.turn_player_id) chip.classList.add('turn');
    
if (p.is_bankrupt) chip.classList.add('dead');
    
const tok = el('span', 'token small', p.token);
    
tok.style.color = p.color;
    
const info = el('div', 'pinfo');
    
const nm = el('div', 'pname2', p.nickname + (p.id === state.playerId ? '（你）' : ''));
    
const flags = [];
    
if (p.has_left) flags.push('🚪 已退出');
    
else if (p.is_bankrupt) flags.push('💀 破產');
    
if (p.jail_turns > 0) flags.push('🚧');
    
if (p.pardon_cards > 0) flags.push('🎫×' + p.pardon_cards);
    
if (p.is_auto) flags.push('🤖 託管');
    
if (!isOnline(p)) flags.push('離線');
    
if (p.final_rank && state.room.status === 'finished') flags.unshift('第 ' + p.final_rank + ' 名');
    
const money = el('div', 'pmoney', p.is_bankrupt ? '' : '$' + fmt(p.money));
    
info.append(nm, el('div', 'pflags', flags.join(' ')));
    
chip.append(tok, info, money);
    
// 房主可以把離線超過 3 分鐘的人設成託管
    
if (isHost && state.room.status === 'playing' && !p.is_auto && !p.is_bankrupt && p.id !== state.playerId
        
&& nowMs() - new Date(p.last_seen).getTime() > 180000) {
      
chip.append(button('託管', async (e) => {
        
e.stopPropagation();
        
if (confirm(`要把 ${p.nickname} 設成託管嗎？系統會自動幫他行動，他回來就會取消。`)) act('set_auto', { p_player_id: p.id });
      
}, 'small'));
    
}
    
bar.append(chip);
  
});
}
// 用伺服器的時間算倒數（避免手機時間不準）
const nowMs = () => Date.now() + (Game.clockOffset || 0);
function secondsLeft(ts) {
  
if (!ts) return null;
  
return Math.ceil((new Date(ts).getTime() - nowMs()) / 1000);
}
// 上方的計時器：整局剩餘時間（有設時間上限時）＋這回合剩幾秒
function renderClock() {
  
const r = state.room;
  
const box = document.getElementById('game-clock');
  
const main = box.querySelector('.gc-main');
  
const sub = box.querySelector('.gc-sub');
  
box.classList.remove('urgent');
  
if (r.status !== 'playing') { main.textContent = r.status === 'finished' ? '遊戲結束' : ''; sub.textContent = ''; return; }
  
const lim = r.settings && r.settings.time_limit_minutes;
  
if (lim && r.started_at) {
    
const rest = Math.max(0, Math.floor((new Date(r.started_at).getTime() + lim * 60000 - nowMs()) / 1000));
    
main.textContent = '⏰ 整局剩 ' + Math.floor(rest / 60) + ':' + String(rest % 60).padStart(2, '0');
    
if (rest <= 60) box.classList.add('urgent');
  
} else {
    
main.textContent = '⏰ 不限時';
  
}
  
const left = Math.max(0, secondsLeft(r.turn_deadline) ?? 0);
  
if (!r.turn_deadline) sub.textContent = '';
  
else if (r.turn_phase === 'debt') sub.textContent = `處理欠款剩 ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  
else if (r.turn_phase === 'auction') sub.textContent = `拍賣中：${nameOf(currentBidder())} 出價剩 ${left} 秒`;
  
else sub.textContent = `這回合剩 ${left} 秒`;
  
if (r.turn_phase !== 'debt' && r.turn_phase !== 'auction' && left <= 10) box.classList.add('urgent');
}
// 拍賣中：現在輪到誰出價
function currentBidder() {
  
const a = state.room && state.room.pending && state.room.pending.auction;
  
return a && a.bidders ? a.bidders[a.idx] : null;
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
  
const keepBid = r.turn_phase === 'auction' && box.dataset.phase === 'auction' && currentBidder() === state.playerId
    
&& document.activeElement && document.activeElement.id === 'bid-input';
  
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
  
box.append(el('div', 'center-title', myTurn ? '輪到你了！' : `輪到 ${turnName}`));
  
// 欠款、拍賣時畫面比較擠：不顯示骰子和最近結果（看下方遊戲紀錄）
  
const busyPhase = r.turn_phase === 'debt' || r.turn_phase === 'auction'
    
|| (r.turn_phase === 'roll' && myTurn && me && me.jail_turns > 0);
  
if (r.dice && !busyPhase) box.append(diceView(r.dice[0], r.dice[1]));
  
if (Game.recent.length && !busyPhase) box.append(resultsView());
  
if (r.turn_phase === 'roll') {
    
if (myTurn) {
      
if (me.jail_turns > 0) {
        
box.append(el('div', 'center-text', `🚧 你在停業整頓（第 ${Math.min(me.jail_turns, 3)} 回合，共 3 回合）`));
        
box.append(el('div', 'hint', '擲出相同點數、付 1,000 元或用特赦券都能出來，出來後再擲骰移動。關滿 3 回合，下一回合就直接出來'));
        
if (me.pardon_cards > 0) box.append(button(`🎫 用特赦券出來（你有 ${me.pardon_cards} 張）`, () => act('use_pardon_card'), 'primary'));
        
box.append(button('擲骰子（擲出相同點數就出來）', () => act('roll_dice'), me.pardon_cards > 0 ? '' : 'primary'));
        
const fine = button('付 1,000 元出來', () => act('pay_jail_fine'));
        
if (me.money < 1000) { fine.disabled = true; fine.textContent = '現金不夠 1,000 元'; }
        
box.append(fine);
      
} else {
        
box.append(button('擲骰子', () => act('roll_dice'), 'primary big'));
        
appendShopTools(box, me);
      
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
      
if (me.jail_turns > 0 && me.pardon_cards > 0) {
        
box.append(button(`🎫 現在就用特赦券出來（你有 ${me.pardon_cards} 張）`, () => act('use_pardon_card'), 'small'));
      
}
      
appendShopTools(box, me);
      
box.append(button('結束回合', () => act('end_turn'), canBuild(me.position) ? '' : 'primary'));
      
box.append(el('div', 'hint', '超過時間會自動換下一位'));
    
} else {
      
box.append(el('div', 'center-text muted', `${turnName} 準備結束回合…`));
    
}
  
} else if (r.turn_phase === 'debt') {
    
const d = pending.debt;
    
if (myTurn) {
      
box.append(el('div', 'center-text warn', `你要付 $${fmt(d.amount)} ${d.reason || ''}，現金只有 $${fmt(me.money)}，還差 $${fmt(d.amount - me.money)}`));
      
box.append(el('div', 'hint', '選一間店：拆分店、抵押，或拿出來拍賣（大家輪流出價）。錢夠了會自動付款。'));
      
box.append(debtList());
      
box.append(button('宣告破產', () => {
        
if (confirm('確定要宣告破產嗎？')) act('declare_bankruptcy');
      
}, 'danger small'));
    
} else {
      
box.append(el('div', 'center-text warn', `${turnName} 要付 $${fmt(d.amount)}，現金不夠，正在想辦法…`));
    
}
  
} else if (r.turn_phase === 'auction') {
    
box.append(el('div', 'auction-info', ''));
    
renderAuctionInfo();
    
const a = pending.auction;
    
const cur = currentBidder();
    
if (cur === state.playerId) {
      
const min = (a.high_bid || 0) + 10;
      
box.append(el('div', 'center-text warn', `輪到你出價！最少 $${fmt(min)}（你有 $${fmt(me.money)}）`));
      
if (me.money >= min) {
        
const row = el('div', 'row bid-row');
        
const input = el('input');
        
input.id = 'bid-input';
        
input.type = 'number';
        
input.inputMode = 'numeric';
        
input.placeholder = '出價金額';
        
row.append(input, button('出價', () => bid(parseInt(input.value, 10)), 'primary'));
        
const quick = el('div', 'quick-bids');
        
[10, 100, 500].forEach((n) => {
          
const q = button('+' + n, () => bid((state.room.pending.auction.high_bid || 0) + n), 'small');
          
if ((a.high_bid || 0) + n > me.money) q.disabled = true;
          
quick.append(q);
        
});
        
box.append(row, quick);
      
} else {
        
box.append(el('div', 'hint', '現金不夠出價'));
      
}
      
box.append(button('不出價', () => act('pass_bid'), 'small'));
    
} else if (a.seller_id === state.playerId) {
      
box.append(el('div', 'hint', `等 ${nameOf(cur)} 出價…`));
    
} else {
      
box.append(el('div', 'hint', `等 ${nameOf(cur)} 出價…（每人 15 秒，輪流出價）`));
    
}
  
}
}
function renderAuctionInfo() {
  
const info = document.querySelector('#board-center .auction-info');
  
const a = state.room.pending && state.room.pending.auction;
  
if (!info || !a) return;
  
const sq = Game.board[a.position];
  
const o = ownershipAt(a.position);
  
const extra = o ? (o.branches === 5 ? '（含旗艦店）' : o.branches ? `（含 ${o.branches} 間分店）` : '') + (o.is_mortgaged ? '（抵押中，買到也是抵押狀態）' : '') : '';
  
const left = Math.max(0, secondsLeft(a.ends_at) ?? 0);
  
const cur = currentBidder();
  
const order = el('div', 'bid-order');
  
(a.bidders || []).forEach((id, i) => {
    
const chip = el('span', 'bo' + (id === cur ? ' now' : '') + (id === a.high_bidder ? ' high' : ''), nameOf(id));
    
if (i) order.append(el('span', 'bo-arrow', '→'));
    
order.append(chip);
  
});
  
info.innerHTML = '';
  
info.append(
    
el('div', 'center-text', `🔨 ${nameOf(a.seller_id)} 拍賣 ${sq.emoji} ${sq.name}${extra}`),
    
el('div', 'center-text big-num', a.high_bidder ? `$${fmt(a.high_bid)}（${nameOf(a.high_bidder)}）` : '還沒有人出價'),
    
order,
    
el('div', 'center-text' + (left <= 5 ? ' warn' : ' muted'), `輪到 ${nameOf(cur)}，剩 ${left} 秒`),
  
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
    
line('整區都是同一個老闆', '以上餐費 ×2（整區有店抵押就不加倍）');
    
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
    
const money = (myPlayer() || {}).money || 0;
    
if (canBuild(pos)) {
      
const b = button(o.branches === 4 ? `升級旗艦店（$${fmt(sq.branch_cost)}）` : `開分店（$${fmt(sq.branch_cost)}）`, doAct('build_branch'), 'primary');
      
if (money < sq.branch_cost) { b.disabled = true; b.textContent = `錢不夠開分店（要 $${fmt(sq.branch_cost)}）`; }
      
actions.append(b);
    
}
    
if (o.branches > 0 && ['roll', 'end', 'debt'].includes(ph)) {
      
actions.append(button(`拆${o.branches === 5 ? '旗艦店' : '分店'}（拿回 $${fmt(sq.branch_cost / 2)}）`, doAct('sell_branch')));
    
}
    
if (!o.is_mortgaged && ['roll', 'end', 'debt'].includes(ph)) {
      
actions.append(button(`抵押（拿 $${fmt(sq.price / 2)}）`, doAct('mortgage_property')));
    
}
    
if (canRedeem(pos)) {
      
const b = button(`贖回（付 $${fmt(redeemCost(pos))}）`, doAct('unmortgage_property'), 'primary');
      
if (money < redeemCost(pos)) { b.disabled = true; b.textContent = `錢不夠贖回（要 $${fmt(redeemCost(pos))}）`; }
      
actions.append(b);
    
} else if (o.is_mortgaged) {
      
actions.append(el('div', 'hint', '抵押中：要再停到這間店才能贖回'));
    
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
// ---------- 事件播放：擲骰動畫 → 一格一格走 → 跳出結果，一件一件照順序來 ----------
function handleNewEvents(events) {
  
// events：由舊到新
  
if (Game.lastEventId === null) {
    
Game.lastEventId = events.length ? events[events.length - 1].id : 0;
    
return;
  
}
  
const fresh = events.filter((e) => e.id > Game.lastEventId);
  
if (!fresh.length) return;
  
Game.lastEventId = fresh[fresh.length - 1].id;
  
Game.queue.push(...fresh);
  
if (!Game.busy) playQueue();
}
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
async function playQueue() {
  
Game.busy = true;
  
try {
    
while (Game.queue.length) {
      
const e = Game.queue.shift();
      
const fast = Game.queue.length > 15;  // 積太多（例如切回畫面）就快轉
      
try { await playEvent(e, fast); } catch (err) { console.error(err); }
    
}
  
} finally {
    
Game.busy = false;
    
Game.tokenTarget = {};
    
renderGame();
  
}
}
function showTurnHeader() {
  
const box = document.getElementById('board-center');
  
if (box.dataset.phase === 'playing') return box.querySelector('.play-area');
  
box.dataset.phase = 'playing';
  
box.innerHTML = '';
  
const area = el('div', 'play-area');
  
box.append(el('div', 'center-title', `輪到 ${nameOf(state.room.turn_player_id)}`), area);
  
drawPlayArea(area, state.room.dice);
  
return area;
}
// 播放中的中間區：骰子 + 最近的結果
function drawPlayArea(area, dice) {
  
area.innerHTML = '';
  
if (dice) area.append(diceView(dice[0], dice[1]));
  
area.append(resultsView());
}
// ---------- 立體骰子 ----------
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const FACE_ROT = { 1: [0, 0], 2: [90, 0], 3: [0, -90], 4: [0, 90], 5: [-90, 0], 6: [0, 180] };
const TILT = 'rotateX(-16deg) rotateY(22deg)';
function dieEl(v) {
  
const wrap = el('div', 'die3d');
  
const cube = el('div', 'cube');
  
[1, 2, 3, 4, 5, 6].forEach((n) => {
    
const f = el('div', 'face f' + n);
    
for (let i = 1; i <= 9; i++) {
      
const cell = el('span', 'pip-cell');
      
if (PIPS[n].includes(i)) cell.append(el('span', 'pip' + (n === 1 ? ' red' : '')));
      
f.append(cell);
    
}
    
cube.append(f);
  
});
  
const [ax, ay] = FACE_ROT[v];
  
cube.style.transform = `${TILT} rotateX(${ax}deg) rotateY(${ay}deg)`;
  
const hop = el('div', 'hop');
  
hop.append(cube);
  
wrap.append(hop, el('div', 'die-shadow'));
  
wrap.dataset.value = v;
  
return wrap;
}
function diceView(a, b) {
  
const d = el('div', 'dice');
  
d.append(dieEl(a), dieEl(b), el('span', 'dice-sum', `= ${a + b}`));
  
return d;
}
// 擲骰動畫：骰子拋起、在空中翻滾、落地彈跳
async function rollAnimation(a, b) {
  
const area = showTurnHeader();
  
const d = el('div', 'dice');
  
const dies = [dieEl(a), dieEl(b)];
  
const sum = el('span', 'dice-sum', '');
  
d.append(...dies, sum);
  
area.innerHTML = '';
  
area.append(d, resultsView());
  
dies.forEach((w, i) => {
    
const cube = w.querySelector('.cube');
    
const [ax, ay] = FACE_ROT[+w.dataset.value];
    
const sx = ax + 720 + Math.floor(Math.random() * 4) * 90;
    
const sy = ay + 720 + Math.floor(Math.random() * 4) * 90;
    
cube.style.transition = 'none';
    
cube.style.transform = `${TILT} rotateX(${sx}deg) rotateY(${sy}deg)`;
    
void cube.offsetWidth;  // 讓瀏覽器先套用起始角度
    
cube.style.transition = `transform ${0.75 + i * 0.1}s cubic-bezier(.2,.7,.3,1)`;
    
cube.style.transform = `${TILT} rotateX(${ax}deg) rotateY(${ay}deg)`;
    
w.style.animationDelay = i * 0.08 + 's';
    
w.classList.add('throw');
  
});
  
await sleep(1350);
  
sum.textContent = `= ${a + b}`;
  
await sleep(250);
}
// ---------- 結果顯示在棋盤中間 ----------
function resultsView() {
  
const list = el('div', 'results');
  
Game.recent.forEach((r) => {
    
const item = el('div', 'result' + (r.tone ? ' ' + r.tone : '') + (r.mine ? ' mine' : ''));
    
item.append(el('span', 'r-icon', r.icon), el('span', 'r-text', r.text));
    
list.append(item);
  
});
  
return list;
}
function notify(e, icon, tone) {
  
Game.recent.push({ icon, tone, text: e.message, mine: e.actor_id === state.playerId || e.target_id === state.playerId });
  
Game.recent = Game.recent.slice(-4);
  
const box = document.getElementById('board-center');
  
const old = box.querySelector('.results');
  
if (old) old.replaceWith(resultsView());
}
async function walkTo(playerId, pos, fast) {
  
if (!playerId) return;
  
if (fast) { Game.tokenTarget[playerId] = pos; Game.animPos[playerId] = pos; renderTokens(); return; }
  
Game.tokenTarget[playerId] = pos;
  
for (let i = 0; i < 60 && Game.animPos[playerId] !== pos; i++) await sleep(100);
}
async function playEvent(e, fast) {
  
const me = state.playerId;
  
switch (e.type) {
    
case 'roll': {
      
Game.recent = [];  // 新的一擲：清掉上一擲的結果
      
const m = /擲出 (\d) \+ (\d)/.exec(e.message);
      
if (m && !fast) await rollAnimation(+m[1], +m[2]);
      
notify(e, '🎲');
      
break;
    
}
    
case 'land':
      
await walkTo(e.actor_id, e.position, fast);
      
notify(e, '📍');
      
if (!fast) await sleep(500);
      
break;
    
case 'jail':
      
Game.tokenTarget[e.actor_id] = 10;
      
Game.animPos[e.actor_id] = 10;
      
renderTokens();
      
notify(e, '🚧', 'bad');
      
if (!fast) await sleep(1200);
      
break;
    
case 'salary':
      
notify(e, '💰', 'good');
      
if (!fast) { effect('happy', nameOf(e.target_id), e.amount); await sleep(900); }
      
break;
    
case 'card':
      
notify(e, '🃏');
      
if (!fast) await showCard(e);
      
break;
    
case 'gain':
      
notify(e, '💰', 'good');
      
if (!fast) { effect('happy', nameOf(e.target_id), e.amount); await sleep(1300); }
      
break;
    
case 'card_pay':
      
notify(e, '💸', 'bad');
      
if (!fast) {
        
effect('sad', nameOf(e.actor_id), -e.amount);
        
if (e.target_id) effect('happy', nameOf(e.target_id), e.amount, true);
        
await sleep(1300);
      
}
      
break;
    
case 'pay':
      
notify(e, '💸', e.actor_id === me ? 'bad' : e.target_id === me ? 'good' : '');
      
if (!fast) await sleep(1000);
      
break;
    
case 'buy': case 'build': case 'auction_won':
      
notify(e, e.type === 'build' ? '🏗️' : e.type === 'buy' ? '🏪' : '🔨', 'good');
      
if (!fast) await sleep(900);
      
break;
    
case 'debt': case 'bankrupt':
      
notify(e, e.type === 'debt' ? '😱' : '💀', 'bad');
      
if (!fast) await sleep(1200);
      
break;
    
case 'game_over':
      
notify(e, '🏆', 'good');
      
await showBig('🏆', e.message, 6000);
      
break;
    
case 'jail_out':
      
notify(e, '🔓', 'good');
      
if (!fast) await sleep(1000);
      
break;
    
case 'quit':
      
notify(e, '🚪', 'bad');
      
if (!fast) await sleep(1000);
      
break;
    
case 'bid':
      
notify(e, '🔨');
      
break;
    
case 'auction_start':
      
notify(e, '🔨');
      
if (!fast) await sleep(800);
      
break;
    
case 'auction_none':
      
notify(e, '🔨', 'bad');
      
if (!fast) await sleep(800);
      
break;
    
case 'timeout':
      
notify(e, '⏰', 'bad');
      
if (!fast) await sleep(1000);
      
break;
    
default:
      
notify(e, '📣');
      
if (!fast) await sleep(300);
  
}
}
function showBig(icon, text, ms) {
  
return new Promise((resolve) => {
    
const pop = document.getElementById('popup');
    
const body = document.getElementById('popup-body');
    
body.innerHTML = '';
    
body.append(el('div', 'popup-icon', icon), el('div', 'popup-text', text));
    
pop.classList.add('show');
    
const done = () => { pop.classList.remove('show'); pop.onclick = null; clearTimeout(t); resolve(); };
    
const t = setTimeout(done, ms);
    
pop.onclick = done;
  
});
}
// 抽到卡片：在棋盤中間顯示 4 秒（點一下可以提早關）
function showCard(e) {
  
const m = /抽到(命運|機會)卡(?:【(.*?)】)?：「([\s\S]*)」$/.exec(e.message);
  
const area = showTurnHeader();
  
return new Promise((resolve) => {
    
area.innerHTML = '';
    
const card = el('div', 'card-face ' + (m && m[1] === '命運' ? 'fate' : 'chance'));
    
card.append(
      
el('div', 'card-deck', m ? m[1] : '卡片'),
      
el('div', 'card-title', m && m[2] ? m[2] : ''),
      
el('div', 'card-text', m ? m[3] : e.message),
      
el('div', 'card-who', nameOf(e.actor_id) + ' 抽到'),
    
);
    
area.append(card);
    
let t;
    
const done = () => { clearTimeout(t); card.onclick = null; drawPlayArea(area, state.room.dice); resolve(); };
    
t = setTimeout(done, 4000);
    
card.onclick = done;
  
});
}
// 開心／難過特效
function effect(kind, who, amount, small) {
  
const layer = document.getElementById('sticker-layer');
  
const wrap = el('div', 'fx ' + kind + (small ? ' small' : ''));
  
const emojis = kind === 'happy' ? ['🎉', '💰', '✨', '🥳', '💵'] : ['😭', '💸', '💔', '😱', '🥲'];
  
for (let i = 0; i < (small ? 6 : 14); i++) {
    
const p = el('span', 'fx-p', emojis[i % emojis.length]);
    
p.style.left = 50 + (Math.random() - 0.5) * 80 + '%';
    
p.style.animationDelay = Math.random() * 0.3 + 's';
    
wrap.append(p);
  
}
  
const label = el('div', 'fx-label', `${who} ${amount >= 0 ? '+' : '−'}$${fmt(Math.abs(amount))}`);
  
wrap.append(label);
  
layer.append(wrap);
  
setTimeout(() => wrap.remove(), 2200);
}
// ---------- 自己的店 ----------
function myShops() {
  
return state.ownerships.filter((o) => o.owner_id === state.playerId).sort((a, b) => a.position - b.position);
}
// 停到自己的店（之後的回合）才能開分店，每停一次開一間
function canBuild(pos) {
  
const r = state.room;
  
const o = ownershipAt(pos);
  
const sq = Game.board[pos];
  
return !!(r && r.status === 'playing' && r.turn_player_id === state.playerId && r.turn_phase === 'end'
    
&& sq && sq.kind === 'restaurant'
    
&& r.pending && r.pending.can_build === pos && o && o.owner_id === state.playerId && !o.is_mortgaged && o.branches < 5);
}
// 停到自己抵押中的店，才能贖回
function canRedeem(pos) {
  
const r = state.room;
  
const o = ownershipAt(pos);
  
return !!(r && r.status === 'playing' && r.turn_player_id === state.playerId && r.turn_phase === 'end'
    
&& r.pending && r.pending.can_build === pos && o && o.owner_id === state.playerId && o.is_mortgaged);
}
const redeemCost = (pos) => Math.ceil(Game.board[pos].price / 2 * 1.1);
// 回合中：停到自己的店就直接顯示開分店／贖回，另外有「我的店」按鈕
function appendShopTools(box, me) {
  
const sq = Game.board[me.position];
  
const o = ownershipAt(me.position);
  
if (o && o.owner_id === state.playerId) {
    
if (canBuild(me.position)) {
      
box.append(el('div', 'center-text', `回到你的店：${sq.emoji} ${sq.name}`));
      
const b = button(o.branches === 4 ? `升級旗艦店（$${fmt(sq.branch_cost)}）` : `開第 ${o.branches + 1} 間分店（$${fmt(sq.branch_cost)}）`,
        
() => act('build_branch', { p_position: me.position }), 'primary');
      
if (me.money < sq.branch_cost) { b.disabled = true; b.textContent = `錢不夠開分店（要 $${fmt(sq.branch_cost)}）`; }
      
box.append(b);
    
} else if (canRedeem(me.position)) {
      
box.append(el('div', 'center-text', `回到你抵押中的店：${sq.emoji} ${sq.name}`));
      
const b = button(`贖回（付 $${fmt(redeemCost(me.position))}）`, () => act('unmortgage_property', { p_position: me.position }), 'primary');
      
if (me.money < redeemCost(me.position)) { b.disabled = true; b.textContent = `錢不夠贖回（要 $${fmt(redeemCost(me.position))}）`; }
      
box.append(b);
    
} else if (sq.kind === 'restaurant' && o.branches < 5 && !o.is_mortgaged && state.room.turn_phase === 'end') {
      
box.append(el('div', 'hint', '下次再停到這間店，就可以開分店'));
    
}
  
}
  
const shops = myShops();
  
if (shops.length) box.append(button(`我的店（${shops.length} 間）`, () => openMyShops(), 'small'));
}
// 欠款時：中間直接列出自己的店，每間都可以拆分店／抵押／拍賣
function debtList() {
  
const list = el('div', 'debt-list');
  
const shops = myShops();
  
if (!shops.length) list.append(el('div', 'hint', '你已經沒有店可以處理了'));
  
shops.forEach((o) => {
    
const sq = Game.board[o.position];
    
const row = el('div', 'debt-row');
    
if (sq.color_group) row.style.borderLeftColor = GROUP_COLORS[sq.color_group];
    
const status = [o.branches === 5 ? '⭐旗艦' : o.branches ? `🏠${o.branches}` : '', o.is_mortgaged ? '抵押中' : ''].filter(Boolean).join(' ');
    
const name = el('div', 'debt-name');
    
name.append(el('span', '', `${sq.emoji} ${sq.name}`), el('span', 'muted small-text', status));
    
const btns = el('div', 'debt-btns');
    
const P = { p_position: o.position };
    
if (o.branches > 0) btns.append(button(`拆${o.branches === 5 ? '旗艦' : '分店'} +$${fmt(sq.branch_cost / 2)}`, () => act('sell_branch', P), 'small'));
    
else if (!o.is_mortgaged) btns.append(button(`抵押 +$${fmt(sq.price / 2)}`, () => act('mortgage_property', P), 'small'));
    
btns.append(button('拍賣', () => {
      
if (confirm(`要把 ${sq.name}${o.branches ? '（連同分店）' : ''} 拿出來拍賣嗎？其他人會輪流出價，每人 15 秒。`)) act('start_auction', P);
    
}, 'small danger'));
    
row.append(name, btns);
    
list.append(row);
  
});
  
return list;
}
// 看某個玩家的店（不給 id = 自己）
function openMyShops(pid) {
  
pid = pid || state.playerId;
  
const mine = pid === state.playerId;
  
const body = document.getElementById('sheet-body');
  
body.innerHTML = '';
  
const p = state.players.find((x) => x.id === pid) || {};
  
body.append(el('div', 'sheet-title center-text', mine ? '我的店' : `${p.token || ''} ${p.nickname || ''} 的店`));
  
if (!mine && p.id) body.append(el('div', 'muted center-text', `現金 $${fmt(p.money)}${p.pardon_cards ? `・特赦券 ${p.pardon_cards} 張` : ''}`));
  
const list = el('div', 'shop-list');
  
const shops = state.ownerships.filter((o) => o.owner_id === pid).sort((a, b) => a.position - b.position);
  
if (!shops.length) list.append(el('div', 'hint center-text', '還沒有店'));
  
shops.forEach((o) => {
    
const sq = Game.board[o.position];
    
const row = el('button', 'shop-row');
    
if (sq.color_group) row.style.borderLeftColor = GROUP_COLORS[sq.color_group];
    
const status = [o.branches === 5 ? '⭐ 旗艦店' : o.branches ? `${o.branches} 間分店` : '', o.is_mortgaged ? '抵押中' : '']
      
.filter(Boolean).join('・');
    
row.append(el('span', '', `${sq.emoji} ${sq.name}`), el('span', 'muted small-text', status));
    
row.addEventListener('click', () => openSquare(o.position));
    
list.append(row);
  
});
  
body.append(list, el('div', 'hint center-text', '停到自己的店時可以開分店或贖回；欠錢時可以拆分店、抵押或拍賣'), button('關閉', closeSheet, 'ghost'));
  
Game.sheetPos = null;
  
Game.sheetPlayer = pid;
  
document.getElementById('sheet').classList.add('show');
}
// ---------- 每秒：更新倒數、檢查超時 ----------
setInterval(() => {
  
if (!state.room || state.room.status !== 'playing') return;
  
renderClock();
  
if (state.room.turn_phase === 'auction') renderAuctionInfo();
  
const r = state.room;
  
const overdue = r.turn_deadline && nowMs() > new Date(r.turn_deadline).getTime() + 1000;
  
const lim = r.settings && r.settings.time_limit_minutes;
  
const timeUp = lim && r.started_at && nowMs() > new Date(r.started_at).getTime() + lim * 60000;
  
if ((overdue || timeUp) && Date.now() - Game.lastTimeoutCall > 3000) {
    
Game.lastTimeoutCall = Date.now();
    
// 注意：supabase 的 rpc 一定要 await（或 .then）才會真的送出去
    
sb.rpc('check_timeout', { p_room_id: state.roomId }).then(() => { refresh(); refreshEvents(); }, () => {});
  
}
}, 1000);
// 退出遊戲（店會全部回到沒人擁有）；已經出局或遊戲結束就是回首頁
document.getElementById('btn-quit').addEventListener('click', async () => {
  
const meP = myPlayer();
  
if (state.room && state.room.status === 'playing' && meP && !meP.is_bankrupt) {
    
if (!confirm('確定要退出遊戲嗎？你的店和分店會全部回到沒人擁有，而且不能再回來玩這一局。')) return;
    
const { error } = await sb.rpc('quit_game', { p_room_id: state.roomId });
    
if (error) return toast(errorText(error));
  
}
  
backToHome();
});

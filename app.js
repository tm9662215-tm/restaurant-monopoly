// =====================================================================
// 餐廳大富翁：app.js
// 負責：匿名登入、建房／加入、等待室、即時同步、斷線重連
// 棋盤和遊戲操作在 board.js，聊天和貼圖在 chat.js
// =====================================================================
const sb = window.supabase.createClient(window.APP_CONFIG.supabaseUrl, window.APP_CONFIG.supabaseKey);
const state = {
  
userId: null,
  
roomId: null,
  
code: null,
  
playerId: null,
  
room: null,
  
players: [],
  
ownerships: [],
  
events: [],
  
chats: [],
  
channel: null,
  
timers: [],
};
const $ = (id) => document.getElementById(id);
// ---------- 小工具 ----------
function showScreen(name) {
  
document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
  
$('screen-' + name).classList.add('active');
}
let toastTimer = null;
function toast(msg) {
  
const el = $('toast');
  
el.textContent = msg;
  
el.classList.add('show');
  
clearTimeout(toastTimer);
  
toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}
// 把資料庫錯誤轉成看得懂的中文
function errorText(error) {
  
const msg = (error && error.message) || String(error);
  
if (/[\u4e00-\u9fff]/.test(msg)) return msg;              // 資料庫函式已經給中文訊息
  
if (/anonymous/i.test(msg)) return '匿名登入還沒開啟，請房主到 Supabase 後台開啟';
  
if (/fetch|network/i.test(msg)) return '網路連線失敗，請檢查網路後再試';
  
return '發生錯誤：' + msg;
}
function setBusy(busy) {
  
['btn-create', 'btn-join', 'btn-leave'].forEach((id) => ($(id).disabled = busy));
}
function roomLink(code) {
  
return location.origin + location.pathname + '?room=' + code;
}
function getNickname() {
  
return $('input-nickname').value.trim();
}
// ---------- 啟動 ----------
async function init() {
  
$('input-nickname').value = localStorage.getItem('rm_nickname') || '';
  
const codeFromUrl = new URLSearchParams(location.search).get('room');
  
if (codeFromUrl) $('input-code').value = codeFromUrl;
  
// 匿名登入（同一個瀏覽器會記住，重新整理後還是同一個人）
  
let { data: { session } } = await sb.auth.getSession();
  
if (!session) {
    
const { data, error } = await sb.auth.signInAnonymously();
    
if (error) {
      
$('loading-text').textContent = errorText(error);
      
return;
    
}
    
session = data.session;
  
}
  
state.userId = session.user.id;
  
syncClock();
  
try {
    
await loadBoard();
  
} catch (e) {
    
$('loading-text').textContent = '讀不到棋盤資料，請確認 SQL 都執行過了';
    
return;
  
}
  
// 網址有房號：試著直接回到房間（斷線重連，或是點分享連結進來）
  
if (codeFromUrl) {
    
const { data, error } = await sb.rpc('join_room', { p_code: codeFromUrl, p_nickname: getNickname() });
    
if (!error) return enterRoom(data);
    
if (getNickname()) toast(errorText(error));
  
}
  
showScreen('home');
}
// 跟伺服器對時，倒數計時才準
async function syncClock() {
  
const t0 = Date.now();
  
const { data, error } = await sb.rpc('server_time');
  
const t1 = Date.now();
  
if (!error && data) Game.clockOffset = new Date(data).getTime() - (t0 + t1) / 2;
}
// ---------- 首頁按鈕 ----------
async function createRoom() {
  
const nickname = getNickname();
  
if (!nickname) return toast('請先輸入暱稱');
  
localStorage.setItem('rm_nickname', nickname);
  
setBusy(true);
  
const { data, error } = await sb.rpc('create_room', { p_nickname: nickname });
  
setBusy(false);
  
if (error) return toast(errorText(error));
  
enterRoom(data);
}
async function joinRoom() {
  
const nickname = getNickname();
  
const code = $('input-code').value.trim();
  
if (!nickname) return toast('請先輸入暱稱');
  
if (!/^\d{4}$/.test(code)) return toast('房號是 4 位數字');
  
localStorage.setItem('rm_nickname', nickname);
  
setBusy(true);
  
const { data, error } = await sb.rpc('join_room', { p_code: code, p_nickname: nickname });
  
setBusy(false);
  
if (error) return toast(errorText(error));
  
enterRoom(data);
}
// ---------- 進入房間 ----------
async function enterRoom({ room_id, code, player_id }) {
  
stopRoom();
  
state.roomId = room_id;
  
state.code = code;
  
state.playerId = player_id;
  
Game.lastEventId = null;
  
Game.animPos = {};
  
Game.queue = [];
  
Game.tokenTarget = {};
  
Chat.lastChatId = 0;
  
history.replaceState(null, '', '?room=' + code);
  
buildStickerBar();
  
// 即時同步：資料表有變動就重新讀；貼圖用廣播
  
const f = (table, extra) => Object.assign({ event: '*', schema: 'public', table }, extra);
  
state.channel = sb
    
.channel('room-' + room_id, { config: { broadcast: { self: false } } })
    
.on('postgres_changes', f('rooms', { filter: 'id=eq.' + room_id }), refresh)
    
.on('postgres_changes', f('players', { filter: 'room_id=eq.' + room_id }), refresh)
    
.on('postgres_changes', f('ownerships', { filter: 'room_id=eq.' + room_id }), refresh)
    
.on('postgres_changes', f('game_events', { filter: 'room_id=eq.' + room_id }), refreshEvents)
    
.on('postgres_changes', f('chat_messages', { filter: 'room_id=eq.' + room_id }), refreshChat)
    
.on('broadcast', { event: 'sticker' }, ({ payload }) => showSticker(payload))
    
.subscribe((status) => {
      
if (status === 'SUBSCRIBED') { refresh(); refreshEvents(); refreshChat(); }
    
});
  
// 每 20 秒回報「我在線上」；每 15 秒保險重讀一次；每 10 秒更新在線燈號
  
// 注意：supabase 的 rpc 一定要 .then（或 await）才會真的送出去
  
const beat = () => sb.rpc('heartbeat', { p_room_id: room_id }).then(() => {}, () => {});
  
state.timers.push(setInterval(beat, 20000));
  
state.timers.push(setInterval(() => { refresh(); refreshEvents(); refreshChat(); }, 15000));
  
state.timers.push(setInterval(() => { if (state.room && state.room.status === 'waiting') renderLobby(); }, 10000));
  
beat();
  
await Promise.all([refresh(), refreshEvents(), refreshChat()]);
}
function stopRoom() {
  
if (state.channel) sb.removeChannel(state.channel);
  
state.channel = null;
  
state.timers.forEach(clearInterval);
  
state.timers = [];
  
state.roomId = state.code = state.playerId = state.room = null;
  
state.players = [];
  
state.ownerships = [];
  
state.events = [];
  
state.chats = [];
}
function backToHome() {
  
stopRoom();
  
history.replaceState(null, '', location.pathname);
  
showScreen('home');
}
let refreshing = false;
let refreshAgain = false;
async function refresh() {
  
if (!state.roomId) return;
  
if (refreshing) { refreshAgain = true; return; }
  
refreshing = true;
  
const roomId = state.roomId;
  
const [roomRes, playersRes, ownRes] = await Promise.all([
    
sb.from('rooms').select('*').eq('id', roomId).maybeSingle(),
    
sb.from('players').select('*').eq('room_id', roomId).order('seat'),
    
sb.from('ownerships').select('*').eq('room_id', roomId),
  
]);
  
refreshing = false;
  
if (state.roomId !== roomId) return;
  
if (roomRes.error || playersRes.error || ownRes.error) {
    
// 暫時連不上：先不動畫面，等下一次重讀
  
} else if (!roomRes.data || !playersRes.data.some((p) => p.id === state.playerId)) {
    
// 房間不見了，或自己已經不在房內
    
backToHome();
    
toast('你已經不在這個房間了');
    
return;
  
} else {
    
state.room = roomRes.data;
    
state.players = playersRes.data;
    
state.ownerships = ownRes.data;
    
if (state.room.status === 'waiting') {
      
renderLobby();
      
showScreen('lobby');
    
} else {
      
renderGame();
      
showScreen('game');
    
}
    
if (state.chats.length) renderChat();  // 玩家名字、顏色可能變了
  
}
  
if (refreshAgain) { refreshAgain = false; refresh(); }
}
async function refreshEvents() {
  
if (!state.roomId) return;
  
const roomId = state.roomId;
  
const { data, error } = await sb.from('game_events').select('*').eq('room_id', roomId)
    
.order('id', { ascending: false }).limit(60);
  
if (error || state.roomId !== roomId) return;
  
state.events = data.reverse();
  
renderLog();
  
handleNewEvents(state.events);
}
async function refreshChat() {
  
if (!state.roomId) return;
  
const roomId = state.roomId;
  
const { data, error } = await sb.from('chat_messages').select('*').eq('room_id', roomId)
    
.order('id', { ascending: false }).limit(60);
  
if (error || state.roomId !== roomId) return;
  
state.chats = data.reverse();
  
renderChat();
}
// ---------- 等待室畫面 ----------
function isOnline(p) {
  
return nowMs() - new Date(p.last_seen).getTime() < 60000;
}
function renderLobby() {
  
const room = state.room;
  
if (!room) return;
  
const isHost = room.host_player_id === state.playerId;
  
$('lobby-code').textContent = room.code;
  
$('player-count').textContent = `（${state.players.length} / 10）`;
  
const list = $('player-list');
  
list.innerHTML = '';
  
state.players.forEach((p) => {
    
const li = document.createElement('li');
    
const token = document.createElement('div');
    
token.className = 'token';
    
token.style.color = p.color;
    
token.textContent = p.token;
    
const name = document.createElement('div');
    
name.className = 'pname';
    
name.textContent = p.nickname;
    
if (p.id === room.host_player_id) name.append(badge('房主'));
    
if (p.id === state.playerId) name.append(badge('你', 'me'));
    
const dot = document.createElement('div');
    
dot.className = 'dot' + (isOnline(p) ? '' : ' off');
    
dot.title = isOnline(p) ? '在線上' : '離線';
    
li.append(token, name, dot);
    
list.append(li);
  
});
  
// 設定：房主可以改，其他人只能看
  
const s = room.settings || {};
  
$('set-money').value = String(s.start_money ?? 15000);
  
$('set-time').value = s.time_limit_minutes ? String(s.time_limit_minutes) : '';
  
$('set-money').disabled = $('set-time').disabled = !isHost || room.status !== 'waiting';
  
$('settings-note').textContent = isHost ? '' : '只有房主可以修改設定';
  
// 開始按鈕
  
const startBtn = $('btn-start');
  
startBtn.style.display = isHost ? '' : 'none';
  
startBtn.disabled = state.players.length < 2;
  
if (isHost) {
    
$('start-note').textContent = state.players.length < 2 ? '至少要 2 個人才能開始' : '';
  
} else {
    
$('start-note').textContent = '等房主按開始…';
  
}
}
function badge(text, cls) {
  
const b = document.createElement('span');
  
b.className = 'badge' + (cls ? ' ' + cls : '');
  
b.textContent = text;
  
return b;
}
async function saveSettings() {
  
const money = parseInt($('set-money').value, 10);
  
const time = $('set-time').value ? parseInt($('set-time').value, 10) : null;
  
const { error } = await sb.rpc('update_room_settings', {
    
p_room_id: state.roomId, p_start_money: money, p_time_limit_minutes: time,
  
});
  
if (error) { toast(errorText(error)); refresh(); }
}
async function shareRoom() {
  
const link = roomLink(state.code);
  
const text = `來玩餐廳大富翁！房號 ${state.code}`;
  
if (navigator.share) {
    
try { await navigator.share({ title: '餐廳大富翁', text, url: link }); return; } catch (e) { /* 取消分享 */ }
  
}
  
try {
    
await navigator.clipboard.writeText(link);
    
toast('連結已複製，貼給朋友就好');
  
} catch (e) {
    
prompt('複製這個連結給朋友：', link);
  
}
}
async function leaveRoom() {
  
if (!confirm('確定要離開房間嗎？')) return;
  
setBusy(true);
  
const { error } = await sb.rpc('leave_room', { p_room_id: state.roomId });
  
setBusy(false);
  
if (error) return toast(errorText(error));
  
backToHome();
}
// ---------- 綁定按鈕 ----------
$('btn-create').addEventListener('click', createRoom);
$('btn-join').addEventListener('click', joinRoom);
$('input-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
$('btn-leave').addEventListener('click', leaveRoom);
$('btn-share').addEventListener('click', shareRoom);
$('set-money').addEventListener('change', saveSettings);
$('set-time').addEventListener('change', saveSettings);
$('btn-start').addEventListener('click', async () => {
  
$('btn-start').disabled = true;
  
const { error } = await sb.rpc('start_game', { p_room_id: state.roomId });
  
$('btn-start').disabled = false;
  
if (error) toast(errorText(error));
  
refresh();
});
// 手機切回來、網路恢復時，馬上重讀一次
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
window.addEventListener('online', refresh);
init().catch((e) => {
  
$('loading-text').textContent = errorText(e);
});

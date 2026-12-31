// =====================================================================
// 餐廳大富翁：chat.js
// 負責：聊天室、漂浮貼圖、遊戲紀錄側欄
// （用到 app.js 裡的 sb、state、toast、errorText）
// =====================================================================
const STICKERS = ['媽的', '6 6 6', '爽!', '歡迎光臨', '不要!!!!', '買買買', '快點啦!', '求我啊'];
const Chat = { lastChatId: 0, lastStickerAt: 0 };
// ---------- 分頁切換 ----------
document.querySelectorAll('.tab').forEach((tab) => {
  
tab.addEventListener('click', () => {
    
document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    
document.querySelectorAll('.tab-body').forEach((b) => b.classList.toggle('active', b.id === 'tab-' + tab.dataset.tab));
    
if (tab.dataset.tab === 'chat') {
      
document.getElementById('chat-dot').classList.remove('show');
      
const list = document.getElementById('chat-list');
      
list.scrollTop = list.scrollHeight;
    
}
  
});
});
// ---------- 遊戲紀錄 ----------
function renderLog() {
  
const list = document.getElementById('log-list');
  
list.innerHTML = '';
  
[...state.events].reverse().forEach((e) => {
    
const li = document.createElement('li');
    
li.className = 'log-' + e.type;
    
const time = document.createElement('span');
    
time.className = 'log-time';
    
time.textContent = new Date(e.created_at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
    
li.append(time, document.createTextNode(' ' + e.message));
    
list.append(li);
  
});
}
// ---------- 聊天 ----------
function renderChat() {
  
const list = document.getElementById('chat-list');
  
const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  
list.innerHTML = '';
  
state.chats.forEach((m) => {
    
const p = state.players.find((x) => x.id === m.player_id);
    
const li = document.createElement('li');
    
if (m.player_id === state.playerId) li.className = 'mine';
    
const who = document.createElement('b');
    
who.textContent = p ? `${p.token} ${p.nickname}` : '（已離開）';
    
if (p) who.style.color = p.color;
    
const txt = document.createElement('span');
    
txt.textContent = m.content;
    
li.append(who, txt);
    
list.append(li);
  
});
  
if (atBottom) list.scrollTop = list.scrollHeight;
  
// 有新訊息而且沒在看聊天分頁：顯示紅點
  
const newest = state.chats.length ? state.chats[state.chats.length - 1].id : 0;
  
const chatOpen = document.getElementById('tab-chat').classList.contains('active');
  
if (Chat.lastChatId && newest > Chat.lastChatId && !chatOpen) {
    
document.getElementById('chat-dot').classList.add('show');
  
}
  
Chat.lastChatId = newest;
}
async function sendChat() {
  
const input = document.getElementById('chat-input');
  
const text = input.value.trim();
  
if (!text) return;
  
const { error } = await sb.rpc('send_chat', { p_room_id: state.roomId, p_content: text });
  
if (error) return toast(errorText(error));
  
input.value = '';
}
document.getElementById('chat-send').addEventListener('click', sendChat);
document.getElementById('chat-input').addEventListener('keydown', (e) => {
  
if (e.key === 'Enter' && !e.isComposing) sendChat();
});
// ---------- 漂浮貼圖（用即時廣播，不存資料庫） ----------
function buildStickerBar() {
  
const bar = document.getElementById('sticker-bar');
  
if (bar.children.length) return;
  
STICKERS.forEach((s) => {
    
const b = document.createElement('button');
    
b.className = 'sticker-btn';
    
b.textContent = s;
    
b.addEventListener('click', () => sendSticker(s));
    
bar.append(b);
  
});
}
function sendSticker(text) {
  
if (Date.now() - Chat.lastStickerAt < 1000) return;
  
Chat.lastStickerAt = Date.now();
  
const me = state.players.find((p) => p.id === state.playerId);
  
const payload = { text, nickname: me ? me.nickname : '', color: me ? me.color : '#333' };
  
showSticker(payload);
  
if (state.channel) state.channel.send({ type: 'broadcast', event: 'sticker', payload });
}
function showSticker({ text, nickname, color }) {
  
if (!STICKERS.includes(text)) return;  // 只接受固定的 8 個貼圖
  
const layer = document.getElementById('sticker-layer');
  
const s = document.createElement('div');
  
s.className = 'float-sticker';
  
s.style.left = 10 + Math.random() * 70 + '%';
  
s.style.borderColor = color || '#333';
  
const t = document.createElement('div');
  
t.className = 'fs-text';
  
t.textContent = text;
  
const n = document.createElement('div');
  
n.className = 'fs-name';
  
n.textContent = String(nickname || '').slice(0, 12);
  
s.append(t, n);
  
layer.append(s);
  
setTimeout(() => s.remove(), 3000);
}

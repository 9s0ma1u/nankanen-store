// ウェブストア：ログイン（アプリと同じ Supabase のアカウント）→ 商品一覧（値段はサーバーの web-checkout が決める）→ Stripe の決済ページへ
// 公開してよい値だけを置く（anon キーはアプリにも入っている公開用の鍵。権限は RLS と関数側で守る）
const SUPABASE_URL = 'https://wfdtskjowjhfwazgqzlw.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmZHRza2pvd2poZndhemdxemx3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3OTAwNDUsImV4cCI6MjA5MzM2NjA0NX0.shEt6T3YtXg-50AbFkgBbVzzOv3fJdl2hRuKMP_5Z7M';
// 手元の確認用：localhost で開いたときだけ ?fn= で関数の場所を差し替えられる
const FN = (location.hostname === 'localhost' && new URLSearchParams(location.search).get('fn')) || `${SUPABASE_URL}/functions/v1/web-checkout`;
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } });

const $ = id => document.getElementById(id);
const yen = n => `¥${n.toLocaleString('ja-JP')}`;
const say = (text, error = false) => { const m = $('message'); m.textContent = text; m.hidden = !text; m.classList.toggle('error', error); };
const ERRORS = { login: 'ログインしてから購入してください。', owned: 'この商品はすでに購入済みです。', product: 'この商品は今は購入できません。', stripe: '決済ページを開けませんでした。時間をおいてお試しください。', server: '通信に失敗しました。時間をおいてお試しください。' };
let session = null, busy = false;

async function call(method, body) {
  const headers = { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' };
  if (session) headers.Authorization = `Bearer ${session.access_token}`;
  const r = await fetch(FN, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'server');
  return data;
}

// 何が使えるか（アプリの課金画面 VipScreen と同じ説明）
const DESC = {
  standard: '広告なし・年代整序の無制限・限定テーマ',
  premium: '語呂合わせ集の全編・タイムアタック無制限・途中から再開・テーマ史・自作問題 など',
  master: 'プレミアムの全特典＋メモ・問題一覧PDF・マイ年表・文化史・AI解説50回・世界史都市マップのプレミアム',
  complete: 'マスターの全特典＋全大学パス＋AI解説1,000回',
  yearlist: '全年号を収録した年号一覧PDF（マスターに含まれます）',
  'univ:all': 'すべての大学別対策（これから追加する大学も）',
};
function card(q) {
  const el = document.createElement('div');
  el.className = 'item' + (q.owned ? ' owned' : '');
  const price = q.owned ? '<span class="badge">購入済み</span>'
    : `<span class="price">${yen(q.yen)}</span>${q.yen !== q.full ? `<s class="muted small">${yen(q.full)}</s>` : ''}`;
  el.innerHTML = `<div class="name"></div><div class="note muted small"></div><div class="row">${price}</div>`;
  el.querySelector('.name').textContent = q.name;
  el.querySelector('.note').textContent = [q.note, DESC[q.item]].filter(Boolean).join('　');
  if (!q.owned) {
    const b = document.createElement('button');
    b.className = 'primary'; b.textContent = session ? '購入する' : 'ログインして購入';
    b.onclick = () => buy(q, b);
    el.querySelector('.row').append(b);
  }
  return el;
}

async function load() {
  try {
    const { items } = await call('GET');
    const put = (id, list) => { $(id).replaceChildren(...list.map(card)); };
    put('plans', items.filter(q => ['standard', 'premium', 'master', 'complete'].includes(q.item)));
    put('single', items.filter(q => q.item === 'yearlist'));
    put('univ', items.filter(q => q.item.startsWith('univ:')).sort((a, b) => (b.item === 'univ:all') - (a.item === 'univ:all')));
  } catch (e) { say(ERRORS[e.message] || ERRORS.server, true); }
}

async function buy(q, button) {
  if (busy) return;
  if (!session) { $('account').scrollIntoView({ behavior: 'smooth' }); say('先にログインしてください。'); return; }
  if (!confirm(`${q.name}\n${yen(q.yen)}\n\nログイン中のアカウント（${$('who').textContent}）で購入します。Stripe の決済ページに移ります。`)) return;
  busy = true; button.disabled = true; button.textContent = '決済ページを準備中…';
  try { location.href = (await call('POST', { item: q.item })).url; }
  catch (e) { say(ERRORS[e.message] || ERRORS.server, true); busy = false; button.disabled = false; button.textContent = '購入する'; load(); }
}

function showAccount() {
  $('signedOut').hidden = !!session; $('signedIn').hidden = !session;
  if (session) $('who').textContent = session.user.email || 'Appleでログインしたアカウント';
}

document.querySelectorAll('.sso').forEach(b => b.onclick = async () => {
  const { error } = await sb.auth.signInWithOAuth({ provider: b.dataset.provider, options: { redirectTo: location.origin + location.pathname } });
  if (error) say('ログインを始められませんでした。', true);
});
$('emailForm').onsubmit = async e => {
  e.preventDefault();
  const { error } = await sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
  if (error) say('メールアドレスかパスワードが違います。', true); else say('');
};
$('signOut').onclick = () => sb.auth.signOut();

sb.auth.onAuthStateChange((_event, s) => { session = s; showAccount(); load(); });

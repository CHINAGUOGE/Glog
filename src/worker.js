import { safeUrl } from './urls.js';
import { defaults } from './content.js';

const json = (data, status = 200, headers = {}) => Response.json(data, {
  status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
});
const fail = (message, status = 400) => json({ error: message }, status);
const enc = new TextEncoder();
const hex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(24)));
const digest = async value => hex(await crypto.subtle.digest('SHA-256', enc.encode(value)));
const equal = (a, b) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};
async function passwordHash(password, salt = random()) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const hash = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256);
  return salt + ':' + hex(hash);
}
const truncate = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
const slugPattern = /^[a-z0-9][a-z0-9-]{0,99}$/;
const now = () => Date.now();
const cookie = (req, name) => req.headers.get('cookie')?.split(/;\s*/).find(v => v.startsWith(name + '='))?.slice(name.length + 1);
const setCookie = (req, name, value, age) => name + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age + (new URL(req.url).protocol === 'https:' ? '; Secure' : '');
const xmlEscape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
async function readJson(req) {
  const reader = req.body?.getReader();
  if (!reader) throw new RangeError();
  const decoder = new TextDecoder();
  let length = 0, body = '';
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 1024 * 1024) { await reader.cancel(); throw new RangeError(); }
    body += decoder.decode(value, {stream:true});
  }
  const data = JSON.parse(body + decoder.decode());
  if (!data || Array.isArray(data) || typeof data !== 'object') throw new SyntaxError();
  return data;
}
async function limited(db, req, action, max) {
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  const id = action + ':' + await digest(ip);
  const t = now();
  const row = await db.prepare('INSERT INTO rate_limits VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END, expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count')
    .bind(id,t+600000,t,t).first();
  return row.count > max;
}
async function settings(db) {
  const row = await db.prepare('SELECT value FROM settings WHERE id=1').first();
  return { ...defaults, ...(row ? JSON.parse(row.value) : {}) };
}
const metaFields = 'slug,title,summary,category,tags,cover,featured,published_at,updated_at,likes,password<>\'\' AS locked';
function publicPost(row) {
  return {...row,tags:JSON.parse(row.tags),locked:Boolean(row.locked),...(row.locked ? { summary:'',cover:'' } : {})};
}
const visible = "status='published' AND published_at<=?";
const today = () => new Date().toISOString().slice(0,10);
async function listPosts(db) {
  const {results} = await db.prepare('SELECT '+metaFields+' FROM posts WHERE '+visible+' ORDER BY published_at DESC,slug').bind(today()).all();
  return results.map(publicPost);
}
async function isAdmin(db, req) {
  const token = cookie(req,'glog_session');
  if (!token || !/^[a-f0-9]{48}$/.test(token)) return false;
  return !!await db.prepare('SELECT 1 FROM sessions WHERE id=? AND expires>?').bind(await digest(token), now()).first();
}
const media = value => safeUrl(truncate(value,2000));
function cleanSettings(input) {
  const result = {};
  for (const [key, val] of Object.entries(defaults)) {
    if (typeof val === 'string') result[key] = ['avatar','heroImage'].includes(key) ? media(input[key]) : truncate(input[key],key === 'about' ? 100000 : 500);
  }
  result.mascot = input.mascot === 'pigeon' ? 'pigeon' : 'cat';
  result.siteName ||= 'Glog';
  result.comments = input.comments === true;
  result.blocks = (Array.isArray(input.blocks) ? input.blocks : []).slice(0,30).filter(v=>v && typeof v === 'object')
    .map(v=>({title:truncate(v.title,160),body:truncate(v.body,15000),image:media(v.image),link:media(v.link),label:truncate(v.label,80)}));
  result.links = (Array.isArray(input.links) ? input.links : []).slice(0,20).filter(v=>v && typeof v === 'object')
    .map(v=>({label:truncate(v.label,80),url:media(v.url)})).filter(v=>v.url && v.label);
  return result;
}

async function admin(req, env, path, input) {
  const db = env.DB;
  const method = req.method;
  if (path === '/api/admin/login' && method === 'POST') {
    if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) return fail('请先配置至少 12 个字符的 ADMIN_PASSWORD。',503);
    if (await limited(db,req,'login',8)) return fail('尝试次数过多，请稍后再试。',429);
    const user = await digest(truncate(input.username,200));
    const password = await digest(typeof input.password === 'string' ? input.password.slice(0,1000) : '');
    if (!(equal(user,await digest(env.ADMIN_USERNAME || 'admin')) & equal(password,await digest(env.ADMIN_PASSWORD)))) return fail('账户或密码不正确。',401);
    const session = random();
    await db.batch([
      db.prepare('DELETE FROM sessions WHERE expires<=?').bind(now()),
      db.prepare('DELETE FROM rate_limits WHERE expires<=?').bind(now()),
      db.prepare('INSERT INTO sessions VALUES (?,?)').bind(await digest(session),now()+86400000),
    ]);
    return json({ok:true},200,{'set-cookie':setCookie(req,'glog_session',session,86400)});
  }
  if (!await isAdmin(db,req)) return fail('请先登录。',401);
  if (path === '/api/admin/logout' && method === 'POST') {
    await db.prepare('DELETE FROM sessions WHERE id=?').bind(await digest(cookie(req,'glog_session'))).run();
    return json({ok:true},200,{'set-cookie':setCookie(req,'glog_session','',0)});
  }
  if (path === '/api/admin/dashboard' && method === 'GET') {
    const [config,posts,comments,drafts] = await Promise.all([settings(db),
      db.prepare("SELECT slug,title,status,featured,published_at,updated_at,password<>'' AS locked,likes FROM posts ORDER BY published_at DESC").all(),
      db.prepare('SELECT * FROM comments ORDER BY created_at DESC LIMIT 200').all(),
      db.prepare('SELECT id,title,source_slug,updated_at FROM drafts ORDER BY updated_at DESC LIMIT 500').all()]);
    return json({config,posts:posts.results,comments:comments.results,drafts:drafts.results});
  }
  const draftMatch=path.match(/^\/api\/admin\/drafts(?:\/([a-f0-9-]{36}))?$/);
  if (draftMatch) {
    const id=draftMatch[1];
    if (!id && method==='GET') {
      const {results}=await db.prepare('SELECT id,title,source_slug,updated_at FROM drafts ORDER BY updated_at DESC LIMIT 500').all();
      return json({drafts:results});
    }
    if (!id) return fail('草稿编号无效。');
    if (method==='GET') {
      const row=await db.prepare('SELECT id,title,source_slug,data,updated_at FROM drafts WHERE id=?').bind(id).first();
      return row ? json({draft:{...JSON.parse(row.data),id:row.id,title:row.title,source_slug:row.source_slug,updated_at:row.updated_at}}) : fail('草稿不存在。',404);
    }
    if (method==='DELETE') {
      await db.prepare('DELETE FROM drafts WHERE id=?').bind(id).run();
      return json({ok:true});
    }
    if (method==='PUT') {
      const source=input.draft && typeof input.draft==='object' ? input.draft : {};
      const title=truncate(source.title,200);
      const sourceSlug=typeof source.source_slug==='string' && slugPattern.test(source.source_slug) ? source.source_slug : '';
      const tags=Array.isArray(source.tags) ? [...new Set(source.tags.map(v=>truncate(v,40)).filter(Boolean))].slice(0,20) : [];
      const published=typeof source.published_at==='string' && /^\d{4}-\d{2}-\d{2}$/.test(source.published_at) && Number.isFinite(Date.parse(source.published_at)) && new Date(source.published_at).toISOString().slice(0,10)===source.published_at ? source.published_at : today();
      const data={
        title,slug:truncate(source.slug,100),summary:truncate(source.summary,600),category:truncate(source.category,80),tags,
        cover:media(source.cover),body:truncate(source.body,200000),audio:media(source.audio),video:media(source.video),
        autoplay:!!source.autoplay,featured:!!source.featured,status:source.status==='published'?'published':'draft',published_at:published,
      };
      const updatedAt=new Date().toISOString();
      await db.prepare('INSERT INTO drafts (id,title,source_slug,data,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,source_slug=excluded.source_slug,data=excluded.data,updated_at=excluded.updated_at')
        .bind(id,title,sourceSlug,JSON.stringify(data),updatedAt).run();
      return json({ok:true,id,title,source_slug:sourceSlug,updated_at:updatedAt});
    }
    return fail('方法不可用。',405);
  }
  if (path === '/api/admin/settings' && method === 'PUT') {
    const config = cleanSettings(input);
    await db.prepare('INSERT INTO settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').bind(JSON.stringify(config)).run();
    return json({config});
  }
  const comment = path.match(/^\/api\/admin\/comments\/([a-f0-9-]{36})$/);
  if (comment && ['PATCH','DELETE'].includes(method)) {
    if (method === 'DELETE') await db.prepare('DELETE FROM comments WHERE id=?').bind(comment[1]).run();
    else await db.prepare('UPDATE comments SET approved=? WHERE id=?').bind(input.approved === true ? 1 : 0,comment[1]).run();
    return json({ok:true});
  }
  const postMatch = path.match(/^\/api\/admin\/posts(?:\/([a-z0-9-]+))?$/);
  if (!postMatch) return fail('接口不存在。',404);
  const oldSlug = postMatch[1];
  if (oldSlug && method === 'GET') {
    const post = await db.prepare('SELECT * FROM posts WHERE slug=?').bind(oldSlug).first();
    if (!post) return fail('文章不存在。',404);
    const {password, ...data} = post;
    return json({post:{...data,tags:JSON.parse(data.tags),locked:!!password}});
  }
  if (oldSlug && method === 'DELETE') {
    await db.prepare('DELETE FROM posts WHERE slug=?').bind(oldSlug).run();
    return json({ok:true});
  }
  if ((oldSlug && method === 'PUT') || (!oldSlug && method === 'POST')) {
    const slug = oldSlug || truncate(input.slug,100);
    const title = truncate(input.title,200);
    if (!slugPattern.test(slug) || !title) return fail('填写标题，并使用小写字母、数字和连字符作为网址别名。');
    const current = await db.prepare('SELECT password FROM posts WHERE slug=?').bind(slug).first();
    if (oldSlug ? !current : current) return fail(oldSlug ? '文章不存在。' : '网址别名已存在。',oldSlug ? 404 : 409);
    const published = input.published_at || today();
    if (typeof published !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(published) || !Number.isFinite(Date.parse(published)) || new Date(published).toISOString().slice(0,10) !== published) return fail('发布日期无效。');
    const tags = Array.isArray(input.tags) ? [...new Set(input.tags.map(v=>truncate(v,40)).filter(Boolean))].slice(0,20) : [];
    const providedPassword = typeof input.newPassword === 'string' ? input.newPassword.slice(0,200) : '';
    if (providedPassword && providedPassword.length < 6) return fail('文章密码至少需要 6 个字符。');
    const password = providedPassword ? await passwordHash(providedPassword) : input.clearPassword ? '' : current?.password || '';
    const values = [title,truncate(input.summary,600),truncate(input.category,80),JSON.stringify(tags),media(input.cover),
      truncate(input.body,200000),media(input.audio),media(input.video),Number(!!input.autoplay),input.status === 'published' ? 'published' : 'draft',
      password,Number(!!input.featured),published,new Date().toISOString()];
    const columns = 'title,summary,category,tags,cover,body,audio,video,autoplay,status,password,featured,published_at,updated_at'.split(',');
    const write=oldSlug
      ? db.prepare('UPDATE posts SET '+columns.map(c=>c+'=?').join(',')+' WHERE slug=?').bind(...values,slug)
      : db.prepare('INSERT INTO posts ('+columns.join(',')+',slug) VALUES ('+Array(15).fill('?').join(',')+') ON CONFLICT(slug) DO NOTHING').bind(...values,slug);
    let result;
    const draftId=typeof input.draftId==='string' && /^[a-f0-9-]{36}$/.test(input.draftId) ? input.draftId : '';
    if (draftId) {
      const results=await db.batch([write,db.prepare('DELETE FROM drafts WHERE id=?').bind(draftId)]);
      result=results[0];
    } else result=await write.run();
    if (!oldSlug) {
      if (!result.meta.changes) return fail('网址别名已存在。',409);
    }
    return json({slug}, oldSlug ? 200 : 201);
  }
  return fail('方法不可用。',405);
}

async function article(req, env, slug, action, input) {
  const db = env.DB;
  const row = await db.prepare('SELECT '+metaFields+',body,audio,video,autoplay,password FROM posts WHERE slug=? AND '+visible).bind(slug,today()).first();
  if (!row) return fail('文章不存在。',404);
  const {password,body,audio,video,autoplay,...meta} = row;
  const visitor = cookie(req,'glog_visitor');
  const validVisitor = visitor && /^[a-f0-9]{48}$/.test(visitor);
  const access = password && await digest(password + ':glog-private-access');
  const accessName = 'glog_read_' + slug;
  let responseHeaders = {};
  if (action === 'unlock' && req.method === 'POST') {
    if (await limited(db,req,'unlock',12)) return fail('尝试次数过多，请稍后再试。',429);
    if (!password || typeof input.password !== 'string' || !equal(password,await passwordHash(input.password.slice(0,200),password.split(':')[0]))) return fail('文章密码不正确。',403);
    responseHeaders = {'set-cookie':setCookie(req,accessName,access,28800)};
  } else if (password && !equal(access,cookie(req,accessName) || '')) {
    return action ? fail('请先解锁文章。',403) : json({post:publicPost(meta)});
  }
  if (action === 'like' && req.method === 'POST') {
    if (await limited(db,req,'like',30)) return fail('操作太频繁，请稍后再试。',429);
    const id = validVisitor ? visitor : random();
    const vote = await digest(id);
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO reactions VALUES (?,?)').bind(slug,vote),
      db.prepare('UPDATE posts SET likes=(SELECT count(*) FROM reactions WHERE slug=?) WHERE slug=?').bind(slug,slug),
    ]);
    const result = await db.prepare('SELECT likes FROM posts WHERE slug=?').bind(slug).first();
    return json({likes:result.likes,liked:true},200,{'set-cookie':setCookie(req,'glog_visitor',id,31536000)});
  }
  if (action === 'comments' && req.method === 'POST') {
    if (!(await settings(db)).comments) return fail('评论已关闭。',403);
    if (await limited(db,req,'comment',8)) return fail('留言太频繁，请稍后再试。',429);
    const name=truncate(input.name,60), message=truncate(input.body,1500);
    if (!name || !message) return fail('请填写昵称和留言。');
    await db.prepare('INSERT INTO comments (id,slug,name,body,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(),slug,name,message,new Date().toISOString()).run();
    return json({ok:true},201);
  }
  if (action ? action !== 'unlock' || req.method !== 'POST' : req.method !== 'GET') return fail('方法不可用。',405);
  const [comments, liked] = await Promise.all([
    db.prepare('SELECT id,name,body,created_at FROM comments WHERE slug=? AND approved=1 ORDER BY created_at DESC LIMIT 100').bind(slug).all(),
    validVisitor ? db.prepare('SELECT 1 FROM reactions WHERE slug=? AND visitor=?').bind(slug,await digest(visitor)).first() : null,
  ]);
  return json({post:{...publicPost({...meta,locked:false}),body,audio,video,autoplay,protected:!!password},comments:comments.results,liked:!!liked},200,responseHeaders);
}

async function handle(req, env) {
  const url = new URL(req.url);
  const path = url.pathname;
  if (['/rss.xml','/sitemap.xml','/robots.txt'].includes(path)) {
    const base = url.origin;
    const [config, articles] = await Promise.all([settings(env.DB),listPosts(env.DB)]);
    const posts = articles.filter(p=>!p.locked);
    if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: '+base+'/sitemap.xml\n',{headers:{'content-type':'text/plain; charset=utf-8'}});
    const postUrl = p=>xmlEscape(base+'/post/'+p.slug);
    const content = path === '/rss.xml' ?
      '<rss version="2.0"><channel><title>'+xmlEscape(config.siteName)+'</title><link>'+xmlEscape(base)+'</link><description>'+xmlEscape(config.tagline)+'</description>'+posts.map(p=>'<item><title>'+xmlEscape(p.title)+'</title><link>'+postUrl(p)+'</link><guid>'+postUrl(p)+'</guid><description>'+xmlEscape(p.summary)+'</description><pubDate>'+new Date(p.published_at).toUTCString()+'</pubDate></item>').join('')+'</channel></rss>' :
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['/','/posts','/archive','/about',...posts.map(p=>'/post/'+p.slug)].map(p=>'<url><loc>'+xmlEscape(base+p)+'</loc></url>').join('')+'</urlset>';
    return new Response('<?xml version="1.0" encoding="UTF-8"?>'+content,{headers:{'content-type':'application/xml; charset=utf-8','cache-control':'public, max-age=300'}});
  }
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
  let input = {};
  if (!['GET','HEAD'].includes(req.method)) {
    const origin = req.headers.get('origin');
    if ((origin && origin !== url.origin) || req.headers.get('sec-fetch-site') === 'cross-site') return fail('请求来源无效。',403);
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type') || '')) return fail('请求必须使用 JSON。',415);
    try { input = await readJson(req); } catch { return fail('请求格式无效或内容过长。'); }
  }
  if (path === '/api/site' && req.method === 'GET') {
    const [config, posts] = await Promise.all([settings(env.DB),listPosts(env.DB)]);
    return json({config,posts});
  }
  if (path.startsWith('/api/admin/')) return admin(req,env,path,input);
  const match = path.match(/^\/api\/posts\/([a-z0-9-]{1,100})(?:\/(unlock|like|comments))?$/);
  if (match) return article(req,env,match[1],match[2],input);
  return fail('接口不存在。',404);
}
export default { async fetch(req,env) {
  try { return await handle(req,env); }
  catch (error) { console.error(error); return fail('服务暂时不可用，请稍后再试。',500); }
} };



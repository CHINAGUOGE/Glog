import { defaults, samples } from './content.js';
import { safeUrl } from './urls.js';
import { basicSetup } from 'codemirror';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { EditorView, keymap } from '@codemirror/view';
import { Compartment } from '@codemirror/state';
import './style.css';

const iconModules = import.meta.glob('/node_modules/lucide-static/icons/{house,notebook-pen,archive,user-round,search,sun,moon,arrow-right,chevron-right,calendar,clock,lock,heart,rss,menu,x,sparkles,flower-2,quote,coffee,tag,grid-2x2,settings,pencil,book-open,log-out,plus,message-circle,arrow-up,external-link,play,cat,image,layout-dashboard,check,eye,trash-2}.svg',{eager:true,query:'?raw',import:'default'});
const icon = (name, size=20) => (iconModules['/node_modules/lucide-static/icons/'+name+'.svg'] || '').replace('<svg','<svg aria-hidden="true" focusable="false" style="width:'+size+'px;height:'+size+'px"');
const escape = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const href = v => escape(safeUrl(v));
const postHref = p => '/post/'+encodeURIComponent(p.slug);
const image = (src,alt='',attributes='') => href(src) ? '<img src="'+href(src)+'" alt="'+escape(alt)+'" '+attributes+'>' : '';
const date = value => String(value || '').slice(0,10).replaceAll('-','.');
const reading = p => Math.max(1,Math.ceil(((p.body || p.summary || '').length)/450));
const app=document.querySelector('#app');
let renderMarkdown;
let renderDiagrams;
let editorPreviewTimer=0;
let draftSaveTimer=0;
let draftSaveQueue=Promise.resolve();
let editorDraftSequence=0;
let codeEditorView;
let editorThemeCompartment;
let config=defaults, posts=samples.map(p=>({...p,likes:0})), online=false;
let filter='全部', searchQuery='', routeId=0, menuOpen=false, page=1, adminTab='posts', dashboardData, articleData;
const nav=[['/','house','首页'],['/posts','notebook-pen','文章'],['/archive','archive','归档'],['/about','user-round','关于']];
const themes=['light','dark'];
const initialTheme=localStorage.getItem('glog-theme');
document.documentElement.dataset.theme=themes.includes(initialTheme)?initialTheme:'light';

async function api(path,method='GET',data={}) {
  const response=await fetch(path,{method,...(method==='GET'?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(data)})});
  const result=await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || '请求失败。'),{status:response.status});
  return result;
}
async function refreshSite() {
  const data=await api('/api/site');
  config=data.config; posts=data.posts; online=true;
}

function logo() {
  return '<a class="brand" href="/" aria-label="'+escape(config.siteName)+' 首页"><span class="brand-mark">'+icon('cat',25)+'</span><span><b>'+escape(config.siteName)+'</b><small>'+escape(config.siteNote)+'</small></span></a>';
}
function sidebar(path) {
  return '<aside class="sidebar '+(menuOpen?'open':'')+'" id="sidebar">'+logo()+
    '<div class="sidebar-main"><p class="side-label">探索</p><nav aria-label="主导航">'+nav.map(([url,symbol,label])=>{
      const active=path===url || (url==='/posts' && path.startsWith('/post/'));
      return '<a class="nav-link '+(active?'active':'')+'" href="'+url+'" '+(active?'aria-current="page"':'')+'>'+icon(symbol,19)+'<span>'+label+'</span>'+(active?'<i></i>':'')+'</a>';
    }).join('')+'</nav><div class="side-rule"></div><p class="side-label">发现</p><button class="nav-link search-nav" data-action="search">'+icon('search',19)+'<span>搜索文章</span><kbd> / </kbd></button>'+
    (config.links || []).map(x=>'<a class="nav-link" href="'+href(x.url)+'">'+icon('external-link',17)+'<span>'+escape(x.label)+'</span></a>').join('')+
    '</div><div class="sidebar-bottom"><a class="side-profile" href="/about">'+(image(config.avatar,'','class="avatar"')||'<span class="avatar mini-avatar">'+icon('cat')+'</span>')+'<span><b>'+escape(config.owner)+'</b><small>博客主理人</small></span>'+icon('chevron-right',16)+'</a><a href="/admin" class="manage">'+icon('settings',15)+' 管理后台</a></div></aside>';
}
function header(path) {
  const label=nav.find(x=>x[0]===path)?.[2] || (path.startsWith('/post/')?'文章':'管理后台');
  return '<header class="topbar"><div class="crumb"><button class="icon-btn mobile-menu" data-action="menu" aria-label="菜单" aria-controls="sidebar" aria-expanded="'+menuOpen+'">'+icon(menuOpen?'x':'menu')+'</button><span class="crumb-home">'+icon('house',16)+'</span><span class="crumb-dot">/</span><b>'+label+'</b></div><div class="top-actions"><button class="icon-btn" data-action="search" aria-label="搜索">'+icon('search',19)+'</button><button class="icon-btn" data-action="theme" aria-label="切换外观">'+icon(document.documentElement.dataset.theme==='dark'?'moon':'sun',20)+'</button></div></header>';
}
const footer=()=>'<footer class="footer"><span>© '+new Date().getFullYear()+' '+escape(config.siteName)+' <span class="footer-heart">♡</span> 用心记录每一天</span><div class="footer-links"><a href="/rss.xml" target="_blank" rel="noopener">'+icon('rss',15)+' RSS</a><a href="https://github.com/CHINAGUOGE/Glog" target="_blank" rel="noopener noreferrer">Powered by Glog</a></div></footer>';
function layout(path, content) {
  codeEditorView?.destroy();
  codeEditorView=undefined;
  const oldDialog=app.querySelector('dialog[open]');
  if (oldDialog) oldDialog.close();
  app.innerHTML=sidebar(path)+'<div class="workspace">'+header(path)+'<main id="content" class="content" tabindex="-1">'+content+'</main>'+footer()+'</div><dialog class="search-dialog" aria-label="搜索文章"><div class="dialog-top">'+icon('search',21)+'<input id="search-input" type="search" placeholder="搜索标题、分类或标签…" autocomplete="off" aria-label="搜索文章"><button class="icon-btn" data-action="close-search" aria-label="关闭搜索">'+icon('x',19)+'</button></div><div class="search-results" id="search-results"></div></dialog><div class="toast" role="status" hidden></div>';
}
const panel = (symbol,title,body,extra='') => '<section class="panel '+extra+'"><h2><span class="panel-icon">'+icon(symbol,18)+'</span>'+escape(title)+'</h2>'+body+'</section>';
function sideContent() {
  const tags=[...new Set(posts.flatMap(p=>p.tags))].slice(0,10);
  return '<aside class="right-rail" aria-label="博客资料">'+
    (config.bio || config.noteTitle ? panel('coffee',config.noteTitle,'<p>'+escape(config.bio)+'</p><a class="text-link" href="/about">认识一下 '+icon('arrow-right',15)+'</a>','about-panel'):'')+
    (config.quote ? '<section class="quote-card">'+icon('quote',23)+'<blockquote>'+escape(config.quote)+'</blockquote>'+(config.quoteBy?'<cite>— '+escape(config.quoteBy)+'</cite>':'')+'</section>':'')+
    (tags.length?panel('tag','标签云','<div class="tag-list">'+tags.map(t=>'<a href="/posts?tag='+encodeURIComponent(t)+'"># '+escape(t)+'</a>').join('')+'</div>','tag-panel'):'')+'</aside>';
}
function card(p) {
  return '<article class="post-card"><a class="card-image '+(!p.cover?'empty-image':'')+'" href="'+postHref(p)+'" tabindex="-1" aria-hidden="true">'+
    (image(p.cover,'','loading="lazy" decoding="async"')||icon(p.locked?'lock':'book-open',32))+(p.featured?'<span class="featured">'+icon('sparkles',13)+' 精选</span>':'')+'</a><div class="card-body"><div class="card-meta"><span class="category">'+escape(p.category||'随笔')+'</span><span>'+date(p.published_at)+'</span></div><h3><a href="'+postHref(p)+'">'+escape(p.title)+'</a></h3><p>'+escape(p.locked?'这篇文章需要密码。':p.summary)+'</p><div class="card-bottom"><span>'+icon(p.locked?'lock':'clock',14)+' '+(p.locked?'密码保护':reading(p)+' 分钟阅读')+'</span><a href="'+postHref(p)+'" aria-label="阅读 '+escape(p.title)+'">'+icon('arrow-right',17)+'</a></div></div></article>';
}
function categories() { return ['全部',...new Set(posts.map(p=>p.category).filter(Boolean))]; }
function listing(home,tag='') {
  const subset=posts.filter(p=>(filter==='全部'||filter===p.category)&&(!tag||p.tags.includes(tag)));
  const count=home?3:12;
  const pages=Math.max(1,Math.ceil(subset.length/count));
  const shown=home?subset.slice(0,count):subset.slice((page-1)*count,page*count);
  return '<div class="filters" aria-label="文章分类">'+categories().map(c=>'<button class="pill '+(filter===c?'selected':'')+'" data-filter="'+escape(c)+'" aria-pressed="'+(filter===c)+'">'+escape(c)+'</button>').join('')+'</div><div class="post-grid">'+shown.map(card).join('')+'</div>'+
    (!shown.length?'<div class="empty">'+icon('book-open',30)+'<p>这里还没有文章。</p></div>':'')+
    (!home&&pages>1?'<div class="pagination"><button class="button secondary" data-page="'+(page-1)+'" '+(page===1?'disabled':'')+'>上一页</button><span>'+page+' / '+pages+'</span><button class="button secondary" data-page="'+(page+1)+'" '+(page===pages?'disabled':'')+'>下一页</button></div>':'');
}
function home() {
  const hero='<section class="hero">'+image(config.heroImage,'','class="hero-art" fetchpriority="high"')+'<div class="hero-copy">'+(config.eyebrow?'<div class="eyebrow">'+icon('sparkles',16)+' '+escape(config.eyebrow)+'</div>':'')+'<h1>'+escape(config.heroFirst)+'<br><em>'+escape(config.heroEmphasis)+'</em><span class="hero-period">.</span></h1>'+(config.tagline?'<p>'+escape(config.tagline)+'</p>':'')+'<a class="button primary" href="#latest">探索文章 '+icon('arrow-right',17)+'</a></div></section>';
  const blocks=(config.blocks || []).map((b,i)=>'<section class="custom-block panel">'+image(b.image,b.title || '')+(b.title?'<h2>'+escape(b.title)+'</h2>':'')+'<div class="markdown">'+renderMarkdown(b.body,{prefix:'block-'+i}).html+'</div>'+(href(b.link)?'<a class="text-link" href="'+href(b.link)+'">'+escape(b.label||'了解更多')+' '+icon('arrow-right',15)+'</a>':'')+'</section>').join('');
  return hero+'<div class="home-columns"><section id="latest" class="latest"><div class="section-head"><div class="heading-wrap"><span class="section-icon">'+icon('flower-2',23)+'</span><div><h2>最近更新</h2><p>拾起日常里的闪光瞬间。</p></div></div><a class="text-link all-posts" href="/posts">全部文章 '+icon('arrow-right',16)+'</a></div><div id="list-region">'+listing(true)+'</div>'+blocks+'</section>'+sideContent()+'</div>';
}
function heading(symbol,title,description='') {
  return '<div class="page-heading"><span class="section-icon">'+icon(symbol,25)+'</span><div><h1>'+escape(title)+'</h1>'+(description?'<p>'+escape(description)+'</p>':'')+'</div></div>';
}
function archive() {
  const years=Object.groupBy(posts,p=>p.published_at.slice(0,4));
  return heading('archive','文章归档','沿着时间，翻看留下的文字。')+'<div class="archive panel">'+Object.keys(years).sort().reverse().map(y=>'<section><h2>'+escape(y)+'</h2>'+years[y].map(p=>'<a href="'+postHref(p)+'"><time>'+date(p.published_at).slice(5)+'</time><span>'+escape(p.title)+'</span>'+icon(p.locked?'lock':'chevron-right',17)+'</a>').join('')+'</section>').join('')+(!posts.length?'<p>暂无文章。</p>':'')+'</div>';
}
function articleHtml(data) {
  const p=data.post;
  const back='<a class="text-link article-back" href="/posts">'+icon('chevron-right',16)+' 返回文章</a>';
  if (p.locked && !p.body) return back+'<section class="panel locked">'+heading('lock',p.title,'输入密码后阅读文章。')+'<form data-form="unlock" data-slug="'+escape(p.slug)+'"><label>文章密码<input required type="password" name="password" autocomplete="off" maxlength="200"></label><button class="button primary">解锁文章</button><p class="form-status" role="status"></p></form></section>';
  const rendered=renderMarkdown(p.body,{articleTitle:p.title,prefix:'article'});
  return back+'<div class="reader-layout"><article class="panel reader"><div class="reader-meta"><span class="category">'+escape(p.category||'随笔')+'</span><time>'+date(p.published_at)+'</time><span>'+icon('clock',15)+' '+reading(p)+' 分钟阅读</span></div><h1>'+escape(p.title)+'</h1>'+(p.summary?'<p class="lead">'+escape(p.summary)+'</p>':'')+
    image(p.cover,p.title,'class="reader-cover"')+(href(p.audio)?'<div class="audio-box"><audio controls preload="metadata" src="'+href(p.audio)+'" '+(p.autoplay?'data-autoplay':'')+'></audio><button class="button secondary play-fallback" data-action="play-audio" hidden>'+icon('play',16)+' 播放音乐</button></div>':'')+
    (href(p.video)?'<video controls playsinline preload="metadata" src="'+href(p.video)+'"></video>':'')+
    '<div class="markdown">'+rendered.html+'</div><div class="article-actions"><div class="tag-list">'+p.tags.map(t=>'<a href="/posts?tag='+encodeURIComponent(t)+'"># '+escape(t)+'</a>').join('')+'</div><button class="button secondary" data-action="like" data-slug="'+escape(p.slug)+'" '+(data.liked?'disabled':'')+'>'+icon('heart',17)+' <span>'+Number(p.likes||0)+'</span></button></div>'+
    (config.comments?'<section class="comments"><h2>留言</h2>'+(data.comments||[]).map(c=>'<div class="comment"><b>'+escape(c.name)+'</b> <time>'+date(c.created_at)+'</time><p>'+escape(c.body)+'</p></div>').join('')+'<form data-form="comment" data-slug="'+escape(p.slug)+'"><label>昵称<input name="name" required maxlength="60"></label><label>留言<textarea name="body" required maxlength="1500" rows="3"></textarea></label><button class="button primary">提交留言</button><p class="form-status" role="status"></p></form></section>':'')+
    '</article>'+(rendered.headings.length?'<aside class="panel toc"><h2>文章目录</h2>'+rendered.headings.map(h=>'<a class="level-'+h.level+'" href="#'+h.id+'">'+escape(h.title)+'</a>').join('')+'</aside>':'')+'</div>';
}
function attachAudio() {
  const audio=app.querySelector('audio[data-autoplay]');
  if (audio) audio.play().catch(()=>{const button=app.querySelector('.play-fallback'); if(button)button.hidden=false;});
}
function updateEditorPreview() {
  const editor=app.querySelector('[data-editor-source]');
  const preview=app.querySelector('#md-preview');
  if(!editor||!preview||!renderMarkdown)return;
  preview.innerHTML=renderMarkdown(editor.value,{prefix:'live-preview'}).html;
  renderDiagrams?.(preview);
}
function draftStatus(form,message) {
  const status=form?.querySelector('.draft-save-status');
  if(status) {
    status.textContent=message;
    status.dataset.state=message.includes('失败')?'error':message.startsWith('已')?'saved':'pending';
  }
}
function draftSnapshot(form) {
  const fields=Object.fromEntries(new FormData(form));
  return {
    source_slug:form.dataset.sourceSlug||'',title:fields.title||'',slug:fields.slug||'',summary:fields.summary||'',
    category:fields.category||'',tags:String(fields.tags||'').split(/[,，]/).map(tag=>tag.trim()).filter(Boolean),
    published_at:fields.published_at||'',status:fields.status||'draft',cover:fields.cover||'',audio:fields.audio||'',video:fields.video||'',
    autoplay:!!form.elements.autoplay?.checked,featured:!!form.elements.featured?.checked,body:fields.body||'',
  };
}
function persistDraft(form,{manual=false,quiet=false}={}) {
  if(!form?.isConnected||form.dataset.promoting==='true') return Promise.resolve();
  clearTimeout(draftSaveTimer);
  const id=form.dataset.draftId;
  const data=draftSnapshot(form);
  const sequence=++editorDraftSequence;
  draftStatus(form,manual?'正在保存草稿…':'正在自动保存…');
  draftSaveQueue=draftSaveQueue.catch(()=>{}).then(async()=>{
    const result=await api('/api/admin/drafts/'+id,'PUT',{draft:data});
    if(form.isConnected&&sequence===editorDraftSequence) {
      draftStatus(form,(manual?'已手动保存':'已自动保存')+' · '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}));
      if(location.pathname==='/admin/new') {
        history.replaceState({},'','/admin/draft/'+id);
        document.title='继续编辑草稿 · '+config.siteName;
      }
      form.dataset.draftDirty='false';
      if(manual&&!quiet) toast('草稿已保存到草稿箱。');
    }
    return result;
  }).catch(error=>{
    if(form.isConnected&&sequence===editorDraftSequence) draftStatus(form,'自动保存失败 · '+error.message);
    if(manual) throw error;
  });
  return draftSaveQueue;
}
function scheduleDraftSave(form,{immediate=false}={}) {
  if(!form?.isConnected||form.dataset.promoting==='true') return;
  editorDraftSequence++;
  form.dataset.draftDirty='true';
  draftStatus(form,'有未保存的修改…');
  clearTimeout(draftSaveTimer);
  if(immediate) persistDraft(form,{quiet:true});
  else draftSaveTimer=setTimeout(()=>persistDraft(form,{quiet:true}),900);
}
function initializeEditor() {
  const editor=app.querySelector('[data-editor-source]');
  const mount=app.querySelector('#markdown-editor');
  if(!editor||!mount||!renderMarkdown)return;
  editorThemeCompartment=new Compartment();
  const wrapSelection=(before,after,placeholder)=>({state,dispatch})=>{
    const {from,to}=state.selection.main;
    const selected=state.doc.sliceString(from,to)||placeholder;
    dispatch({changes:{from,to,insert:before+selected+after},selection:{anchor:from+before.length,head:from+before.length+selected.length},scrollIntoView:true,userEvent:'input'});
    return true;
  };
  const shortcutKeys=keymap.of([
    {key:'Mod-b',run:wrapSelection('**','**','粗体文字')},
    {key:'Mod-i',run:wrapSelection('*','*','斜体文字')},
    {key:'Mod-k',run:wrapSelection('[','](https://example.com)','链接文字')},
    {key:'Mod-s',run:()=>{const form=app.querySelector('form[data-form="post"]');if(form)persistDraft(form,{manual:true}).catch(error=>toast(error.message));return true;}},
  ]);
  codeEditorView=new EditorView({
    doc:editor.value,
    parent:mount,
    extensions:[
      shortcutKeys,
      basicSetup,
      markdown({base:markdownLanguage,codeLanguages:languages}),
      editorThemeCompartment.of(editorTheme()),
      EditorView.contentAttributes.of({id:'post-body','aria-label':'Markdown 源码','spellcheck':'false'}),
      EditorView.updateListener.of(update=>{
        if(!update.docChanged)return;
        editor.value=update.state.doc.toString();
        scheduleDraftSave(editor.form);
        clearTimeout(editorPreviewTimer);
        editorPreviewTimer=setTimeout(updateEditorPreview,180);
      }),
    ],
  });
  editor.hidden=true;
  updateEditorPreview();
}
function editorTheme(dark=document.documentElement.dataset.theme==='dark') {
  return EditorView.theme({
    '&':{fontSize:'13px',height:'min(70vh,760px)',backgroundColor:'var(--bg)',color:'var(--ink)'},
    '.cm-scroller':{fontFamily:'Consolas, "Cascadia Code", monospace',overflow:'auto'},
    '.cm-content':{minHeight:'540px',padding:'14px'},
    '.cm-gutters':{backgroundColor:'var(--surface)',color:'var(--muted)',borderRight:'1px solid var(--line)'},
    '.cm-activeLineGutter,.cm-activeLine':{backgroundColor:'color-mix(in srgb,var(--accent) 8%,transparent)'},
    '.cm-selectionBackground':{backgroundColor:'color-mix(in srgb,var(--accent) 24%,transparent) !important'},
    '&.cm-focused':{outline:'2px solid color-mix(in srgb,var(--accent) 65%,transparent)',outlineOffset:'1px'},
  },{dark});
}

const inputField=(name,label,value='',attrs='')=>'<label>'+label+'<input name="'+name+'" value="'+escape(value)+'" '+attrs+'></label>';
const area=(name,label,value='',attrs='')=>'<label>'+label+'<textarea name="'+name+'" '+attrs+'>'+escape(value)+'</textarea></label>';
const check=(name,label,value)=>'<label class="checkbox"><input type="checkbox" name="'+name+'" '+(value?'checked':'')+'> '+label+'</label>';
function login() {
  return '<section class="panel login">'+heading('lock','管理员登录',config.siteName+' 管理后台')+'<form data-form="login">'+inputField('username','账户','admin','required autocomplete="username"')+inputField('password','密码','','required type="password" autocomplete="current-password"')+'<button class="button primary">登录</button><p class="form-status" role="status"></p></form></section>';
}
const homeFields=[['siteName','站点名称'],['siteNote','站点副标题'],['owner','主理人名字'],['avatar','头像图片地址'],['heroImage','首页主图地址'],['eyebrow','首页问候标签'],['heroFirst','标题第一行'],['heroEmphasis','标题第二行'],['tagline','首页说明'],['noteTitle','侧栏简介标题'],['bio','侧栏简介'],['quote','格言'],['quoteBy','格言署名']];
function repeatSetting(kind,value={}) {
  const block=kind==='block';
  return '<fieldset class="repeat-item" data-repeat="'+kind+'"><legend>'+(block?'内容区块':'导航链接')+'</legend>'+
    (block?inputField('title','标题',value.title)+area('body','内容（Markdown）',value.body,'rows="3"')+inputField('image','图片地址',value.image)+inputField('link','链接地址',value.link)+inputField('label','链接文字',value.label):
      inputField('label','链接名称',value.label,'required')+inputField('url','链接地址',value.url,'required'))+
    '<div class="admin-actions"><button type="button" class="button secondary" data-action="move-up" aria-label="上移">'+icon('arrow-up',16)+' 上移</button><button type="button" class="button secondary" data-action="remove-item">移除</button></div></fieldset>';
}
function settingsForm(s) {
  const mascot='<label>插画主题<select name="mascot"><option value="cat" '+(s.mascot==='cat'?'selected':'')+'>奶油猫咪</option><option value="pigeon" '+(s.mascot==='pigeon'?'selected':'')+'>软萌白鸽</option></select></label>';
  return '<form class="panel admin-form" data-form="settings"><div class="form-grid">'+mascot+homeFields.map(([key,label])=>inputField(key,label,s[key])).join('')+'</div>'+
    area('about','关于页面（Markdown）',s.about,'rows="8"')+check('comments','开放文章留言',s.comments)+
    '<div class="form-section"><h2>首页自定义区块</h2><div id="blocks">'+s.blocks.map(b=>repeatSetting('block',b)).join('')+'</div><button type="button" class="button secondary" data-action="add-block">'+icon('plus',17)+' 添加区块</button></div>'+
    '<div class="form-section"><h2>导航链接</h2><div id="links">'+s.links.map(b=>repeatSetting('link',b)).join('')+'</div><button type="button" class="button secondary" data-action="add-link">'+icon('plus',17)+' 添加链接</button></div>'+
    '<button class="button primary">保存配置</button><p role="status" class="form-status"></p></form>';
}
function dashboard(data) {
  const draftCount=(data.drafts||[]).length+data.posts.filter(p=>p.status==='draft').length;
  return heading('layout-dashboard','管理后台','管理文章、草稿、站点设置和读者留言。')+'<div class="admin-bar"><div class="filters" aria-label="后台栏目">'+[['posts','文章'],['drafts','草稿箱 '+draftCount],['settings','站点设置'],['comments','留言审核']].map(([key,label])=>'<button class="pill '+(adminTab===key?'selected':'')+'" data-admin-tab="'+key+'" aria-pressed="'+(adminTab===key)+'">'+label+'</button>').join('')+'</div><button class="button secondary" data-action="logout">'+icon('log-out',17)+' 退出</button></div><div id="admin-region">'+dashboardPanel(data)+'</div>';
}
function dashboardPanel(data) {
  if (adminTab==='settings') return settingsForm(data.config);
  if (adminTab==='drafts') return draftList(data);
  if (adminTab==='comments') return '<div class="panel admin-list">'+(data.comments.length ? data.comments.map(c=>'<div class="admin-row"><div><b>'+escape(c.name)+'</b> <small>'+escape(c.slug)+' · '+date(c.created_at)+'</small><p>'+escape(c.body)+'</p></div><div class="admin-actions"><button class="button secondary" data-comment="'+escape(c.id)+'" data-approve="'+Number(!c.approved)+'">'+(c.approved?'取消公开':'通过审核')+'</button><button class="icon-btn" data-delete-comment="'+escape(c.id)+'" aria-label="删除留言">'+icon('trash-2',17)+'</button></div></div>').join(''):'<p>目前没有留言。</p>')+'</div>';
  return '<div class="panel admin-list"><div class="admin-list-title"><h2>文章 · '+data.posts.length+'</h2><a class="button primary" href="/admin/new">'+icon('plus',17)+' 新建文章</a></div>'+data.posts.map(p=>'<div class="admin-row"><div><b>'+escape(p.title)+'</b><small>'+date(p.published_at)+' · '+(p.status==='published'?(p.published_at>new Date().toISOString().slice(0,10)?'定时发布':'已发布'):'草稿')+(p.locked?' · 密码保护':'')+(p.featured?' · 精选':'')+' · '+p.likes+' 赞</small></div><div class="admin-actions"><a class="button secondary" href="/admin/edit/'+escape(p.slug)+'">'+icon('pencil',16)+' 编辑</a><button class="icon-btn" data-delete-post="'+escape(p.slug)+'" aria-label="删除 '+escape(p.title)+'">'+icon('trash-2',17)+'</button></div></div>').join('')+'</div>';
}
function draftList(data) {
  const drafts=data.drafts||[];
  const draftRows=drafts.map(d=>'<div class="admin-row"><div><b>'+escape(d.title||'未命名草稿')+'</b><small>自动保存于 '+date(d.updated_at)+' '+escape(String(d.updated_at||'').slice(11,16))+(d.source_slug?' · 来自文章 '+escape(d.source_slug):' · 未发布文章')+'</small></div><div class="admin-actions"><a class="button secondary" href="/admin/draft/'+escape(d.id)+'">'+icon('pencil',16)+' 继续编辑</a><button class="icon-btn" data-delete-draft="'+escape(d.id)+'" aria-label="删除草稿 '+escape(d.title||'未命名草稿')+'">'+icon('trash-2',17)+'</button></div></div>').join('');
  const postDrafts=data.posts.filter(p=>p.status==='draft').map(p=>'<div class="admin-row"><div><b>'+escape(p.title||'未命名文章草稿')+'</b><small>文章草稿 · '+date(p.updated_at||p.published_at)+'</small></div><div class="admin-actions"><a class="button secondary" href="/admin/edit/'+escape(p.slug)+'">'+icon('pencil',16)+' 继续编辑</a></div></div>').join('');
  return '<div class="panel admin-list"><div class="admin-list-title"><h2>草稿 · '+(drafts.length+data.posts.filter(p=>p.status==='draft').length)+'</h2><a class="button primary" href="/admin/new">'+icon('plus',17)+' 新建草稿</a></div><p class="draft-intro">修改后会自动保存到云端，不会公开发布。要公开文章，请在编辑页面把状态改为“已发布”并点击“保存文章”。</p>'+draftRows+postDrafts+(!draftRows&&!postDrafts?'<p class="draft-empty">草稿箱还是空的，开始写一篇吧。</p>':'')+'</div>';
}
function editPost(p={},draftId=crypto.randomUUID(),sourceSlug='') {
  const existing=!!sourceSlug;
  const status=p.status || 'draft';
  return '<a class="text-link article-back" href="/admin">← 返回管理后台</a>'+heading('pencil',existing?'编辑文章':p.title?'继续编辑草稿':'新建草稿')+'<form class="panel admin-form" data-form="post" data-draft-id="'+escape(draftId)+'" data-source-slug="'+escape(sourceSlug)+'" data-post-slug="'+escape(existing?sourceSlug:'')+'"><div class="form-grid">'+
    inputField('title','标题',p.title,'required maxlength="200"')+inputField('slug','网址别名',p.slug,existing?'required readonly':'required pattern="[a-z0-9][a-z0-9\\-]{0,99}" placeholder="my-first-post"')+
    inputField('category','分类',p.category)+inputField('tags','标签（逗号分隔）',p.tags?.join(', '))+
    inputField('published_at','发布日期',p.published_at||new Date().toISOString().slice(0,10),'type="date" required')+
    '<label>发布状态<select name="status"><option value="draft" '+(status==='draft'?'selected':'')+'>草稿（不公开）</option><option value="published" '+(status==='published'?'selected':'')+'>已发布</option></select></label>'+
    inputField('cover','封面图片地址',p.cover)+inputField('audio','音乐地址',p.audio)+inputField('video','视频地址',p.video)+
    inputField('newPassword',p.locked?'更换文章密码（留空保留）':'文章密码（可选）','','type="password" minlength="6" maxlength="200" autocomplete="new-password"')+'<p class="draft-intro">出于安全考虑，文章密码不会存入草稿。保存文章时请重新输入密码。</p>'+
    '</div><div class="admin-actions">'+check('autoplay','打开文章时尝试播放音乐',p.autoplay)+check('featured','标为精选',p.featured)+(p.locked?check('clearPassword','移除文章密码',false):'')+'</div>'+
    area('summary','摘要',p.summary,'rows="3" maxlength="600"')+
    '<div class="editor-heading"><span>正文</span><small>支持完整 Markdown、数学公式、代码高亮和剧透语法</small></div>'+editorToolbar()+
    '<div class="online-editor"><div class="code-editor-column"><label class="editor-input-label" for="post-body">Markdown 源码</label><textarea id="post-body-fallback" data-editor-source name="body" maxlength="200000" class="editor" placeholder="# 写下你的故事…" spellcheck="false">'+escape(p.body||'')+'</textarea><div class="code-editor-mount" id="markdown-editor"></div></div><section class="preview-pane" aria-label="实时预览"><div class="preview-label">实时预览</div><div class="markdown preview" id="md-preview"></div></section></div>'+editorHelp()+'<div class="draft-save-row"><button type="button" class="button secondary" data-action="save-draft">'+icon('check',16)+' 手动保存草稿</button><span class="draft-save-status" role="status" aria-live="polite">自动保存已开启</span></div><button class="button primary">保存文章</button><p role="status" class="form-status"></p></form>';
}
function editorToolbar(){
  return '<div class="editor-toolbar" role="group" aria-label="Markdown 工具栏">'+
    [['bold','粗体'],['italic','斜体'],['heading','标题'],['quote','引用'],['ul','无序列表'],['ol','有序列表'],['task','待办'],['link','链接'],['image','图片'],['code','代码'],['table','表格'],['spoiler','黑幕'],['math','公式'],['mermaid','流程图']].map(([action,label])=>'<button type="button" class="button secondary editor-tool" data-insert="'+action+'" title="'+label+'">'+label+'</button>').join('')+
    '<span class="toolbar-spacer"></span><button type="button" class="button secondary" data-action="import-md">'+icon('book-open',16)+' 导入 .md</button><input type="file" id="md-file" accept=".md,.markdown,text/markdown,text/plain" hidden><button type="button" class="button secondary" data-action="source" aria-pressed="false">只看源码</button><button type="button" class="button secondary" data-action="preview" aria-pressed="false">只看预览</button></div>';
}
function editorHelp(){return '<details class="editor-reference"><summary>Markdown 扩展语法与帮助</summary><div class="reference-grid"><code>~~删除线~~　==高亮==　!!点击揭晓!!</code><code>++插入++　H~2~O　x^2^　:smile:</code><code>:::note 提示\n提示内容\n:::</code><code>:::warning 注意\n注意内容\n:::</code><code>:::details 展开阅读\n折叠的内容\n:::</code><code>文字 {#自定义编号 .自定义样式}</code><code>*[HTML]: 超文本标记语言\n\nHTML 支持缩写注释。</code><code>$$\n\\sum_{i=1}^n i\n$$\n\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`</code><code>![图片描述](图片地址 "可选标题")</code></div><p class="reference-note">正文支持安全清理后的 HTML；快捷键 Ctrl/⌘+B、Ctrl/⌘+I、Ctrl/⌘+K 可插入常用格式。</p></details>';}
const notFound=()=>heading('book-open','没有找到这个页面','可以从首页继续阅读。')+'<a class="button primary" href="/">返回首页</a>';

async function renderRoute({focus=false}={}) {
  const id=++routeId, path=location.pathname.replace(/\/$/,'')||'/', query=new URLSearchParams(location.search);
  const title=nav.find(x=>x[0]===path)?.[2];
  document.title=path==='/'?config.siteName+' · '+config.siteNote:(title||'Glog')+' · '+config.siteName;
  articleData=null;
  if (path.startsWith('/post/') || path==='/about' || (path==='/' && config.blocks.length) || path==='/admin/new' || path.startsWith('/admin/edit/') || path.startsWith('/admin/draft/')) {
    ({renderMarkdown,renderDiagrams} = await import('./markdown.js'));
    if (id!==routeId) return;
  }
  let content;
  if (path==='/') content=home();
  else if (path==='/posts') {
    const tag=query.get('tag')||'';
    content=heading('notebook-pen',tag?'标签 · '+tag:'所有文章','日常、灵感与认真收藏的片刻。')+'<div id="list-region">'+listing(false,tag)+'</div>';
  } else if (path==='/archive') content=archive();
  else if (path==='/about') content=heading('user-round','关于 '+config.owner)+
    '<article class="panel about-page">'+image(config.avatar,config.owner,'class="about-avatar"')+'<div class="markdown">'+renderMarkdown(config.about,{prefix:'about'}).html+'</div></article>';
  else if (/^\/post\/[a-z0-9-]+$/.test(path) || path==='/admin' || path==='/admin/new' || /^\/admin\/edit\/[a-z0-9-]+$/.test(path) || /^\/admin\/draft\/[a-f0-9-]{36}$/.test(path)) {
    layout(path,'<p class="loading" role="status">正在加载…</p>');
    try {
      if (path.startsWith('/post/')) {
        const slug=path.split('/').at(-1);
        const sample=!online&&samples.find(p=>p.slug===slug);
        const data=sample ? {post:{...sample,likes:0},comments:[]} : await api('/api/posts/'+slug);
        if(id!==routeId)return;
        articleData=data;
        document.title=data.post.title+' · '+config.siteName;
        content=articleHtml(data);
      } else if(path==='/admin') {
        dashboardData=await api('/api/admin/dashboard');
        content=dashboard(dashboardData);
      } else if(path==='/admin/new') {
        content=editPost({},crypto.randomUUID());
      } else if(path.startsWith('/admin/edit/')) {
        const data=await api('/api/admin/posts/'+path.split('/').at(-1));
        content=editPost(data.post,crypto.randomUUID(),data.post.slug);
      } else {
        const data=await api('/api/admin/drafts/'+path.split('/').at(-1));
        content=editPost(data.draft,data.draft.id,data.draft.source_slug);
      }
    } catch (e) {
      content=e.status===401 && path.startsWith('/admin') ? login() : e.status===404 ? notFound() : '<div class="panel empty"><p>'+escape(e.status?e.message:'暂时无法连接服务。请确认 Worker 正在运行。')+'</p><button class="button secondary" data-action="retry">重试</button></div>';
    }
  } else content=notFound();
  if (id!==routeId) return;
  layout(path,content); attachAudio();
  if(renderDiagrams) renderDiagrams(app);
  initializeEditor();
  if(focus) document.querySelector('#content').focus({preventScroll:true});
  if(location.hash) {
    const target=document.getElementById(location.hash.slice(1));
    if(target) target.scrollIntoView();
  }
}
function go(url) {
  const activeDraft=app.querySelector('form[data-form="post"]');
  if(activeDraft?.dataset.draftDirty==='true') scheduleDraftSave(activeDraft,{immediate:true});
  history.pushState({},'',url);
  filter='全部'; page=1; menuOpen=false;
  window.scrollTo(0,0);
  editorPreviewTimer && clearTimeout(editorPreviewTimer);
  editorPreviewTimer=0;
  renderRoute({focus:true});
}
function toast(message) {
  const node=app.querySelector('.toast');
  if(!node)return;
  node.textContent=message;
  node.hidden=false;
  setTimeout(()=>{node.hidden=true;},3500);
}
function showResults() {
  const terms=searchQuery.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches=posts.filter(p=>terms.every(t=>[p.title,p.summary,p.category,...p.tags].join(' ').toLocaleLowerCase().includes(t))).slice(0,12);
  document.querySelector('#search-results').innerHTML=matches.length ? matches.map(p=>'<a href="'+postHref(p)+'">'+icon(p.locked?'lock':'book-open',18)+'<span><b>'+escape(p.title)+'</b><small>'+escape(p.category||'随笔')+' · '+date(p.published_at)+'</small></span>'+icon('chevron-right',17)+'</a>').join(''):'<p>没有找到匹配的文章。</p>';
}
function openSearch() {
  const dialog=app.querySelector('dialog');
  dialog.showModal();
  const field=dialog.querySelector('input');
  field.value=searchQuery;
  showResults(); field.focus();
}
function updateListing() {
  const region=document.querySelector('#list-region');
  const current=location.pathname==='/' ;
  if (region) region.innerHTML=listing(current,new URLSearchParams(location.search).get('tag')||'');
}
app.addEventListener('click',async e=>{
  const markdownSpoiler=e.target.closest('.md-spoiler');
  if(markdownSpoiler) {
    markdownSpoiler.classList.toggle('revealed');
    markdownSpoiler.setAttribute('aria-label',markdownSpoiler.classList.contains('revealed')?'剧透内容':'剧透内容，点击显示');
  }
  const link=e.target.closest('a[href]');
  if(link&&!link.target&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.button===0) {
    const url=new URL(link.href,location.href);
    if(url.origin===location.origin && !url.hash && !['/rss.xml','/sitemap.xml'].includes(url.pathname)) {e.preventDefault();go(url.pathname+url.search);return;}
  }
  const button=e.target.closest('button');
  if(!button)return;
  const {action,filter:category,page:pageNumber,adminTab:tab,comment,approve,deleteComment,deletePost,deleteDraft}=button.dataset;
  if (category) { filter=category; page=1; updateListing(); [...app.querySelectorAll('[data-filter]')].find(x=>x.dataset.filter===category)?.focus(); }
  if (pageNumber) { page=Number(pageNumber); updateListing(); document.querySelector('#content').focus(); window.scrollTo(0,0); }
  if (tab && dashboardData) {adminTab=tab; document.querySelector('#admin-region').innerHTML=dashboardPanel(dashboardData); app.querySelectorAll('[data-admin-tab]').forEach(x=>{x.classList.toggle('selected',x.dataset.adminTab===tab);x.setAttribute('aria-pressed',String(x.dataset.adminTab===tab));});}
  try {
    if (action==='search') openSearch();
    if (action==='close-search') app.querySelector('dialog').close();
    if (action==='theme') {
      const current=document.documentElement.dataset.theme;
      const theme=current==='dark'?'light':'dark';
      document.documentElement.dataset.theme=theme; localStorage.setItem('glog-theme',theme);
      if(codeEditorView&&editorThemeCompartment) codeEditorView.dispatch({effects:editorThemeCompartment.reconfigure(editorTheme(theme==='dark'))});
      button.innerHTML=icon(theme==='dark'?'moon':'sun',20);
    }
    if (action==='menu') {
      menuOpen=!menuOpen; app.querySelector('.sidebar').classList.toggle('open',menuOpen);
      button.setAttribute('aria-expanded',String(menuOpen)); button.innerHTML=icon(menuOpen?'x':'menu');
    }
    if(action==='retry') renderRoute();
    if(action==='save-draft') await persistDraft(button.closest('form[data-form="post"]'),{manual:true});
    if(action==='play-audio') {await app.querySelector('.audio-box audio').play();button.hidden=true;}
    if(action==='like') {
      if(!online) {toast('请启动 Worker 后点赞。');return;}
      button.disabled=true;
      try {
        const result=await api('/api/posts/'+button.dataset.slug+'/like','POST');
        button.querySelector('span').textContent=result.likes;
        if(articleData){articleData.liked=true; articleData.post.likes=result.likes;}
      } catch(error) {button.disabled=false;throw error;}
    }
    if(action==='logout') {await api('/api/admin/logout','POST');dashboardData=null;go('/admin');}
    if(action==='add-block'||action==='add-link') {
      const block=action==='add-block', target=document.querySelector(block?'#blocks':'#links');
      if(target.children.length >= (block?30:20)){toast('已达到可添加的数量。');return;}
      target.insertAdjacentHTML('beforeend',repeatSetting(block?'block':'link')); target.lastElementChild.querySelector('input').focus();
    }
    if(action==='remove-item') button.closest('fieldset').remove();
    if(action==='move-up') {const row=button.closest('fieldset'); if(row.previousElementSibling){row.parentNode.insertBefore(row,row.previousElementSibling);button.focus();}}
    if(action==='import-md') document.querySelector('#md-file').click();
    if(action==='preview') {
      const editor=document.querySelector('.online-editor');
      editor?.classList.remove('source-only');
      editor?.classList.toggle('preview-only');
      button.setAttribute('aria-pressed',String(editor?.classList.contains('preview-only')));
      app.querySelector('[data-action="source"]')?.setAttribute('aria-pressed','false');
    }
    if(action==='source') {
      const editor=document.querySelector('.online-editor');
      editor?.classList.remove('preview-only');
      editor?.classList.toggle('source-only');
      button.setAttribute('aria-pressed',String(editor?.classList.contains('source-only')));
      app.querySelector('[data-action="preview"]')?.setAttribute('aria-pressed','false');
    }
    if(comment || deleteComment || deletePost || deleteDraft) {
      if((deleteComment||deletePost||deleteDraft)&&!confirm('确定删除这条内容？'))return;
      if(deletePost) await api('/api/admin/posts/'+deletePost,'DELETE');
      else if(deleteDraft) await api('/api/admin/drafts/'+deleteDraft,'DELETE');
      else await api('/api/admin/comments/'+(comment||deleteComment),comment?'PATCH':'DELETE',{approved:approve==='1'});
      if(deletePost) await refreshSite();
      dashboardData=await api('/api/admin/dashboard');
      document.querySelector('#admin-region').innerHTML=dashboardPanel(dashboardData);
      toast('已更新。');
    }
  } catch(e) { toast(e.message); }
});
app.addEventListener('input',e=>{
  if(e.target.id==='search-input'){searchQuery=e.target.value;showResults();}
  const draft=e.target.closest?.('form[data-form="post"]');
  if(draft) scheduleDraftSave(draft);
});
app.addEventListener('change',e=>{
  const draft=e.target.closest?.('form[data-form="post"]');
  if(draft) scheduleDraftSave(draft);
});
app.addEventListener('keydown',e=>{
  const spoiler=e.target.closest?.('.md-spoiler');
  if(spoiler&&(e.key==='Enter'||e.key===' ')) {e.preventDefault();spoiler.click();return;}
});
app.addEventListener('click',e=>{
  const tool=e.target.closest('[data-insert]');
  if(!tool)return;
  const editor=document.querySelector('[data-editor-source]');
  if(!editor)return;
  const templates={bold:['**','**','粗体文字'],italic:['*','*','斜体文字'],heading:['## ','','小标题'],quote:['> ','','引用文字'],ul:['- ','','列表项'],ol:['1. ','','列表项'],task:['- [ ] ','','待办事项'],link:['[','](https://example.com)','链接文字'],image:['![','](https://example.com/image.gif)','图片描述'],code:['`','`','代码'],table:['| 列 1 | 列 2 |\n| --- | --- |\n| 单元格 | 单元格 |','',''],spoiler:['!!','!!','点击查看的内容'],math:['$','$','\\LaTeX'],mermaid:['```mermaid\n','\n```','flowchart LR\n  A[开始] --> B[结束]']};
  const [before,after,placeholder]=templates[tool.dataset.insert];
  if(codeEditorView) {
    const {from,to}=codeEditorView.state.selection.main;
    const selected=codeEditorView.state.doc.sliceString(from,to)||placeholder;
    codeEditorView.dispatch({changes:{from,to,insert:before+selected+after},selection:{anchor:from+before.length,head:from+before.length+selected.length},scrollIntoView:true,userEvent:'input'});
    codeEditorView.focus();
    return;
  }
  const start=editor.selectionStart,end=editor.selectionEnd;
  const selected=editor.value.slice(start,end)||placeholder;
  editor.setRangeText(before+selected+after,start,end,'select');
  editor.focus();
  editor.setSelectionRange(start+before.length,start+before.length+selected.length);
  editor.dispatchEvent(new Event('input',{bubbles:true}));
});
app.addEventListener('change',async e=>{
  if(e.target.name==='mascot') {
    const variant=e.target.value==='pigeon'?'pigeon':'cat';
    const form=e.target.form;
    const avatar=form.elements.avatar, hero=form.elements.heroImage;
    const avatars=['/art/avatar.webp','/art/pigeon-avatar.svg'];
    const heroes=['/art/hero.webp','/art/pigeon-hero.svg'];
    if(avatars.includes(avatar.value)) avatar.value=variant==='pigeon'?avatars[1]:avatars[0];
    if(heroes.includes(hero.value)) hero.value=variant==='pigeon'?heroes[1]:heroes[0];
  }
  if(e.target.id!=='md-file'||!e.target.files?.[0])return;
  const file=e.target.files[0];
  if(file.size>800000){toast('Markdown 文件过大。');return;}
  const text=await file.text();
  if(text.length>200000){toast('正文最多 200,000 个字符。');return;}
  if(codeEditorView) {
    codeEditorView.dispatch({changes:{from:0,to:codeEditorView.state.doc.length,insert:text}});
    codeEditorView.focus();
  } else e.target.form.elements.body.value=text;
  toast('Markdown 已导入。');
});
app.addEventListener('submit',async e=>{
  const form=e.target;
  const kind=form.dataset.form;
  if(!kind)return;
  e.preventDefault();
  const fields=Object.fromEntries(new FormData(form));
  const status=form.querySelector('.form-status');
  const button=form.querySelector('button:not([type]),button[type=submit]');
  if(button)button.disabled=true;
  status.textContent='';
  try {
    if(kind==='login'){await api('/api/admin/login','POST',fields);await renderRoute();}
    if(kind==='unlock'){
      const id=routeId;
      const data=await api('/api/posts/'+form.dataset.slug+'/unlock','POST',fields);
      if(id===routeId){articleData=data;layout(location.pathname,articleHtml(data));attachAudio();if(renderDiagrams)renderDiagrams(app);document.querySelector('#content').focus();}
    }
    if(kind==='comment'){
      await api('/api/posts/'+form.dataset.slug+'/comments','POST',fields);
      form.reset();status.textContent='留言已提交，审核通过后会公开显示。';
    }
    if(kind==='settings'){
      const collect=kind=>[...form.querySelectorAll('[data-repeat="'+kind+'"]')].map(row=>Object.fromEntries([...row.querySelectorAll('input,textarea')].map(el=>[el.name,el.value])));
      await api('/api/admin/settings','PUT',{...fields,comments:form.elements.comments.checked,blocks:collect('block'),links:collect('link')});
      await refreshSite();await renderRoute();toast('站点配置已保存。');
    }
    if(kind==='post'){
      clearTimeout(draftSaveTimer);
      form.dataset.promoting='true';
      await draftSaveQueue.catch(()=>{});
      const current=Object.fromEntries(new FormData(form));
      const slug=form.dataset.postSlug;
      await api('/api/admin/posts'+(slug?'/'+slug:''),slug?'PUT':'POST',{...current,draftId:form.dataset.draftId,tags:String(current.tags||'').split(/[,，]/),autoplay:!!form.elements.autoplay.checked,featured:!!form.elements.featured.checked,clearPassword:!!form.elements.clearPassword?.checked});
      await refreshSite();go('/admin');toast('文章已保存。');
    }
  } catch(e) {
    if(kind==='post') {
      form.dataset.promoting='false';
      scheduleDraftSave(form,{immediate:true});
    }
    status.textContent=e.message;
  }
  finally { if(button)button.disabled=false; }
});
window.addEventListener('popstate',()=>{const draft=app.querySelector('form[data-form="post"]');if(draft?.dataset.draftDirty==='true')scheduleDraftSave(draft,{immediate:true});filter='全部';page=1;menuOpen=false;renderRoute();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){const draft=app.querySelector('form[data-form="post"]');if(draft?.dataset.draftDirty==='true')scheduleDraftSave(draft,{immediate:true});}});
window.addEventListener('keydown',e=>{
  if((e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey||e.key.toLowerCase()==='k'&&(e.ctrlKey||e.metaKey))&&!e.target.closest?.('input,textarea,select,[contenteditable]')&&!app.querySelector('dialog[open]')){e.preventDefault();openSearch();}
  if(e.key==='Escape'&&menuOpen){menuOpen=false;app.querySelector('.sidebar')?.classList.remove('open');const b=app.querySelector('.mobile-menu');if(b){b.innerHTML=icon('menu');b.setAttribute('aria-expanded','false');b.focus();}}
});
await refreshSite().catch(()=>{});
await renderRoute();



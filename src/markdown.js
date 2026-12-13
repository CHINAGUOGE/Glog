import { safeUrl } from './urls.js';
import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import deflist from 'markdown-it-deflist';
import sub from 'markdown-it-sub';
import sup from 'markdown-it-sup';
import mark from 'markdown-it-mark';
import ins from 'markdown-it-ins';
import tasks from 'markdown-it-task-lists';
import { full as emoji } from 'markdown-it-emoji';
import container from 'markdown-it-container';
import abbr from 'markdown-it-abbr';
import attrs from 'markdown-it-attrs';
import multimdTable from 'markdown-it-multimd-table';
import DOMPurify from 'dompurify';
import katex from 'katex';
import hljs from 'highlight.js/lib/common';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github-dark.css';

const md = new MarkdownIt({
  html: true, linkify: true, typographer: true,
  highlight(source, language) {
    return language && hljs.getLanguage(language)
      ? hljs.highlight(source,{language,ignoreIllegals:true}).value : '';
  },
});
md.utils.assign ||= Object.assign;
md.use(footnote).use(deflist).use(sub).use(sup).use(mark).use(ins).use(tasks).use(emoji).use(abbr)
  .use(multimdTable, { rowspan: true, colspan: true, multiline: true, headerless: true })
  .use(attrs, { allowedAttributes: ['class', 'id', 'title', 'width', 'height', 'align', /^aria-[a-z-]+$/] })
  .use(container, 'note', {
    render(tokens, index) {
      if (tokens[index].nesting === 1) return '<aside class="md-callout md-callout-note">';
      if (tokens[index].nesting === -1) return '</aside>';
      return '';
    }
  })
  .use(container, 'warning', {
    render(tokens, index) {
      if (tokens[index].nesting === 1) return '<aside class="md-callout md-callout-warning">';
      if (tokens[index].nesting === -1) return '</aside>';
      return '';
    }
  })
  .use(container, 'details', {
    render(tokens, index) {
      const title=md.utils.escapeHtml(tokens[index].info.trim().replace(/^details\s*/,'') || '展开阅读');
      if (tokens[index].nesting === 1) return '<details class="md-details"><summary>'+title+'</summary><div class="md-details-body">';
      if (tokens[index].nesting === -1) return '</div></details>';
      return '';
    }
  });

md.inline.ruler.before('emphasis', 'spoiler', (state, silent) => {
  const start = state.pos;
  if (state.src.slice(start, start + 2) !== '!!') return false;
  const end = state.src.indexOf('!!', start + 2);
  if (end < 0 || end === start + 2) return false;
  if (!silent) {
    const token = state.push('spoiler', 'span', 0);
    token.content = state.src.slice(start + 2, end);
    token.markup = '!!';
  }
  state.pos = end + 2;
  return true;
});
md.renderer.rules.spoiler = (tokens, index) => '<span class="md-spoiler" tabindex="0" role="button" aria-label="剧透内容，点击显示">' + md.utils.escapeHtml(tokens[index].content) + '</span>';

function math(source, displayMode) {
  return katex.renderToString(source,{displayMode,throwOnError:false,trust:false});
}
md.inline.ruler.before('escape','math_inline',(state,silent)=>{
  const tail=state.src.slice(state.pos);
  const dollar=tail.match(/^\$(?![\s$])((?:\\.|[^$\\\n])+?)\$(?![\d$])/);
  const parenthesized=tail.match(/^\\\(([^\n]+?)\\\)/);
  const match=dollar||parenthesized;
  const content=dollar?.[1] ?? parenthesized?.[1];
  if (!match || !content || /\s$/.test(content)) return false;
  if (!silent) state.push('math_inline','math',0).content=content;
  state.pos+=match[0].length;
  return true;
});
md.renderer.rules.math_inline=(tokens,i)=>math(tokens[i].content,false);
const originalFence=md.renderer.rules.fence;
md.renderer.rules.fence=(tokens,i,options,env,self)=>{
  const token=tokens[i], kind=token.info.trim();
  if (kind==='math') return math(token.content,true);
  if (kind==='mermaid') return '<pre class="mermaid">'+md.utils.escapeHtml(token.content)+'</pre>';
  if (['video','audio'].includes(kind)) {
    const src=safeUrl(token.content.trim());
    return src ? '<'+kind+' controls preload="metadata" src="'+md.utils.escapeHtml(src)+'"></'+kind+'>' : '';
  }
  return originalFence(tokens,i,options,env,self);
};
md.block.ruler.before('fence','display_math',(state,start,end,silent)=>{
  const line=i=>state.src.slice(state.bMarks[i]+state.tShift[i],state.eMarks[i]);
  const startLine=line(start).trim();
  const opener=startLine.startsWith('$$')?'$$':startLine==='\\['?'\\[':'';
  const closer=opener==='$$'?'$$':'\\]';
  if (!opener) return false;
  let stop=start, value=startLine.slice(opener.length);
  if (value.endsWith(closer) && value.length>closer.length) value=value.slice(0,-closer.length);
  else {
    while (++stop<end && line(stop).trim()!==closer) value+='\n'+line(stop);
    if (stop===end) return false;
  }
  if (!silent) {
    const token=state.push('display_math','math',0);
    token.block=true;
    token.content=value.trim();
    state.line=stop+1;
  }
  return true;
},{alt:['paragraph','reference','blockquote','list']});
md.renderer.rules.display_math=(tokens,i)=>math(tokens[i].content,true);

export function renderMarkdown(source, {articleTitle='', prefix='md'} = {}) {
  const env = {docId:prefix};
  const tokens=md.parse(source || '',env);
  const headings=[];
  const repeatedTitle=tokens[0]?.tag==='h1' && tokens[1]?.content.trim()===articleTitle.trim() && articleTitle;
  if (repeatedTitle) tokens.splice(0,3);
  for (const [i,token] of tokens.entries()) {
    if (token.type!=='heading_open') continue;
    const id=token.attrGet('id') || prefix+'-section-'+(headings.length+1), title=tokens[i+1]?.content || '';
    token.attrSet('id',id);
    headings.push({id,title,level:Number(token.tag.slice(1))});
  }
  const rendered=md.renderer.render(tokens,md.options,env);
  return {html:DOMPurify.sanitize(rendered),headings};
}

let mermaidInstance;
let diagramQueue = Promise.resolve();
export function renderDiagrams(root) {
  const nodes=[...root.querySelectorAll('.mermaid')].filter(node=>!node.dataset.rendered);
  if (!nodes.length) return Promise.resolve();
  diagramQueue=diagramQueue.then(async()=>{
    if (!mermaidInstance) {
      const imported=await import('mermaid');
      mermaidInstance=imported.default;
      mermaidInstance.initialize({startOnLoad:false,securityLevel:'strict',theme:'neutral'});
    }
    const ready=nodes.filter(node=>node.isConnected&&!node.dataset.rendered);
    if (!ready.length) return;
    ready.forEach(node=>{node.dataset.rendered='true';});
    try {
      await mermaidInstance.run({nodes:ready});
    } catch(error) {
      ready.forEach(node=>{
        node.dataset.rendered='error';
        node.textContent='图表语法暂时无法渲染，请检查 Mermaid 源码。';
      });
      console.warn('Mermaid diagram render failed.',error);
    }
  });
  return diagramQueue;
}


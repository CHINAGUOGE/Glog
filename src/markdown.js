import { safeUrl } from './urls.js';
import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import deflist from 'markdown-it-deflist';
import sub from 'markdown-it-sub';
import sup from 'markdown-it-sup';
import mark from 'markdown-it-mark';
import ins from 'markdown-it-ins';
import tasks from 'markdown-it-task-lists';
import katex from 'katex';
import hljs from 'highlight.js/lib/common';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github-dark.css';

const md = new MarkdownIt({
  html: false, linkify: true, typographer: true,
  highlight(source, language) {
    return language && hljs.getLanguage(language)
      ? hljs.highlight(source,{language,ignoreIllegals:true}).value : '';
  },
}).use(footnote).use(deflist).use(sub).use(sup).use(mark).use(ins).use(tasks);

function math(source, displayMode) {
  return katex.renderToString(source,{displayMode,throwOnError:false,trust:false});
}
md.inline.ruler.before('escape','math_inline',(state,silent)=>{
  const tail=state.src.slice(state.pos);
  const match=tail.match(/^\$(?![\s$])((?:\\.|[^$\\\n])+?)\$(?![\d$])/);
  if (!match || /\s$/.test(match[1])) return false;
  if (!silent) state.push('math_inline','math',0).content=match[1];
  state.pos+=match[0].length;
  return true;
});
md.renderer.rules.math_inline=(tokens,i)=>math(tokens[i].content,false);
const originalFence=md.renderer.rules.fence;
md.renderer.rules.fence=(tokens,i,options,env,self)=>{
  const token=tokens[i], kind=token.info.trim();
  if (kind==='math') return math(token.content,true);
  if (['video','audio'].includes(kind)) {
    const src=safeUrl(token.content.trim());
    return src ? '<'+kind+' controls preload="metadata" src="'+md.utils.escapeHtml(src)+'"></'+kind+'>' : '';
  }
  return originalFence(tokens,i,options,env,self);
};
md.block.ruler.before('fence','display_math',(state,start,end,silent)=>{
  const line=i=>state.src.slice(state.bMarks[i]+state.tShift[i],state.eMarks[i]);
  const startLine=line(start).trim();
  if (!startLine.startsWith('$$')) return false;
  let stop=start, value=startLine.slice(2);
  if (value.endsWith('$$') && value.length>2) value=value.slice(0,-2);
  else {
    while (++stop<end && line(stop).trim()!=='$$') value+='\n'+line(stop);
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
    const id=prefix+'-section-'+(headings.length+1), title=tokens[i+1]?.content || '';
    token.attrSet('id',id);
    headings.push({id,title,level:Number(token.tag.slice(1))});
  }
  return {html:md.renderer.render(tokens,md.options,env),headings};
}


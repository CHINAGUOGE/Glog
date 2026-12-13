import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

const browser = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.window = browser.window;
globalThis.document = browser.window.document;
globalThis.Node = browser.window.Node;
const vite = await createServer({server:{middlewareMode:true},appType:'custom'});
const { renderMarkdown } = await vite.ssrLoadModule('/src/markdown.js');
test.after(async()=>{await vite.close();browser.window.close();});

test('renders common Markdown and extended syntax', () => {
  const { html, headings } = renderMarkdown([
    '# Notes',
    '',
    '- [x] Done',
    '- [ ] Next',
    '',
    '| Name | Value |',
    '| --- | --- |',
    '| A | B |',
    '',
    '~~old~~ ==marked== ++added++ x^2^ H~2~O :smile:',
    '',
    'Spoiler: !!click to reveal!!',
    '',
    'Inline math \\(E=mc^2\\) and $a^2+b^2=c^2$.',
    '',
    ':::note Remember',
    'A callout.',
    ':::',
    '',
    ':::details More',
    'Hidden details.',
    ':::',
    '',
    '![Pigeon](https://example.com/pigeon.gif)',
  ].join('\n'), { prefix: 'test' });

  assert.equal(headings[0].title, 'Notes');
  assert.match(html, /id="test-section-1"/);
  assert.match(html, /task-list-item/);
  assert.match(html, /<table>/);
  assert.match(html, /class="md-spoiler"/);
  assert.match(html, /class="md-callout md-callout-note"/);
  assert.match(html, /class="md-details"/);
  assert.match(html, /https:\/\/example\.com\/pigeon\.gif/);
  assert.match(html, /class="katex"/);
  assert.match(html, /&lt;|class="emoji"|😄/);
});

test('renders MultiMarkdown cell spans and multiline cells',()=>{
  const {html}=renderMarkdown([
    '|             | Grouping ||',
    'First Header  | Second Header | Third Header |',
    ' ------------ | :-----------: | -----------: |',
    'Content       | Long Cell ||',
    'Content       | Cell | Cell |',
    '',
    '| Multi | Line | \\',
    '| Cell | Cell |',
  ].join('\n'));
  assert.match(html,/colspan="2"/);
  assert.match(html,/Multi[\s\S]*Line/);
});

test('renders display math with both supported delimiter styles',()=>{
  const {html}=renderMarkdown('$$\n\\int_0^1 x^2 \\, dx\n$$\n\n\\[\n\\frac{1}{2}\n\\]');
  assert.equal((html.match(/class="katex-display"/g)||[]).length,2);
});

test('sanitizes raw HTML and event-handler Markdown attributes', () => {
  const { html } = renderMarkdown([
    '<script>alert(1)</script><img src="x" onerror="alert(1)"><b>safe</b>',
    '',
    'Click {onclick="alert(1)" .notice}',
  ].join('\n'));

  assert.doesNotMatch(html, /<script|onerror|onclick/i);
  assert.match(html, /<b>safe<\/b>/);
});

test('leaves Mermaid diagram source ready for client rendering', () => {
  const { html } = renderMarkdown('```mermaid\nflowchart LR\n  A --> B\n```');
  assert.match(html, /<pre class="mermaid">flowchart LR/);
});

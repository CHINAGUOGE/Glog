export const defaults = {
  siteName: 'Glog', siteNote: '日常收藏家', owner: 'Glog',
  mascot: 'cat', avatar: '/art/avatar.webp', heroImage: '/art/hero.webp',
  eyebrow: '欢迎来到我的小世界', heroFirst: '你好呀，', heroEmphasis: '我是 Glog',
  tagline: '在这里收集日常、灵感，还有一点点小浪漫。',
  noteTitle: '关于这个角落', bio: '喜欢猫、咖啡和慢下来的日子。这里是我的线上手帐，也是留给自己的小小角落。',
  quote: '把平凡的日子，过成喜欢的样子。', quoteBy: 'Glog',
  about: '## 你好呀 👋\n\n我是 Glog，很高兴在这里遇见你。\n\n我在这间小屋里收藏文字、照片、音乐和所有值得留念的瞬间。',
  blocks: [], links: [], comments: true,
};

export const samples = [
  {slug:'little-things', title:'把日子过成一首小诗', summary:'今天的天空很好看。记录一些微不足道，却想留住的瞬间。', category:'生活随笔', tags:['日常','摄影'], cover:'/art/sunset.webp', published_at:'2026-12-10', featured:1, body:'# 把日子过成一首小诗\n\n傍晚回家的路上，天空忽然变成了橘子汽水的颜色。屋顶上那只小猫抬头看了一眼，随后又闭上了眼睛。\n\n> 幸福有时候只是一小段回家的路。\n\n## 今天收集到的小事\n\n- 橱窗里暖暖的灯光\n- 一杯刚刚好的热茶\n- 晚风送来的桂花香\n\n写下来，就好像把它们轻轻夹进了书里。'},
  {slug:'slow-morning', title:'周末慢生活指南', summary:'一杯咖啡、一本没读完的书，和一个不用设闹钟的早晨。', category:'生活随笔', tags:['日常','手帐'], cover:'/art/desk.webp', published_at:'2026-12-06', body:'# 周末慢生活指南\n\n把闹钟关掉，从泡一杯咖啡开始。\n\n## 周末清单\n\n- [x] 泡一杯咖啡\n- [ ] 读完桌上那本书\n- [ ] 散步，顺便买花'},
  {slug:'midnight-playlist', title:'适合深夜听的歌', summary:'戴上耳机，在夜色里漫游一会儿。把今天的心情交给旋律。', category:'灵感碎片', tags:['音乐','夜晚'], cover:'/art/night.webp', published_at:'2026-12-01', body:'# 适合深夜听的歌\n\n留一盏小灯，坐在窗边，听一会儿很轻的音乐。\n\n## 今晚的声音\n\n钢琴、细雨，还有客厅里滴答走动的时钟。'},
  {slug:'markdown-notes', title:'在 Glog 写 Markdown', summary:'从待办清单、数学公式到脚注，用喜欢的方式写作。', category:'技术笔记', tags:['Markdown','写作'], cover:'', published_at:'2026-11-25', body:'# 在 Glog 写 Markdown\n\n- [x] 任务列表\n- [ ] 继续写作\n\n| 功能 | 示例 |\n| --- | --- |\n| 公式 | $E=mc^2$ |\n| 样式 | ~~删除~~ 和 ==标记== |\n\n脚注也支持。[^1]\n\n[^1]: 一条小小的注释。\n\n```js\nconsole.log("Hello, Glog!");\n```'},
];


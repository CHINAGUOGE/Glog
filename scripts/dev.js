import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const vite = resolve('node_modules/vite/bin/vite.js');
const wrangler = resolve('node_modules/wrangler/bin/wrangler.js');
if (!existsSync(vite) || !existsSync(wrangler)) {
  console.error('请先运行 npm ci 安装依赖。');
  process.exit(1);
}
for (const args of [[vite,'build'],[wrangler,'d1','migrations','apply','glog','--local']]) {
  const result=spawnSync(process.execPath,args,{stdio:'inherit'});
  if(result.status!==0) process.exit(result.status ?? 1);
}
const child=spawn(process.execPath,[wrangler,'dev','--ip','127.0.0.1',...process.argv.slice(2)],{stdio:'inherit'});
child.on('exit',code=>{process.exitCode=code??0;});
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{
  if(process.platform==='win32') {
    const terminator=spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore'});
    terminator.on('close',()=>process.exit(0));
  } else child.kill(signal);
});

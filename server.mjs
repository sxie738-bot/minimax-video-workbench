import {createServer} from 'node:http';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdir,readFile,rename,stat,writeFile,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID, timingSafeEqual,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pipeline} from 'node:stream/promises';
import {setTimeout as delay} from 'node:timers/promises';

const ffmpeg=promisify(execFile);
const key=process.env.MINIMAX_API_KEY;
const code=process.env.WORKBENCH_CODE;
const enabled=Boolean(key&&(code||process.env.PUBLIC_GENERATION==='1'));
const api=process.env.MINIMAX_REGION==='global'?'https://api.minimax.io':'https://api.minimaxi.com';
const model='MiniMax-H3';
const dailyLimit=Number(process.env.DAILY_SEGMENT_LIMIT||30);
if(!Number.isSafeInteger(dailyLimit)||dailyLimit<1) throw new Error('DAILY_SEGMENT_LIMIT must be a positive integer');
const data=resolve('data');
await mkdir(data,{recursive:true});
const jobs=new Map();
const jobIdPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const ratios=['9:16','16:9','1:1','4:3','3:4','21:9'];
const assets={'/':['index.html','text/html; charset=utf-8'],'/style.css':['style.css','text/css'],'/app.js':['app.js','text/javascript'],'/zhuge-xiaozhi.png':['zhuge-xiaozhi.png','image/png']};
let quota={day:'',used:0};
try { quota=JSON.parse(await readFile(resolve(data,'quota.json'),'utf8')); } catch(error) { if(error.code!=='ENOENT') throw error; }
let quotaWrite=Promise.resolve();
const digest=value=>createHash('sha256').update(value).digest();
function send(res,status,body){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(body));
}
function invalid(message,status=400){ return Object.assign(new Error(message),{status}); }
async function body(req){
  const limit=36*1024*1024;
  if(Number(req.headers['content-length'])>limit){req.resume();throw invalid('素材总大小超出限制。',413);}
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>limit) throw invalid('素材总大小超出限制。',413);
    chunks.push(chunk);
  }
  try {return JSON.parse(Buffer.concat(chunks).toString());}
  catch {throw invalid('提交数据无法读取。');}
}
async function minimax(path,body){
  const response=await fetch(api+path,{
    method:body?'POST':'GET',
    signal:AbortSignal.timeout(60_000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.error||result.base_resp?.status_code){
    const status=response.status;
    throw new Error(status===401||status===403?'MiniMax 鉴权失败，请检查服务端密钥、地区和模型权限。':status===429?'MiniMax 请求过于频繁，请稍后重试。':'MiniMax 拒绝了请求，请检查素材、模型权限和账户余额。');
  }
  return result;
}
function segmentPlan(duration){
  const count=Math.ceil(duration/15);
  return Array.from({length:count},(_,index)=>Math.floor(duration/count)+(index<duration%count?1:0));
}
function validate(input){
  if(!input||typeof input!=='object') throw invalid('提交数据无法读取。');
  const {duration,ratio,resolution,media=[]}=input;
  const prompt=typeof input.prompt==='string'?input.prompt.trim():'';
  if(!Number.isInteger(duration)||duration<4||duration>35||!ratios.includes(ratio)||!['768P','2K'].includes(resolution)) throw invalid('请选择有效的时长、比例和分辨率。');
  if(prompt.length>500||!Array.isArray(media)||media.length>9||(!prompt&&!media.length)) throw invalid('请上传素材或输入 500 字以内的提示词。');
  const content=media.map(item=>{
    if(typeof item?.url!=='string') throw invalid('素材无法读取。');
    const match=/^data:(image\/(?:jpeg|png|webp)|video\/mp4|audio\/(?:mpeg|mp3|wav));base64,([A-Za-z0-9+/]+={0,2})$/.exec(item.url);
    if(!match) throw invalid('支持 JPG、PNG、WebP、MP4、MP3 和 WAV 文件。');
    const type=match[1].split('/')[0];
    const url=item.url.replace(/^data:audio\/mpeg;/,'data:audio/mp3;');
    return {type:type+'_url',role:'reference_'+type,[type+'_url']:{url}};
  });
  for(const [type,max] of [['image',9],['video',3],['audio',3]]){
    if(content.filter(item=>item.role==='reference_'+type).length>max) throw invalid('参考素材数量超过限制。');
  }
  return {duration,ratio,resolution,prompt,content};
}
async function waitForClip(id,onStatus){
  for(let attempt=0;attempt<180;attempt++){
    await delay(6000);
    let result;
    try {result=await minimax('/v2/query/video_generation/'+encodeURIComponent(id));}
    catch(error){if(attempt<179&&/timeout|fetch failed|频繁/.test(error.message)) continue;throw error;}
    const task=result.task;
    if(task?.status==='queued') onStatus('MiniMax 排队中');
    if(task?.status==='running') onStatus('MiniMax 正在生成');
    if(task?.status==='succeeded'&&typeof task.content?.url==='string'&&task.content.url.startsWith('https://')) return task.content.url;
    if(['failed','cancelled'].includes(task?.status)) throw new Error('MiniMax 未完成该镜头，请调整素材或提示词后重新提交。');
  }
  throw new Error('生成等待超时。');
}
async function run(job,options,segments){
  const folder=resolve(data,job.id);
  try{
    await mkdir(folder);
    const paths=[];
    const shots=['开场，交代环境和主体','中段，推进动作并展示细节','结尾，用自然的画面收束'];
    for(const [index,duration] of segments.entries()){
      job.stage='正在生成镜头 '+(index+1)+' / '+segments.length;
      const base=options.prompt||'根据参考素材生成视频，保持主体、场景和风格一致。';
      const prompt=segments.length===1?base:base+'\n整片采用同一人物、场景、光线与风格。本镜头为第 '+(index+1)+' 段，共 '+segments.length+' 段。'+(index===segments.length-1?shots[2]:shots[index])+'。';
      const result=await minimax('/v2/video_generation',{model,duration,ratio:options.ratio,resolution:options.resolution,content:[{type:'text',text:prompt},...options.content]});
      if(!result.task_id) throw new Error('MiniMax 未返回任务编号。');
      const url=await waitForClip(String(result.task_id),state=>{job.stage=state+' · 镜头 '+(index+1)+' / '+segments.length;});
      const response=await fetch(url,{signal:AbortSignal.timeout(180_000)});
      if(!response.ok||!response.body) throw new Error('读取生成视频失败。');
      await pipeline(response.body,createWriteStream(resolve(folder,'source-'+index+'.mp4')));
      paths.push('source-'+index+'.mp4');
    }
    job.stage='正在导出 MP4';
    if(paths.length===1){
      const probe=await promisify(execFile)('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',paths[0]],{cwd:folder});
      if(Number(probe.stdout)<=options.duration){
        await rename(resolve(folder,paths[0]),resolve(folder,'video.mp4'));
      }else{
        await ffmpeg('ffmpeg',['-v','error','-i',paths[0],'-t',String(options.duration),'-c:v','libx264','-preset','fast','-c:a','aac','-movflags','+faststart','video.mp4'],{cwd:folder,timeout:240_000});
        await rm(resolve(folder,paths[0]));
      }
    }else{
      const [w,h]=options.ratio.split(':').map(Number);
      const edge=options.resolution==='2K'?2048:1280;
      const width=Math.round(edge*w/Math.max(w,h)/2)*2;
      const height=Math.round(edge*h/Math.max(w,h)/2)*2;
      const inventory=[];
      for(const [index,clip] of paths.entries()){
        const probe=await promisify(execFile)('ffprobe',['-v','error','-select_streams','a','-show_entries','stream=index','-of','csv=p=0',clip],{cwd:folder});
        const name='shot-'+index+'.mp4';
        const audio=probe.stdout.trim()?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo'];
        await ffmpeg('ffmpeg',['-v','error','-i',clip,...audio,'-map','0:v:0','-map',audio.length?'1:a:0':'0:a:0','-vf','scale='+width+':'+height+':force_original_aspect_ratio=decrease,pad='+width+':'+height+':(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30','-af','apad','-shortest','-t',String(segments[index]),'-c:v','libx264','-preset','fast','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2',name],{cwd:folder,timeout:240_000});
        inventory.push("file '"+name+"'");
      }
      await writeFile(resolve(folder,'shots.txt'),inventory.join('\n')+'\n');
      // Leave room for the final encoded audio and video packets.
      const exportDuration=options.duration-0.05;
      await ffmpeg('ffmpeg',['-v','error','-f','concat','-safe','1','-i','shots.txt','-c:v','libx264','-preset','fast','-c:a','aac','-t',String(exportDuration),'-movflags','+faststart','video.mp4'],{cwd:folder,timeout:240_000});
      await Promise.all([...paths,...inventory.map((_,index)=>'shot-'+index+'.mp4'),'shots.txt'].map(name=>rm(resolve(folder,name))));
    }
    job.status='done';
    job.stage='已完成';
  }catch(error){
    job.status='failed';
    job.stage=error.code?'生成或导出失败，请稍后重试。':error.message;
    await rm(folder,{recursive:true,force:true}).catch(()=>{});
  }
  job.finished=Date.now();
  await saveJob(job);
}
async function saveJob(job){
  const target=resolve(data,job.id+'.json');
  const temporary=target+'.tmp';
  await writeFile(temporary,JSON.stringify(job));
  await rename(temporary,target);
}
async function findJob(id){
  const active=jobs.get(id);
  if(active) return active;
  try {
    const stored=JSON.parse(await readFile(resolve(data,id+'.json'),'utf8'));
    if(stored.status==='running') return {...stored,status:'failed',stage:'服务重启，任务已中断。'};
    return stored;
  }catch(error){
    if(error.code==='ENOENT') return null;
    throw error;
  }
}
async function video(req,res,job,download){
  const file=resolve(data,job.id,'video.mp4');
  const {size}=await stat(file);
  const headers={'Content-Type':'video/mp4','Accept-Ranges':'bytes','Cache-Control':'private, no-store'};
  if(download) headers['Content-Disposition']='attachment; filename="minimax-'+job.id+'.mp4"';
  const raw=req.headers.range;
  if(raw){
    const range=/^bytes=(\d*)-(\d*)$/.exec(raw);
    const start=range?.[1]?Number(range[1]):Math.max(0,size-Number(range?.[2]));
    const end=range?.[1]&&range[2]?Math.min(Number(range[2]),size-1):size-1;
    if(!range||(!range[1]&&!range[2])||start>=size||end<start){
      res.writeHead(416,{'Content-Range':'bytes */'+size}).end();return;
    }
    res.writeHead(206,{...headers,'Content-Range':'bytes '+start+'-'+end+'/'+size,'Content-Length':end-start+1});
    await pipeline(createReadStream(file,{start,end}),res);return;
  }
  res.writeHead(200,{...headers,'Content-Length':size});
  await pipeline(createReadStream(file),res);
}

createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname.startsWith('/api/')&&req.headers.origin==='https://sxie738-bot.github.io'){
      res.setHeader('Access-Control-Allow-Origin','https://sxie738-bot.github.io');
      res.setHeader('Vary','Origin');
      if(req.method==='OPTIONS'){
        res.writeHead(204,{
          'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers':'Content-Type, X-Workbench-Code, X-Pinggy-No-Screen',
          'Access-Control-Max-Age':'600'
        }).end();
        return;
      }
    }
    if(req.method==='GET'&&Object.hasOwn(assets,url.pathname)){
      const [name,type]=assets[url.pathname];
      res.writeHead(200,{'Content-Type':type,'X-Content-Type-Options':'nosniff'});
      return res.end(await readFile(resolve('public',name)));
    }
    if(req.method==='GET'&&url.pathname==='/api/config') return send(res,200,{enabled,invite:Boolean(code)});
    if(req.method==='POST'&&url.pathname==='/api/jobs'){
      if(!enabled) throw invalid('服务端尚未启用视频生成。',503);
      if(code&&!timingSafeEqual(digest(req.headers['x-workbench-code']||''),digest(code))) throw invalid('访问码无效。',403);
      const input=await body(req);
      const id=input?.id??randomUUID();
      if(typeof id!=='string'||!jobIdPattern.test(id)) throw invalid('任务编号无效。');
      const options=validate(input);
      const existing=await findJob(id);
      if(existing||jobs.has(id)) return send(res,202,existing||jobs.get(id));
      const segments=segmentPlan(options.duration);
      const day=new Date().toISOString().slice(0,10);
      if(quota.day!==day) quota={day,used:0};
      if(quota.used+segments.length>dailyLimit) throw invalid('今日生成额度已用完。',429);
      if([...jobs.values()].filter(job=>job.status==='running').length>=3) throw invalid('当前任务较多，请稍后重试。',429);
      quota.used+=segments.length;
      const snapshot=JSON.stringify(quota);
      quotaWrite=quotaWrite.catch(()=>{}).then(()=>writeFile(resolve(data,'quota.json'),snapshot));
      const job={id,status:'running',stage:'已提交',created:Date.now()};
      jobs.set(job.id,job);
      try {await quotaWrite;await saveJob(job);}catch(error){jobs.delete(job.id);throw error;}
      void run(job,options,segments).then(()=>jobs.delete(job.id),error=>{
        console.error('Could not persist job',job.id,error.code||error.name);
      });
      send(res,202,job);
      return;
    }
    const match=/^\/api\/jobs\/([\da-f-]{36})(?:\/(video|download))?$/.exec(url.pathname);
    if(req.method==='GET'&&match){
      const job=await findJob(match[1]);
      if(!job) throw invalid('任务已失效或服务已重启。',404);
      if(!match[2]) return send(res,200,job);
      if(job.status!=='done') throw invalid('视频尚未就绪。',409);
      return await video(req,res,job,match[2]==='download');
    }
    send(res,404,{error:'页面不存在。'});
  }catch(error){
    if(!res.headersSent) send(res,error.status||500,{error:error.status?error.message:'服务暂时无法处理请求。'});
    else res.destroy();
  }
}).listen(Number(process.env.PORT||8787),'0.0.0.0',()=>console.log('Video workbench is ready'));

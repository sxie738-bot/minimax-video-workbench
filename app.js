const byId=id=>document.getElementById(id);
const el=(tag,text,className)=>{
  const element=document.createElement(tag);
  if(text) element.textContent=text;
  if(className) element.className=className;
  return element;
};
const media=[];
let serial=0;
let config={enabled:false};
let entries=[];
const historyKey='minimax-workbench-jobs-v1';
const hosted=location.origin==='https://sxie738-bot.github.io';
const routeUrl='https://api.github.com/gists/819b0a3446a7f4835c5e70bfc0112402';
const accessKey='minimax-workbench-access';
let cachedRoute;
let routing;
try {byId('access').value=sessionStorage.getItem(accessKey)||'';} catch {}
try {
  const saved=JSON.parse(localStorage.getItem(historyKey)||'[]');
  if(Array.isArray(saved)) entries=saved;
} catch {}
const restore=new URLSearchParams(location.hash.slice(1)).get('restore');
if(restore){
  for(const id of restore.split(',').slice(0,12)){
    if(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)&&!entries.some(entry=>entry.id===id)){
      entries.unshift({id,status:'running',stage:'正在找回记录…',restored:true});
    }
  }
}
const files=byId('files'),prompt=byId('prompt'),duration=byId('duration');
for(let seconds=4;seconds<=35;seconds++){
  const option=el('option',seconds+' 秒');
  option.value=seconds;
  option.selected=seconds===15;
  duration.append(option);
}
function notice(value){
  byId('notice').textContent=value;
  byId('notice').hidden=!value;
}
function updateNote(){
  const seconds=Number(duration.value);
  byId('segmentNote').textContent=seconds>15?'将生成 '+Math.ceil(seconds/15)+' 段并合成 MP4':'单段生成 · MP4';
}
updateNote();
duration.addEventListener('change',updateNote);
prompt.addEventListener('input',()=>{byId('count').textContent=prompt.value.length+' / 500';});
byId('example').onclick=()=>{
  const references=media.filter(item=>item.file.type.startsWith('image/')).map(item=>'@'+item.label).join('、');
  const subject=references||'我上传的实景图片';
  const example='让一位从古代穿越来的旅人介绍'+subject+'。他先好奇地打量眼前的场景，再边走边用自然的中文讲解，带观众看清图片里的细节。围绕图片内容自行发挥，补充人物动作、表情、镜头和对白，让画面生动。保留实景的布局与主要陈设。';
  const previous=prompt.value.trimEnd();
  const next=previous?previous+'\n'+example:example;
  if(next.length>prompt.maxLength){notice('添加示例后会超过 500 字，请先缩短已有描述。');return;}
  prompt.value=next;
  prompt.dispatchEvent(new Event('input'));
  prompt.focus();
};

function drawMedia(){
  const list=byId('media');
  list.replaceChildren();
  const refs=byId('references');
  refs.replaceChildren();
  if(!media.length) refs.hidden=true;
  for(const item of media){
    const tile=el('div','','asset');
    tile.title=item.file.name;
    if(item.file.type.startsWith('image/')){
      const image=el('img');
      image.src=item.preview;
      image.alt=item.file.name;
      tile.append(image);
    }else tile.append(el('span',item.file.type.startsWith('video/')?'视频':'音频'));
    tile.append(el('small',item.label));
    const remove=el('button','×');
    remove.type='button';
    remove.setAttribute('aria-label','移除 '+item.file.name);
    remove.onclick=()=>{
      URL.revokeObjectURL(item.preview);
      media.splice(media.indexOf(item),1);
      drawMedia();
    };
    tile.append(remove);
    list.append(tile);
    const ref=el('button','@'+item.label,'ghost');
    ref.type='button';
    ref.onclick=()=>{
      const mention='@'+item.label+' ';
      const start=prompt.selectionStart;
      const end=prompt.selectionEnd;
      if(prompt.value.length-end+start+mention.length>500){notice('提示词最多 500 字。');return;}
      prompt.setRangeText(mention,start,end,'end');
      prompt.dispatchEvent(new Event('input'));
      refs.hidden=true;
      prompt.focus();
    };
    refs.append(ref);
  }
}
function addFiles(list){
  const accepted=['image/jpeg','image/png','image/webp','video/mp4','audio/mpeg','audio/mp3','audio/wav','audio/x-wav'];
  let rejected=false;
  for(const file of list){
    const family=file.type.split('/')[0];
    const total=media.reduce((size,item)=>size+item.file.size,0);
    if(!accepted.includes(file.type)||!file.size||media.length>=9||total+file.size>25*1024*1024||
        (family!=='image'&&media.filter(item=>item.file.type.startsWith(family+'/')).length>=3)){
      rejected=true;
      continue;
    }
    media.push({file,label:'素材'+(++serial),preview:URL.createObjectURL(file)});
  }
  drawMedia();
  if(rejected) notice('部分素材无法添加。请选择支持的格式，最多 9 份，合计不超过 25 MB。');
}
files.onchange=()=>{addFiles(files.files);files.value='';};
byId('mention').onclick=()=>{
  if(!media.length){files.click();return;}
  byId('references').hidden=!byId('references').hidden;
};
const drop=byId('drop');
drop.ondragover=event=>{event.preventDefault();drop.classList.add('active');};
drop.ondragleave=()=>drop.classList.remove('active');
drop.ondrop=event=>{event.preventDefault();drop.classList.remove('active');addFiles(event.dataTransfer.files);};
function fileData(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.replace(/^data:audio\/x-wav;/,'data:audio/wav;'));
    reader.onerror=()=>reject(new Error('文件读取失败。'));
    reader.readAsDataURL(file);
  });
}
async function resolveRoute(){
  const response=await fetch(routeUrl+'?minute='+Math.floor(Date.now()/60000),{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw new Error('暂时无法读取连接地址。');
  const metadata=await response.json();
  const {url}=JSON.parse(metadata.files['workbench.json'].content);
  if(typeof url!=='string'||!/^https:\/\/[a-z0-9-]+\.run\.pinggy-free\.link$/.test(url)) throw new Error('生成服务正在重新连接。');
  cachedRoute={url,expires:Date.now()+30000};
  return url;
}
async function backend(force){
  if(!hosted) return '.';
  if(!force&&cachedRoute?.expires>Date.now()) return cachedRoute.url;
  routing??=resolveRoute().finally(()=>{routing=null;});
  return routing;
}
async function request(path,options={},format='json',force=false){
  const base=await backend(force);
  const headers=new Headers(options.headers);
  if(hosted) headers.set('X-Pinggy-No-Screen','1');
  let response;
  let data;
  try{
    response=await fetch(base+'/api/'+path,{...options,headers,signal:AbortSignal.timeout(format==='blob'?120000:30000)});
    const type=response.headers.get('Content-Type')||'';
    if(response.ok&&format==='blob'&&type.startsWith('video/')) return await response.blob();
    if(!type.includes('application/json')) throw new Error('连接中断');
    data=await response.json();
  }catch{
    if(hosted&&!force&&options.method!=='POST') return request(path,options,format,true);
    if(hosted) cachedRoute=null;
    throw new Error(options.method==='POST'?'提交连接中断，请检查生成记录后再试。':'暂时无法连接生成服务，系统会自动重试。');
  }
  if(!response.ok) throw Object.assign(new Error(data.error),{status:response.status});
  return data;
}
const api=request;
const cards=new Map();
function jobCaption(entry){
  const parts=[];
  if(entry.created) parts.push(new Date(entry.created).toLocaleString());
  if(entry.meta) parts.push(entry.meta);
  return parts.join(' · ')||'找回的生成记录';
}
function renderJobs(){
  try {localStorage.setItem(historyKey,JSON.stringify(entries));} catch {}
  byId('total').textContent=entries.length+' 条';
  if(!entries.length) return;
  const target=byId('jobs');
  target.querySelector('.empty')?.remove();
  for(const entry of entries){
    let card=cards.get(entry.id);
    if(!card){
      card=el('article','','job');
      card.append(el('small','','job-meta'),el('p',entry.prompt||(entry.restored?'已恢复任务编号':'根据参考素材生成')),el('small','','stage'));
      cards.set(entry.id,card);
      target.insertBefore(card,target.children[entries.indexOf(entry)]||null);
    }
    card.querySelector('.job-meta').textContent=jobCaption(entry);
    card.querySelector('.stage').textContent=entry.stage+(entry.syncLost?' · 连接中断，正在重试':'');
    if(entry.status==='done'&&!card.querySelector('.result-actions')){
      const actions=el('div','','result-actions');
      const video=el('video');
      video.controls=true;
      video.playsInline=true;
      video.preload='none';
      video.hidden=true;
      const preview=el('button','预览视频','ghost');
      const download=el('button','下载 MP4','ghost');
      let loading;
      async function loadVideo(){
        loading??=request('jobs/'+entry.id+'/video',{},'blob').then(blob=>{
          const mediaUrl=URL.createObjectURL(blob);
          video.src=mediaUrl;
          return mediaUrl;
        }).catch(error=>{loading=null;throw error;});
        return loading;
      }
      async function withVideo(button,action){
        button.disabled=true;
        try {await action(await loadVideo());}
        catch(error){notice(error.message);}
        finally{button.disabled=false;}
      }
      preview.onclick=()=>void withVideo(preview,async()=>{
        video.hidden=false;
        await video.play().catch(()=>{});
      });
      download.onclick=()=>void withVideo(download,url=>{
        const link=el('a');
        link.href=url;
        link.download='酒店视频-'+entry.id+'.mp4';
        link.click();
      });
      actions.append(preview,download);
      card.append(video,actions);
    }
  }
}
let polling=false;
async function poll(){
  if(polling) return;
  polling=true;
  await Promise.all(entries.filter(entry=>entry.status==='running').map(async entry=>{
    try {
      Object.assign(entry,await api('jobs/'+entry.id),{awaiting:false,syncLost:false});
    }catch(error){
      if(error.status===404){
        if(entry.awaiting&&Date.now()-entry.created<120000) return;
        entry.status='failed';
        entry.stage=entry.awaiting?'服务端未收到任务，请重新提交。':error.message;
        entry.syncLost=false;
      }else{
        entry.syncLost=true;
      }
    }
  }));
  polling=false;
  renderJobs();
}
byId('creator').onsubmit=async event=>{
  event.preventDefault();
  if(!config.enabled) return;
  if(!prompt.value.trim()&&!media.length){notice('请上传素材或输入画面描述。');return;}
  const button=byId('generate');
  const request={id:crypto.randomUUID(),prompt:prompt.value.trim(),duration:Number(duration.value),ratio:byId('ratio').value,resolution:byId('resolution').value};
  const access=byId('access').value;
  if(config.invite&&(!access||!/^[\x21-\x7e]+$/.test(access))){notice('请输入有效的访问码。');return;}
  const uploads=media.slice();
  const types={image:'参考图',video:'参考视频',audio:'参考音频'};
  const counts={image:0,video:0,audio:0};
  const aliases=new Map(uploads.map(item=>{
    const type=item.file.type.split('/')[0];
    return [item.label,types[type]+(++counts[type])];
  }));
  request.prompt=request.prompt.replace(/@(素材\d+)/g,(match,label)=>aliases.get(label)||match);
  button.disabled=true;
  button.textContent='提交中…';
  notice('');
  let entry;
  try{
    request.media=await Promise.all(uploads.map(async item=>({url:await fileData(item.file)})));
    entry={id:request.id,status:'running',stage:'正在提交…',awaiting:true,created:Date.now(),prompt:request.prompt,meta:request.ratio+' · '+request.resolution+' · '+request.duration+' 秒'};
    entries.unshift(entry);
    renderJobs();
    const job=await api('jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Workbench-Code':access},body:JSON.stringify(request)});
    if(config.invite){try {sessionStorage.setItem(accessKey,access);} catch {}}
    Object.assign(entry,job,{awaiting:false,syncLost:false});
    renderJobs();
  }catch(error){
    if(error.status===403){try {sessionStorage.removeItem(accessKey);} catch {}}
    if(entry){
      if(error.status&&error.status<500){
        entry.status='failed';
        entry.stage=error.message;
      }else if(entry.awaiting){
        entry.stage='正在确认服务端是否收到任务…';
      }
      renderJobs();
      void poll();
    }
    notice(error.message||'提交失败，请稍后再试。');
  }
  finally{button.disabled=!config.enabled;button.textContent='生成视频';}
};
renderJobs();
if(restore) history.replaceState(null,'',location.pathname+location.search);
void poll();
setInterval(poll,6000);
let checking=false;
let connectionNotice=false;
async function checkConnection(){
  if(checking) return;
  checking=true;
  try{
    config=await api('config');
    byId('invite').hidden=!config.invite;
    byId('reconnect').hidden=config.enabled;
    if(byId('generate').textContent!=='提交中…') byId('generate').disabled=!config.enabled;
    if(connectionNotice&&config.enabled) notice('');
    connectionNotice=!config.enabled;
    if(!config.enabled) notice('服务端尚未启用视频生成。');
  }catch(error){
    if(config.enabled||!connectionNotice) notice(error.message||'暂时无法连接生成服务，系统会自动重试。');
    connectionNotice=true;
    config.enabled=false;
    byId('reconnect').hidden=false;
    byId('generate').disabled=true;
  }finally{
    checking=false;
  }
}
byId('reconnect').onclick=()=>{cachedRoute=null;void checkConnection();};
void checkConnection();
setInterval(checkConnection,15000);

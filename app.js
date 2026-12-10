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
try {entries=JSON.parse(localStorage.getItem(historyKey)||'[]');} catch {}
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
async function api(path,options){
  const response=await fetch('./api/'+path,options);
  const data=await response.json();
  if(!response.ok) throw Object.assign(new Error(data.error),{status:response.status});
  return data;
}
const cards=new Map();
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
      card.append(el('small',new Date(entry.created).toLocaleString()+' · '+entry.meta),el('p',entry.prompt||'根据参考素材生成'),el('small','','stage'));
      cards.set(entry.id,card);
      target.insertBefore(card,target.children[entries.indexOf(entry)]||null);
    }
    card.querySelector('.stage').textContent=entry.stage;
    if(entry.status==='done'&&!card.querySelector('video')){
      const video=el('video');
      video.src='./api/jobs/'+entry.id+'/video';
      video.controls=true;
      video.playsInline=true;
      video.preload='none';
      const download=el('a','下载 MP4');
      download.href='./api/jobs/'+entry.id+'/download';
      card.append(video,download);
    }
  }
}
let polling=false;
async function poll(){
  if(polling) return;
  polling=true;
  await Promise.all(entries.filter(entry=>entry.status==='running').map(async entry=>{
    try {Object.assign(entry,await api('jobs/'+entry.id));}
    catch(error){
      if(error.status===404){entry.status='failed';entry.stage=error.message;}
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
  const request={prompt:prompt.value.trim(),duration:Number(duration.value),ratio:byId('ratio').value,resolution:byId('resolution').value};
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
  try{
    request.media=await Promise.all(uploads.map(async item=>({url:await fileData(item.file)})));
    const job=await api('jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Workbench-Code':access},body:JSON.stringify(request)});
    entries.unshift({...job,prompt:request.prompt,meta:request.ratio+' · '+request.resolution+' · '+request.duration+' 秒'});
    renderJobs();
  }catch(error){notice(error.message||'提交失败，请稍后再试。');}
  finally{button.disabled=false;button.textContent='生成视频';}
};
renderJobs();
void poll();
setInterval(poll,6000);
api('config').then(result=>{
  config=result;
  byId('invite').hidden=!config.invite;
  byId('generate').disabled=!config.enabled;
  if(!config.enabled) notice('服务端尚未启用视频生成。');
}).catch(()=>notice('当前是界面预览，生成需要连接 MiniMax 服务端。'));

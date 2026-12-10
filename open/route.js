const status=document.getElementById('status');
const retry=document.getElementById('retry');
const route='https://api.github.com/gists/819b0a3446a7f4835c5e70bfc0112402';

async function connect(){
  retry.hidden=true;
  status.textContent='正在打开工作台…';
  try{
    const response=await fetch(route+'?minute='+Math.floor(Date.now()/60000),{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!response.ok) throw new Error('Unavailable');
    const gist=await response.json();
    const address=JSON.parse(gist.files['workbench.json'].content).url;
    if(typeof address!=='string'||!/^https:\/\/[a-z0-9-]+(?:\.app\.lhr\.life|\.run\.pinggy-free\.link)$/.test(address)) throw new Error('Unconfigured');
    window.location.replace(address+'/');
  }catch{
    status.textContent='工作台暂时无法连接，请稍后重试。';
    retry.hidden=false;
  }
}
retry.addEventListener('click',connect);
void connect();

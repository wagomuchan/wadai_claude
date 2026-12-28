//みんなのデータとのやりとり
//データベース変えるときはここだけ直す

const API_URL="https://script.google.com/macros/s/AKfycbzZog0lHbTolQi3U1bDEfhddJgx3V8YICJmJt9ED-E3njJF19GXGgMMQCa96F7ULWLG/exec";//GASの/execのURL 空なら端末だけで動く
const MINNA_KEY="wadai_minna_v1";
const MINNA_JIKAN=10*60*1000;

function is_online()
{
    return API_URL!=="";
}

async function api_load()
{
    const res=await fetch(API_URL);
    const d=await res.json();
    if(d.ok!==true){ throw new Error("load"); }
    return {topics:d.topics,stats:d.stats,merged:d.merged,kankei:d.kankei || {g:{},k:{}},vec_n:d.vec_n || 0};
}

async function api_load_vec()
{
    const res=await fetch(API_URL+"?vec=1");
    const d=await res.json();
    if(d.ok!==true || !d.vec){ throw new Error("vec"); }
    return d.vec;
}

//application/jsonだとCORSで落ちる
async function api_send(uid, bid, events)
{
    const res=await fetch(API_URL,{
        method:"POST",
        headers:{"Content-Type":"text/plain;charset=utf-8"},
        body:JSON.stringify({uid:uid,bid:bid,events:events}),
        keepalive:true
    });
    const d=await res.json();
    if(d.ok!==true){ throw new Error("send"); }
}

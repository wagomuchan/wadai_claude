//話題どうしの近さ ジャンルは使わない
//VECがあれば意味 なければ文字の重なり

const DIM=128;
const vec_memo=new Map();
const moji_memo=new Map();
let vec_ave=null;
let vec_kazu=0;

function set_vec(vec)
{
    Object.assign(VEC,vec);
    vec_ave=null;
    vec_kazu=Object.keys(VEC).length;//毎回数えると重い!!
    vec_memo.clear();
}

function read_vec(s)
{
    let b;
    try{
        b=atob(s);
    }catch(e){
        return null;
    }
    if(b.length!==DIM){
        return null;
    }
    const r=new Float32Array(DIM);
    for(let i=0;i<DIM;i++){
        const x=b.charCodeAt(i);
        r[i]=x>127 ? x-256 : x;
    }
    return r;
}

function make_unit(r)
{
    let sum=0;
    for(const x of r){ sum+=x*x; }
    const n=Math.sqrt(sum) || 1;
    return r.map(x => x/n);
}

//みんな似た向きだから真ん中を引く
function get_ave()
{
    if(vec_ave){
        return vec_ave;
    }
    const ave=new Float32Array(DIM);
    const keys=Object.keys(VEC);
    let n=0;
    for(const k of keys){
        const v=read_vec(VEC[k]);
        if(!v){ continue; }
        const u=make_unit(v);
        for(let i=0;i<DIM;i++){ ave[i]+=u[i]; }
        n++;
    }
    vec_ave=ave.map(x => x/(n || 1));
    return vec_ave;
}

function get_vec(t)
{
    const s=VEC[t.id] || t.vec;
    if(!s || vec_kazu<100){
        return null;
    }
    if(vec_memo.has(s)===false){
        const v=read_vec(s);
        const ave=get_ave();
        vec_memo.set(s, v ? make_unit(make_unit(v).map((x,i) => x-ave[i])) : null);
    }
    return vec_memo.get(s);
}

//2文字ずつ 「って」「ある」みたいなのは軽く
let moji_kazu=null;
function count_moji()
{
    moji_kazu=new Map();
    for(const t of TOPICS){
        for(const m of cut_moji(t.text)){
            moji_kazu.set(m,(moji_kazu.get(m) || 0)+1);
        }
    }
}

function cut_moji(text)
{
    const s=text.replace(/[\s、。？！?!「」・…〜]/g,"");
    const r=new Set();
    for(let i=0;i<s.length-1;i++){
        r.add(s.slice(i,i+2));
    }
    return r;
}

function get_moji(t)
{
    if(moji_kazu===null){ count_moji(); }
    if(moji_memo.has(t.text)===false){
        const m=new Map();
        let sum=0;
        for(const x of cut_moji(t.text)){
            const w=Math.log((TOPICS.length+1)/((moji_kazu.get(x) || 0)+1));
            m.set(x,w);
            sum+=w*w;
        }
        moji_memo.set(t.text,{m:m,n:Math.sqrt(sum) || 1});
    }
    return moji_memo.get(t.text);
}

//近いほど1
function cul_near(a, b)
{
    const va=get_vec(a);
    const vb=get_vec(b);
    let sum=0;
    if(va && vb){
        for(let i=0;i<DIM;i++){ sum+=va[i]*vb[i]; }
        return Math.max(0,sum);
    }
    const ma=get_moji(a);
    const mb=get_moji(b);
    for(const [x,w] of ma.m){
        if(mb.m.has(x)){ sum+=w*w; }
    }
    return Math.sqrt(sum/(ma.n*mb.n));//文字だと小さすぎ 意味のほうに合わせる
}//finished

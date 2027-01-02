const KEY="wadai_v1";
const RELS=["家族","友達","恋人","職場","初対面"];//もう使わない サーバーに送る形だけ
const MOODS=["笑える","ゆるい","深い","ドキドキ"];

//育てるボタン
const SODATE=[
    ["予想つき", t => t+" 相手の答えを先に予想してから聞こう"],
    ["逆にする", t => "「"+t+"」で、いちばん選ばなさそうなのは？"],
    ["一言しばり", t => t+" ただし一言で答えて、理由は当ててもらう"],
    ["10年前なら", t => t+" 10年前の自分ならなんて答える？"],
    ["全員で1つ", t => t+" 全員で相談して1つに決めるなら？"]
];

const app=document.getElementById("app");
let save_ok=true;
let osirase="";
let nite=null;//似てる報告中に選んだid
let data=load_data();
let minna=load_minna();
let is_sending=false;


function load_data()
{
    const kara={accounts:[],rooms:[],topics:[],nite:[],uid:make_id(),queue:[],batch:null,hidden:[]};
    try{
        const d=JSON.parse(localStorage.getItem(KEY));
        if(d && Array.isArray(d.accounts) && Array.isArray(d.rooms) && Array.isArray(d.topics)){
            //前のデータにない
            d.nite=d.nite || [];
            d.uid=d.uid || make_id();
            d.queue=d.queue || [];
            d.hidden=d.hidden || [];
            for(const r of d.rooms){
                r.rireki=r.rireki || [];
                r.suki=r.suki || [];
                r.iya=r.iya || [];
            }
            matome_accounts(d);
            return d;
        }
    }catch(e){
        console.warn(e);
    }
    return kara;
}

//昔は何個も作れた 最初のにまとめる
function matome_accounts(d)
{
    if(d.accounts.length<=1){
        return;
    }
    const a=d.accounts[0];
    const kaburi=d.rooms.filter(r => d.rooms.some(x => x.name===r.name && x.account!==r.account));
    for(const r of kaburi){
        const moto=find_id(d.accounts,r.account);
        if(moto){ r.name+="（"+moto.name+"）"; }
    }
    for(const x of d.rooms.concat(d.topics)){
        x.account=a.id;
    }
    d.accounts=[a];
    osirase="アカウントをひとつにまとめたよ。部屋も話題もここに全部あるよ";
}

function save_data()
{
    try{
        localStorage.setItem(KEY,JSON.stringify(data));
        save_ok=true;
    }catch(e){
        save_ok=false;//プライベートモードとか
    }
}//finished

function make_id()
{
    return Date.now().toString(36)+Math.random().toString(36).slice(2,8);
}

//----- みんなのデータ -----

function load_minna()
{
    const kara={time:0,topics:[],stats:{},merged:{},kankei:{g:{},k:{}},vec_n:0};
    if(is_online()===false){
        return kara;
    }
    try{
        return {...kara,...JSON.parse(localStorage.getItem(MINNA_KEY))};
    }catch(e){
        return kara;
    }
}

const VEC_KEY="wadai_vec_v1";
function load_vec()
{
    try{
        set_vec(JSON.parse(localStorage.getItem(VEC_KEY)) || {});
    }catch(e){
        console.warn(e);
    }
}

//200個増えるか全部そろったら取り直す
async function update_vec()
{
    const n=Object.keys(VEC).length;
    if(minna.vec_n<n+200 && (minna.vec_n<=n || minna.vec_n<TOPICS.length)){
        return;
    }
    const vec=await api_load_vec();
    set_vec(vec);
    localStorage.setItem(VEC_KEY,JSON.stringify(vec));
}

async function fetch_minna()
{
    const d=await api_load();
    minna={time:Date.now(),topics:d.topics,stats:d.stats,merged:d.merged,kankei:d.kankei,vec_n:d.vec_n};
    localStorage.setItem(MINNA_KEY,JSON.stringify(minna));
    update_vec().catch(e => console.warn(e));//重いから待たない
}

async function update_minna()
{
    if(is_online()===false || Date.now()-minna.time<MINNA_JIKAN){
        return;
    }
    try{
        await fetch_minna();
    }catch(e){
        console.warn(e);//圏外でも遊べる
    }
}

//ボタンで今すぐ
async function reload_minna(room, b)
{
    const basyo=location.hash;
    const mae=minna.topics.map(t => t.id);
    b.disabled=true;
    b.textContent="読み込み中…";
    try{
        await fetch_minna();
        const r=get_pool(room).filter(t => is_minna(t) && mae.includes(t.id)===false && room.seen.includes(t.id)===false);
        if(r.length>0 && !room.now){
            //新しいのを2つまで先に出す
            const atarasii=shuffle(r.slice()).slice(0,2);
            room.cards=atarasii.map(t => t.id);
            room.seen.push(...room.cards);
            make_cards(room,atarasii);
        }
        osirase=r.length>0 ? "新しい話題が"+r.length+"個届いたよ" : "新しい話題はまだないよ。これが最新";
    }catch(e){
        console.warn(e);
        osirase="読み込めなかった。少し待ってからもう1回押してね";
    }
    if(location.hash===basyo && !room.now && nite===null){
        render(true);
    }
}

//端末だけの話題は送らない!!
function is_public(id)
{
    const t=find_topic(id);
    return t ? (!t.account || t.share===true) : false;
}

function push_event(e)
{
    if(is_online()===false){
        return;
    }
    data.queue.push(e);
    data.queue=data.queue.slice(-500);
    save_data();
    if(data.queue.length>=10 || e.k==="topic" || e.k==="del" || e.k==="report"){
        send_queue();
    }
}

async function send_queue()
{
    if(is_online()===false || is_sending || (!data.batch && data.queue.length===0)){
        return;
    }
    is_sending=true;
    //失敗したら同じbidで送り直す
    if(!data.batch){
        data.batch={bid:make_id(),events:data.queue.splice(0,50)};
        save_data();
    }
    try{
        await api_send(data.uid,data.batch.bid,data.batch.events);
        data.batch=null;
        save_data();
    }catch(e){
        console.warn(e);
    }
    is_sending=false;
}

function get_merged(id, seen=[])
{
    for(const k of Object.keys(minna.merged)){
        if(minna.merged[k]===id && seen.includes(k)===false){
            seen.push(k);
            get_merged(k,seen);
        }
    }
    return seen;
}

//みんなの人気 0.1〜2倍 不人気は自然に消える
function cul_ninki(t)
{
    const s=minna.stats[t.id];
    if(!s){
        return 1;
    }
    const x=(s[1]+s[2]+3)/(s[0]+9)*3;
    return Math.max(0.1,Math.min(2,x));
}//finished


//文字はtextContentだけ!!
function el(tag, cls, text, onclick)
{
    const e=document.createElement(tag);
    if(cls){ e.className=cls; }
    if(text!==undefined){ e.textContent=text; }
    if(onclick){ e.onclick=onclick; }
    if(tag==="button"){ e.type="button"; }
    return e;
}

function add(oya, ...kids)
{
    for(const k of kids){
        if(k){ oya.append(k); }
    }
    return oya;
}

function go(hash)
{
    if(location.hash==="#"+hash){
        render();
    }else{
        location.hash=hash;
    }
}

function find_id(r, id)
{
    return r.find(x => x.id===id);
}

//毎回ぜんぶ探すと重い
const topic_map=new Map();
function find_topic(id)
{
    if(topic_map.size!==TOPICS.length){
        topic_map.clear();
        for(const t of TOPICS){ topic_map.set(t.id,t); }
    }
    return topic_map.get(id) || find_id(data.topics,id) || find_id(minna.topics,id);
}

//KIDS→TOPICS 親が盛り上がるまで出さない
function build_kids()
{
    const n=TOPICS.length;
    for(let i=0;i<n;i++){
        const o=TOPICS[i];
        (KIDS[o.id] || []).forEach((text,k) => {
            TOPICS.push({id:o.id+"-"+(k+1),oya:o.id,text:text,mood:o.mood,next:[]});
        });
    }
}

//時事は期限つき
function is_old(t)
{
    return Boolean(t.until) && new Date(t.until+"T23:59:59+09:00")<new Date();
}

//"12-20"〜"01-07" みたいな年またぎあり
function is_season(t)
{
    if(!t.from){
        return true;
    }
    const d=new Date();
    const now=String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
    if(t.from<=t.to){
        return t.from<=now && now<=t.to;
    }
    return t.from<=now || now<=t.to;
}

//過ぎても消えない
function is_syun(t)
{
    if(t.until){
        return is_old(t)===false;
    }
    return Boolean(t.from) && is_season(t);
}

function mood_class(t)
{
    return "m"+Math.max(0,MOODS.indexOf(t.mood));
}//finished



//----- 似てる報告 -----
//data.nite=[[id,id],...] 1組1回
//何人か溜まったらサーバーで統合

function is_nite(id1, id2)
{
    return data.nite.some(r => r.includes(id1) && r.includes(id2));
}

function report_nite(room, id1, id2)
{
    if(is_nite(id1,id2)===false){
        data.nite.push([id1,id2].sort());
        if(is_public(id1) && is_public(id2)){ push_event({k:"nite",ids:[id1,id2]}); }
    }
    nite=null;
    osirase="報告したよ。この2つは同時に出ないようにするね";
    make_cards(room, room.cards.filter(id => id!==id2).map(find_topic).filter(t => t));
    render();
}//finished


//----- 話題えらび -----

function is_ok_topic(t, room)
{
    if(room.iya.includes(t.id)){
        return false;
    }
    if(data.hidden.includes(t.id)){
        return false;
    }
    if(minna.merged[t.id] && find_topic(minna.merged[t.id])){
        return false;
    }
    if(t.oya && room.open.includes(t.oya)===false){
        return false;
    }
    return true;
}

function get_pool(room)
{
    const mine=data.topics.filter(t => t.account===room.account);
    //自分のは2回入れない
    const hoka=minna.topics.filter(t => !find_id(data.topics,t.id));
    return TOPICS.concat(mine,hoka).filter(t => is_ok_topic(t,room));
}

function is_minna(t)
{
    return minna.topics.includes(t);
}

//評価ボタンの記録か 0はふつう
function is_hyoka(x)
{
    return x[2]===undefined && (x[1]===2 || x[1]===0 || x[1]===-2);
}

//押し方のクセ [微妙,ふつう,盛り上がった]
function get_kuse()
{
    const r=[2,2,2];//最初は半々くらいに
    for(const room of data.rooms){
        for(const x of room.rireki){
            if(is_hyoka(x)){ r[x[1]/2+1]++; }
        }
    }
    return r;
}

//いつもよりどれだけ良いか クセがなければ -2 0 2 のまま
function cul_hyoka(x, kuse)
{
    const k=x/2+1;
    const sum=kuse[0]+kuse[1]+kuse[2];
    let sita=kuse[k]/2;
    for(let i=0;i<k;i++){ sita+=kuse[i]; }
    const max=x===0 ? 1 : 2;//ふつうは控えめ
    return Math.max(-max,Math.min(max,(sita/sum-0.5)*6));
}

function get_ten(x, kuse)
{
    return is_hyoka(x) ? cul_hyoka(x[1],kuse) : x[1];
}

function get_kirai(room, kuse=get_kuse())
{
    return room.rireki.filter(x => get_ten(x,kuse)<=-1.5).map(x => find_topic(x[0])).filter(t => t);
}

//近い話題がウケてたら上がる
//まとめて足した話題 多くても全部で30個ぶんの出やすさ
const ADD_MAX=30;
const add_kazu={};
for(const t of TOPICS){
    if(t.add){ add_kazu[t.add]=(add_kazu[t.add] || 0)+1; }
}

function cul_add(t)
{
    return t.add ? Math.min(1,ADD_MAX/add_kazu[t.add]) : 1;
}

//話題ごとに調べ直さない 先に1回だけ
function make_ctx(room)
{
    const m=new Map();
    const kuse=get_kuse();
    for(const x of room.rireki){
        const id=x[0];
        const o=find_topic(id);
        if(!o){ continue; }
        const k=m.get(id) || {o:o,sum:0,n:0};
        k.sum+=get_ten(x,kuse);
        k.n++;
        m.set(id,k);
    }
    return {rireki:[...m.values()],kirai:get_kirai(room,kuse),suki:get_suki(room)};
}

function cul_score(t, room, ctx=make_ctx(room))
{
    let sum=0;
    let bunbo=0.05;//データ少ないうちは控えめ
    for(const k of ctx.rireki){
        const near=cul_near(t,k.o);
        const w=near*near*near;//2乗だと遠いのまで混ざる
        sum+=w*k.sum;
        bunbo+=w*k.n;
    }
    //return sum;
    //↑長く使うほど爆発 割る
    const ten=sum/bunbo*4+(room.moods[t.mood] || 0)/(5+room.count)*2;
    //嫌いはいちばん近いので決める 平均だと薄まる
    const iya=max_near(t, ctx.kirai);
    const w=Math.exp(Math.max(-3,Math.min(3,ten))-iya*4)*cul_ninki(t)*cul_add(t)*cul_kankei(t,ctx.suki);
    const w2=is_syun(t) ? w*1.5 : w;//旬はちょっとだけ
    return (t.account || is_minna(t) || t.oya) ? w2*3 : w2;//新しいの優先
}

//最近好きだった話題
function get_suki(room)
{
    const ids=room.rireki.filter(x => x[1]>=1).map(x => x[0]).reverse();
    return [...new Set(ids)].filter(is_public).slice(0,5);
}

//みんなの選び方 「野菜好きはなぜか失恋も」みたいなの
function cul_kankei(t, suki)
{
    const g=minna.kankei.g;
    if(g[t.id]===undefined){
        return 1;
    }
    let sum=0, n=0;
    for(const id of suki){
        if(g[id]===undefined){ continue; }
        sum+=Math.log(minna.kankei.k[g[id]+">"+g[t.id]] || 1);
        n++;
    }
    return n===0 ? 1 : Math.max(0.3,Math.min(4,Math.exp(sum/n*2)));
}

//いちばん近いやつとの近さ
function max_near(t, r)
{
    let max=0;
    for(const o of r){
        max=Math.max(max,cul_near(t,o));
    }
    return max;
}

//rから遠い順にwariだけ残す
function filter_far(list, r, wari)
{
    if(r.length===0){ return list; }
    const p=shuffle(list.map(t => [t,max_near(t,r)])).sort((a,b) => a[1]-b[1]);
    return p.slice(0,Math.max(1,Math.ceil(p.length*wari))).map(x => x[0]);
}

function pick_omomi(r, f)
{
    const w=r.map(f);
    let sum=0;
    for(const x of w){ sum+=x; }
    let x=Math.random()*sum;
    for(let i=0;i<r.length;i++){
        x-=w[i];
        if(x<=0){ return r[i]; }
    }
    return r[r.length-1];
}

function shuffle(r)
{
    for(let i=r.length-1;i>0;i=i-1){
        const k=Math.floor(Math.random()*(i+1));
        const tmp=r[i];
        r[i]=r[k];
        r[k]=tmp;
    }
    return r;
}

//keep=残すカード
function make_cards(room, keep=[])
{
    const pool=get_pool(room).filter(t => keep.includes(t)===false);
    let nokori=pool.filter(t => room.seen.includes(t.id)===false);
    if(nokori.length<3){
        //一周した 直前の3枚だけ残す
        room.seen=room.seen.slice(-3);
        nokori=pool.filter(t => room.seen.includes(t.id)===false);
    }
    const cards=keep.slice();
    const talked=[...new Set(room.rireki.filter(x => x[1]>-0.3).map(x => find_topic(x[0])).filter(t => t))];
    const ctx=make_ctx(room);
    const memo=new Map();
    const get_score=t => {
        if(memo.has(t)===false){ memo.set(t,cul_score(t,room,ctx)); }
        return memo.get(t);
    };
    if(keep.some(t => t.id===room.bouken)===false){ room.bouken=null; }
    while(cards.length<3 && nokori.length>0){
        //似てるの並べない
        let r=filter_far(nokori,cards,0.7);
        const r2=r.filter(t => cards.some(c => is_nite(c.id,t.id))===false);
        if(r2.length>0){ r=r2; }

        let t;
        if(cards.length===2 && !room.bouken){
            //3枚目は冒険 今まで話したのから遠いやつ
            r=filter_far(r,ctx.kirai,0.7);//嫌いに近いのは冒険でも出さない
            r=filter_far(r,talked,0.25);
            t=pick_omomi(r, get_score);//何回も選ばれてないのは減らす
            room.bouken=t.id;
        }else{
            t=pick_omomi(r, get_score);
        }
        cards.push(t);
        nokori=nokori.filter(x => x!==t);
    }
    for(const t of cards){
        if(keep.includes(t)){ continue; }
        room.seen.push(t.id);
    }
    if(keep.length===0){
        room.cards=shuffle(cards.map(t => t.id));
    }else{
        //残したカードは動かさない
        const atarasii=cards.filter(t => keep.includes(t)===false).map(t => t.id);
        room.cards=room.cards.map(id => keep.some(t => t.id===id) ? id : atarasii.shift()).filter(id => id).concat(atarasii);
    }
    room.now=null;
    save_data();
}

function learn(room, t, x)
{
    if(x!==0){
        room.rireki.push([t.id,x]);
        room.rireki=room.rireki.slice(-150);
    }
    room.moods[t.mood]=(room.moods[t.mood] || 0)+x;
}

function choose_topic(room, id)
{
    for(const c of room.cards){
        const t=find_topic(c);
        if(!t){ continue; }
        learn(room, t, c===id ? 1 : -0.3);
        if(c===id && t.account){ t.picks++; }
    }
    room.now=id;
    room.count++;
    push_event({k:"cards",ids:room.cards.filter(is_public),pick:is_public(id) ? id : null,heya:room.id});
    save_data();
    render();
}

//もう1回押すと取り消し
function toggle_suki(room, t)
{
    if(room.suki.includes(t.id)){
        room.suki=room.suki.filter(id => id!==t.id);
        room.rireki=room.rireki.filter(x => x[0]!==t.id || x[2]!=="suki");
    }else{
        room.suki.push(t.id);
        room.rireki.push([t.id,2,"suki"]);
        room.rireki=room.rireki.slice(-150);
    }
    save_data();
    render(true);
}

function add_iya(room, t)
{
    room.iya.push(t.id);
    room.suki=room.suki.filter(id => id!==t.id);
    room.rireki=room.rireki.filter(x => x[0]!==t.id || x[2]!=="suki");
    room.rireki.push([t.id,-2,"iya"]);
    make_cards(room, room.cards.filter(id => id!==t.id).map(find_topic).filter(x => x));
    osirase="この部屋ではもう出ないよ。設定から戻せるよ";
    render(true);
}

function pass_cards(room)
{
    for(const c of room.cards){
        const t=find_topic(c);
        if(t){ learn(room,t,-0.3); }
    }
    push_event({k:"cards",ids:room.cards.filter(is_public),pick:null,heya:room.id});
    make_cards(room);
    render();
}

function rate_topic(room, t, x)
{
    const ten=cul_hyoka(x,get_kuse());
    room.rireki.push([t.id,x]);
    room.rireki=room.rireki.slice(-150);
    room.moods[t.mood]=(room.moods[t.mood] || 0)+ten;
    if(x>0 && t.account){ t.hits++; }
    //いつも微妙の人のふつうは うれしい
    if(x>0 || ten>=0.8){
        if(is_public(t.id)){ push_event({k:"hit",id:t.id,w:Math.round(ten*50)/100}); }
        //統合された分もいっしょに
        let n=0;
        for(const id of [t.id,...get_merged(t.id)]){
            if(KIDS[id] && room.open.includes(id)===false){
                room.open.push(id);
                n+=KIDS[id].length;
            }
        }
        if(n>0){ osirase=(x>0 ? "盛り上がったから" : "いつもより反応がよかったから")+"、近い話題が"+n+"つ増えたよ"; }
    }
    make_cards(room);
    render();
}//finished


//----- 画面 -----

function make_top(text, hash)
{
    const d=el("div","top");
    add(d, el("button","plain",text,() => go(hash)));
    return d;
}

function make_input(id, name, value, max)
{
    const l=el("label","head",name);
    l.htmlFor=id;
    const i=el("input");
    i.type="text";
    i.id=id;
    i.maxLength=max;
    i.value=value;
    return [l,i];
}

function make_checks(names, on, type, title)
{
    const box=el("div","checks");
    box.setAttribute("role","group");
    box.setAttribute("aria-label",title);
    for(const n of names){
        const l=el("label");
        const i=el("input");
        i.type=type;
        i.name=title;
        i.value=n;
        i.checked=on.includes(n);
        add(box, add(l, i, el("span","",n)));
    }
    return box;
}

function get_checks(box)
{
    return [...box.querySelectorAll("input:checked")].map(i => i.value);
}

function add_kotowari()
{
    if(is_online()){
        add(app, el("p","sub","選んだ話題と評価は、みんなの話題をよくするために名前なしで送られるよ。みんなに出す話題は、危ない内容がないかAIが見るよ。あなたの名前や部屋の名前は送らない。"));
    }
}

//初めての人だけ
function show_home()
{
    add(app, el("h1","","わだい育て"),
        el("p","sub","3択で選ぶほど、その相手に合った話題が出てくる。"));
    const f=el("form");
    const [l,i]=make_input("name","あなたの名前（あだ名でOK）","",20);
    i.placeholder="輪ゴムちゃん";
    const b=el("button","main","はじめる");
    b.type="submit";
    f.onsubmit=e => {
        e.preventDefault();
        const name=i.value.trim();
        if(name===""){
            i.focus();
            return;
        }
        const a={id:make_id(),name:name};
        data.accounts.push(a);
        save_data();
        go("newroom/"+a.id);
    };
    add(app, add(f,l,i,add(el("div","btns"),b)));
    add_kotowari();
}//finished

function show_account(a)
{
    add(app, el("p","sub","わだい育て"), el("h1","",a.name));
    if(osirase){
        const p=el("p","osirase",osirase);
        p.setAttribute("role","status");
        add(app,p);
        osirase="";
    }
    const rooms=data.rooms.filter(r => r.account===a.id);
    add(app, el("h2","","トークルーム"));
    if(rooms.length===0){
        add(app, el("p","sub","話す相手ごとに部屋を作ろう。好みは部屋ごとに覚えるよ。"));
    }else{
        const ul=el("ul","list");
        for(const r of rooms){
            const b=el("button","","",() => go("room/"+r.id));
            add(b, el("b","",r.name), el("span","sub",r.count+"回トーク"));
            add(ul, add(el("li"),b));
        }
        add(app,ul);
    }
    const n=data.topics.filter(t => t.account===a.id).length;
    add(app, add(el("div","btns"),
        el("button","main","トークルームを作る",() => go("newroom/"+a.id)),
        el("button","","話題を追加する",() => go("newtopic/"+a.id)),
        el("button","","自分の話題（"+n+"）",() => go("tree/"+a.id)),
        data.nite.length>0 ? el("button","","似てる報告",() => go("houkoku/"+a.id)) : null));

    add(app, el("h2","","設定"));
    add(app, add(el("div","btns"),
        el("button","","名前を変える",() => {
            const s=prompt("新しい名前",a.name);
            if(s && s.trim()!==""){
                a.name=s.trim().slice(0,20);
                save_data();
                render();
            }
        }),
        el("button","","全部消す",() => {
            if(confirm("名前、トークルーム、自分の話題を全部消す？元には戻せないよ。")===false){
                return;
            }
            for(const t of data.topics.filter(x => x.account===a.id && x.share)){
                push_event({k:"del",id:t.id});
            }
            data.accounts=[];
            data.rooms=[];
            data.topics=[];
            data.nite=[];
            save_data();
            go("");
            render();
        })));
    add_kotowari();
}

//新規と編集いっしょ
function show_room_form(a, room)
{
    add(app, make_top("もどる", room ? "room/"+room.id : "account/"+a.id),
        el("h1","", room ? "トークルームの設定" : "トークルームを作る"));
    const f=el("form");
    const [l,i]=make_input("name","部屋の名前", room ? room.name : "",30);
    i.placeholder="妹と母";
    const err=el("p","err");
    err.setAttribute("role","alert");
    const b=el("button","main", room ? "保存する" : "この部屋で話す");
    b.type="submit";
    f.onsubmit=e => {
        e.preventDefault();
        const name=i.value.trim();
        if(name===""){
            err.textContent="部屋の名前を入れてね";
            i.focus();
            return;
        }
        if(room){
            room.name=name;
            save_data();
            go("room/"+room.id);
            return;
        }
        const r={id:make_id(),account:a.id,name:name,rireki:[],suki:[],iya:[],moods:{},seen:[],open:[],cards:[],now:null,count:0};
        data.rooms.push(r);
        make_cards(r);
        location.replace("#room/"+r.id);
    };
    add(f, l, i, err, add(el("div","btns"),b));
    if(room){
        add(f.lastChild, el("button","","部屋を消す",() => {
            if(confirm("「"+room.name+"」を消す？覚えた好みも消えるよ。")===false){
                return;
            }
            data.rooms=data.rooms.filter(r => r!==room);
            save_data();
            go("account/"+a.id);
        }));
    }
    add(app,f);
    if(room && room.iya.length>0){
        add(app, el("h2","","嫌いにした話題"));
        const ul=el("ul","list");
        for(const id of room.iya){
            const t=find_topic(id);
            if(!t){ continue; }
            const li=el("li","houkoku");
            add(li, el("div","",t.text), el("button","plain","元に戻す",() => {
                room.iya=room.iya.filter(x => x!==id);
                room.rireki=room.rireki.filter(x => x[0]!==id || x[2]!=="iya");
                save_data();
                render();
            }));
            add(ul,li);
        }
        add(app,ul);
    }
}//finished

function get_mark(t)
{
    if(t.account){ return " / 自分の話題"; }
    if(t.until && is_syun(t)){ return " / いま流行り"; }
    if(is_minna(t)){ return " / みんなの話題"; }
    if(t.oya){ return " / 増えた話題"; }
    if(is_syun(t)){ return " / いまの時期"; }
    return "";
}

async function share_topic(t, b)
{
    //自作は文だけ送る
    let url=location.href.split("#")[0];
    if(find_id(TOPICS,t.id)){ url+="#share/"+t.id; }
    try{
        if(navigator.share){
            await navigator.share({title:"わだい育て",text:t.text,url:url});
        }else{
            await navigator.clipboard.writeText(t.text+"\n"+url);
            b.textContent="コピーしたよ";
        }
    }catch(e){
        if(e.name!=="AbortError"){ b.textContent="送れなかった"; }
    }
}

//リンクから来た人
function show_share(t)
{
    const d=el("div","talk "+mood_class(t));
    add(app, el("p","sub","話題が届いたよ"), add(d, el("h1","",t.text)));
    if(t.next.length>0){
        const ul=el("ul","next");
        for(const s of t.next){ add(ul, el("li","",s)); }
        add(app, el("h2","","話が止まったら"), ul);
    }
    add(app, el("p","","わだい育ては、3択で選ぶほど相手に合った話題が出てくるアプリ。登録なしで使えるよ。"),
        add(el("div","btns"), el("button","main","自分も話題を選ぶ",() => go(""))));
}

function show_nite(room, cards)
{
    add(app, el("h1","","似てる2つはどれ？"), el("p","sub","2つ押すと報告できるよ"));
    const box=el("div","cards");
    for(const c of cards){
        const on=nite===c.id;
        const b=el("button","card "+mood_class(c),"",() => {
            if(nite && on===false){
                report_nite(room,nite,c.id);
                return;
            }
            nite=on ? "" : c.id;
            render();
        });
        b.setAttribute("aria-pressed",on);
        add(b, el("b","",c.text), el("small","", on ? "選択中" : "押して選ぶ"));
        add(box,b);
    }
    add(app, box, add(el("div","btns"), el("button","","やめる",() => { nite=null; render(); })));
}

function show_houkoku(a)
{
    add(app, make_top(a.name+"にもどる","account/"+a.id), el("h1","","似てる報告"));
    const r=data.nite.filter(x => x.every(id => {
        const t=find_topic(id);
        return t && (!t.account || t.account===a.id);
    }));
    if(r.length===0){
        add(app, el("p","","まだないよ。3択に似てる話題が出たら「このふたつ似てる」を押してね。"));
        return;
    }
    const ul=el("ul","list");
    for(const x of r){
        const li=el("li","houkoku");
        add(li, el("div","",find_topic(x[0]).text), el("div","",find_topic(x[1]).text),
            el("button","plain","取り消す",() => {
                data.nite=data.nite.filter(y => y!==x);
                save_data();
                render();
            }));
        add(ul,li);
    }
    add(app,ul);
}//finished

function show_room(room)
{
    const top=make_top("トークルーム一覧","account/"+room.account);
    add(top, el("button","plain","設定",() => go("editroom/"+room.id)));
    add(app,top);

    const t=room.now ? find_topic(room.now) : null;
    if(t){
        show_talk(room,t);
        return;
    }
    let cards=room.cards.map(find_topic).filter(x => x);
    if(cards.length<room.cards.length){
        make_cards(room);//消えた話題があった
        cards=room.cards.map(find_topic);
    }
    if(nite!==null && cards.length>=2){
        show_nite(room,cards);
        return;
    }
    add(app, el("h1","",room.name), el("p","sub","気になる話題を1つ選んでね"));
    if(osirase!==""){
        const p=el("p","osirase",osirase);
        p.setAttribute("role","status");
        add(app,p);
        osirase="";
    }
    if(cards.length===0){
        add(app, el("p","","この組み合わせに合う話題がないみたい。設定で関係を減らすか、自分で作ってみてね。"));
    }
    const box=el("div","cards");
    for(const c of cards){
        const b=el("button","card "+mood_class(c),"",() => choose_topic(room,c.id));
        add(b, el("b","",c.text), el("small","",c.mood+get_mark(c)+(room.count>0 && c.id===room.bouken ? " / いつもと違う話題" : "")));
        const on=room.suki.includes(c.id);
        const s=el("button","", on ? "♥ 好き" : "♡ 好き",() => toggle_suki(room,c));
        s.setAttribute("aria-pressed",on);
        const waku=el("div","waku "+mood_class(c));
        add(waku, b, add(el("div","sukikirai"), s, el("button","","✕ 嫌い",() => add_iya(room,c))));
        add(box,waku);
    }
    add(app,box);
    add(app, add(el("div","btns"),
        el("button","","3つともパス",() => pass_cards(room)),
        cards.length>=2 ? el("button","","このふたつ似てる",() => { nite=""; render(); }) : null,
        is_online() ? el("button","","最新の話題を読み込む",e => reload_minna(room,e.currentTarget)) : null,
        el("button","","自分で話題を作る",() => go("grow/"+room.id+"/new"))));
    show_konomi(room);
}

function show_talk(room, t)
{
    const d=el("div","talk "+mood_class(t));
    add(d, el("h1","",t.text));
    add(app, el("p","sub",room.name), d);
    if(t.next.length>0){
        const ul=el("ul","next");
        for(const s of t.next){
            add(ul, el("li","",s));
        }
        add(app, el("h2","","話が止まったら"), ul);
    }
    add(app, el("h2","","どうだった？"));
    add(app, add(el("div","rate"),
        el("button","","微妙",() => rate_topic(room,t,-2)),
        el("button","","ふつう",() => rate_topic(room,t,0)),
        el("button","main","盛り上がった",() => rate_topic(room,t,2))));
    add(app, add(el("div","btns"),
        el("button","","この話題を育てる",() => go("grow/"+room.id+"/"+t.id)),
        el("button","","友だちに送る",e => share_topic(t,e.currentTarget)),
        is_minna(t) ? el("button","","通報する",() => {
            if(confirm("この話題を通報する？ もう出てこなくなるよ。")===false){
                return;
            }
            data.hidden.push(t.id);
            push_event({k:"report",id:t.id});
            make_cards(room);
            render();
        }) : null));
}

function show_konomi(room)
{
    const ids=room.rireki.filter(x => x[1]>=2).map(x => x[0]).reverse();
    const r=[...new Set(ids)].map(find_topic).filter(t => t).slice(0,5);
    if(r.length===0){
        return;
    }
    add(app, el("h2","","この部屋で好きな話題"), el("p","sub","これに近い話題が出やすくなってるよ"));
    const ul=el("ul","next");
    for(const t of r){
        add(ul, el("li","",t.text));
    }
    add(app,ul);
}//finished


//----- 育てる -----

//room=nullなら一覧から追加
function show_grow(a, room, oya)
{
    add(app, make_top("もどる", room ? "room/"+room.id : "account/"+a.id), el("h1","", oya ? "話題を育てる" : "話題を作る"));
    const f=el("form");
    const l=el("label","head","新しい話題");
    l.htmlFor="text";
    const ta=el("textarea");
    ta.id="text";
    ta.maxLength=120;
    ta.value=oya ? oya.text : "";
    if(oya){
        add(app, el("p","","もとの話題："+oya.text));
        const box=el("div","btns");
        for(const [name,fn] of SODATE){
            add(box, el("button","",name,() => { ta.value=fn(oya.text).slice(0,120); }));
        }
        add(app, el("p","sub","ボタンで変形してから、好きに書き直せるよ。"), box);
    }
    const mood=make_checks(MOODS,[oya ? oya.mood : "ゆるい"],"radio","ノリ");
    const err=el("p","err");
    err.setAttribute("role","alert");
    const b=el("button","main","この話題を植える");
    b.type="submit";
    f.onsubmit=e => {
        e.preventDefault();
        const text=ta.value.trim();
        if(text==="" || (oya && text===oya.text)){
            err.textContent=oya ? "もとの話題から何か変えてみてね" : "話題を書いてね";
            ta.focus();
            return;
        }
        const t={id:make_id(),account:a.id,parent:oya ? oya.id : null,text:text,mood:get_checks(mood)[0],
            next:[],picks:0,hits:0,share:is_online() && share.checked};
        data.topics.push(t);
        save_data();
        if(t.share){
            push_event({k:"topic",topic:{id:t.id,parent:t.parent && is_public(t.parent) ? t.parent : null,text:t.text,mood:t.mood,rel:RELS}});
        }
        go("tree/"+a.id);
    };
    add(f, l, ta, el("p","head","ノリ"), mood);
    const share=el("input");
    if(is_online()){
        share.type="checkbox";
        share.checked=true;
        const l2=el("label","share");
        add(f, add(l2, share, el("span","","みんなの3択にも出す（作者は載らないよ）")));
    }
    add(f, err, add(el("div","btns"),b));
    add(app,f);
}

function get_level(t)
{
    const x=t.picks+t.hits*2;
    if(x>=10){ return "大木"; }
    if(x>=5){ return "花"; }
    if(x>=1){ return "芽"; }
    return "たね";
}

function make_node(t, mine)
{
    const li=el("li");
    const d=el("div","node "+mood_class(t));
    add(d, el("span","",t.text));
    if(t.account){
        add(d, el("small","",get_level(t)+" / 選ばれた "+t.picks+" / 盛り上がった "+t.hits));
        add(d, el("button","plain","消す",() => {
            if(confirm("この話題を消す？")===false){
                return;
            }
            //子は親の親へ
            for(const k of data.topics){
                if(k.parent===t.id){ k.parent=t.parent; }
            }
            data.topics=data.topics.filter(x => x!==t);
            if(t.share){ push_event({k:"del",id:t.id}); }
            for(const r of data.rooms){
                if(r.now===t.id || r.cards.includes(t.id)){ make_cards(r); }
            }
            save_data();
            render();
        }));
    }else{
        add(d, el("small","","もとの話題"));
    }
    add(li,d);
    const kids=mine.filter(k => k.parent===t.id);
    if(kids.length>0){
        const ul=el("ul");
        for(const k of kids){
            add(ul, make_node(k,mine));
        }
        add(li,ul);
    }
    return li;
}

function show_tree(a)
{
    add(app, make_top(a.name+"にもどる","account/"+a.id), el("h1","","自分の話題"));
    const mine=data.topics.filter(t => t.account===a.id);
    if(mine.length===0){
        add(app, el("p","","まだないよ。「話題を追加する」か、トーク中の「この話題を育てる」で増やせる。"));
        return;
    }
    add(app, el("p","sub","選ばれたり盛り上がったりすると、たね→芽→花→大木に育つ。"));
    const roots=[];
    for(const t of mine){
        const o=t.parent ? find_topic(t.parent) : null;
        const root=o ? (o.account ? null : o) : t;
        if(root && roots.includes(root)===false){ roots.push(root); }
    }
    const ul=el("ul","tree");
    for(const t of roots){
        add(ul, make_node(t,mine));
    }
    add(app,ul);
}//finished

function render(tomaru)
{
    const [page,id,sub]=location.hash.slice(1).split("/");
    const y=window.scrollY;
    app.replaceChildren();
    if(save_ok===false){
        add(app, el("p","err","このブラウザでは保存できないみたい。閉じると消えるよ。"));
    }
    const a=data.accounts[0];
    const room=find_id(data.rooms,id);
    if(page==="newroom" && a){
        show_room_form(a,null);
    }else if(page==="tree" && a){
        show_tree(a);
    }else if(page==="houkoku" && a){
        show_houkoku(a);
    }else if(page==="room" && room){
        show_room(room);
    }else if(page==="editroom" && room){
        show_room_form(find_id(data.accounts,room.account),room);
    }else if(page==="share" && find_id(TOPICS,id)){
        show_share(find_id(TOPICS,id));
    }else if(page==="grow" && room){
        show_grow(find_id(data.accounts,room.account), room, find_topic(sub));
    }else if(page==="newtopic" && a){
        show_grow(a,null,null);
    }else if(a){
        show_account(a);
    }else{
        show_home();
    }
    window.scrollTo(0, tomaru===true ? y : 0);
}

window.addEventListener("hashchange",() => {
    nite=null;
    render();
});
//別タブで変わったとき
window.addEventListener("storage",e => {
    if(e.key===KEY){
        data=load_data();
        render();
    }
});
build_kids();
load_vec();
render();
save_data();
update_minna();
send_queue();
document.addEventListener("visibilitychange",() => {
    if(document.hidden){
        send_queue();
    }else{
        update_minna();
    }
});

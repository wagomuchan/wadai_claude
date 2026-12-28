//わだい育て スプレッドシート版サーバー
//1.setupを実行 2.デプロイ→ウェブアプリ(自分として実行/全員)

const TABLES={
    topics:["id","parent","text","tag","mood","rel","status","created"],
    authors:["id","uid","created"],//外に出さない!!
    stats:["id","shown","picks","hits"],
    nite:["pair","uid","created"],
    merged:["gone","keep","status","created"],
    reports:["id","uid","created"]
};
const RELS=["家族","友達","恋人","職場","初対面"];
const MOODS=["笑える","ゆるい","深い","ドキドキ"];
const TAGS=["食べ物","恋愛","思い出","もしも","価値観","くだらない","趣味","家族","仕事・学校","旅行","未来","ひみつ","エンタメ","暮らし","自分","対決"];

const NITE_MAX=5;//何人で統合
const REPORT_MAX=3;//何人で停止
const TOPIC_DAY=10;//1人1日
const CACHE_KEY="minna_v1";

const OFFICIAL=/^[a-ds]-\d{1,3}(-[12])?$/;
const USER_ID=/^[a-z0-9]{10,30}$/;


function setup()
{
    const props=PropertiesService.getScriptProperties();
    let id=props.getProperty("SHEET_ID");
    const ss=id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create("わだい育てデータ");
    if(!id){ props.setProperty("SHEET_ID",ss.getId()); }
    for(const name of Object.keys(TABLES)){
        if(ss.getSheetByName(name)){ continue; }
        const sh=ss.insertSheet(name);
        sh.getRange(1,1,1,TABLES[name].length).setValues([TABLES[name]]);
        sh.setFrozenRows(1);
        set_dropdown(sh,name);
    }
    console.log("スプレッドシート: "+ss.getUrl());
}

function set_dropdown(sh, name)
{
    const erabi={topics:["待ち","公開","停止"],merged:["統合","解除"]}[name];
    if(!erabi){ return; }
    const col=TABLES[name].indexOf("status")+1;
    const rule=SpreadsheetApp.newDataValidation().requireValueInList(erabi,true).build();
    sh.getRange(2,col,sh.getMaxRows()-1,1).setDataValidation(rule);
}//finished


//----- 表の読み書き ここだけシート用 -----

function open_db()
{
    return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty("SHEET_ID"));
}

function read_table(db, name)
{
    const r=db.getSheetByName(name).getDataRange().getValues();
    const keys=TABLES[name];
    const out=[];
    for(let i=1;i<r.length;i++){
        if(r[i][0]===""){ continue; }
        const o={_row:i+1};
        keys.forEach((k,j) => { o[k]=r[i][j]; });
        out.push(o);
    }
    return out;
}

//文字は'をつける =で始まると式になる!!
function to_cell(x)
{
    return typeof x==="string" ? "'"+x : x;
}

function add_rows(db, name, r)
{
    if(r.length===0){ return; }
    const sh=db.getSheetByName(name);
    const v=r.map(o => TABLES[name].map(k => to_cell(o[k])));
    sh.getRange(sh.getLastRow()+1,1,v.length,v[0].length).setValues(v);
}

//1行ずつは遅い 全部まとめて
function write_table(db, name, r)
{
    const sh=db.getSheetByName(name);
    const keys=TABLES[name];
    const v=r.map(o => keys.map(k => to_cell(o[k])));
    while(v.length<sh.getLastRow()-1){
        v.push(keys.map(k => ""));//空行のあまり消し
    }
    sh.getRange(2,1,v.length,keys.length).setValues(v);
}

function set_row(db, name, o)
{
    const v=TABLES[name].map(k => to_cell(o[k]));
    db.getSheetByName(name).getRange(o._row,1,1,v.length).setValues([v]);
}//finished


//----- 入口 -----

function send_json(o)
{
    return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet()
{
    try{
        const cache=CacheService.getScriptCache();
        const old=cache.get(CACHE_KEY);
        if(old){
            return ContentService.createTextOutput(old).setMimeType(ContentService.MimeType.JSON);
        }
        const text=JSON.stringify(make_minna(open_db()));
        try{
            cache.put(CACHE_KEY,text,300);
        }catch(e){
            console.warn(e);//100KBまで
        }
        return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
    }catch(e){
        console.error(e);
        return send_json({ok:false});
    }
}

function doPost(e)
{
    const lock=LockService.getScriptLock();
    try{
        const text=e.postData.contents;
        if(text.length>60000){ return send_json({ok:false}); }
        const req=JSON.parse(text);
        if(is_id(req.uid)===false || is_id(req.bid)===false || Array.isArray(req.events)===false){
            return send_json({ok:false});
        }
        if(lock.tryLock(20000)===false){
            return send_json({ok:false});
        }
        //同じ荷物2回目は無視
        const cache=CacheService.getScriptCache();
        if(cache.get("b_"+req.bid)){
            return send_json({ok:true});
        }
        run_events(open_db(),req.uid,req.events.slice(0,100));
        SpreadsheetApp.flush();
        cache.put("b_"+req.bid,"1",21600);
        return send_json({ok:true});
    }catch(err){
        console.error(err);
        return send_json({ok:false});
    }finally{
        lock.releaseLock();
    }
}//finished

function is_id(x)
{
    return typeof x==="string" && USER_ID.test(x);
}


//----- 中身 -----

function make_minna(db)
{
    const topics=read_table(db,"topics").filter(t => t.status==="公開").map(t => ({
        id:t.id, parent:t.parent || null, text:t.text, tags:[t.tag], mood:t.mood, rel:t.rel.split(","), next:[]
    }));
    const stats={};
    for(const s of read_table(db,"stats")){
        stats[s.id]=[s.shown,s.picks,s.hits];
    }
    const merged={};
    for(const m of read_table(db,"merged")){
        if(m.status==="統合"){ merged[m.gone]=m.keep; }
    }
    return {ok:true,v:1,topics:topics,stats:stats,merged:merged};
}

function check_topic(t)
{
    if(!t || is_id(t.id)===false || typeof t.text!=="string"){ return false; }
    const text=t.text.trim();
    if(text==="" || text.length>120){ return false; }
    //URL メール 電話
    if(/https?:|www\.|\S+@\S+|\d[\d\-ー ]{8,}\d/i.test(text)){ return false; }
    if(TAGS.includes(t.tag)===false || MOODS.includes(t.mood)===false){ return false; }
    return Array.isArray(t.rel) && t.rel.length>0 && t.rel.length<=RELS.length && t.rel.every(r => RELS.includes(r));
}

function run_events(db, uid, events)
{
    const now=new Date().toISOString();
    const topics=read_table(db,"topics");
    const authors=read_table(db,"authors");
    const by_id={};
    for(const t of topics){ by_id[t.id]=t; }
    const is_known=id => typeof id==="string" && (OFFICIAL.test(id) || Object.prototype.hasOwnProperty.call(by_id,id));

    const plus={};
    const count=(id,key) => {
        if(is_known(id)===false){ return; }
        plus[id]=plus[id] || {shown:0,picks:0,hits:0};
        plus[id][key]++;
    };
    let today=authors.filter(a => a.uid===uid && a.created.slice(0,10)===now.slice(0,10)).length;
    const pairs=[];
    const reports=[];

    for(const e of events){
        if(!e){ continue; }
        if(e.k==="cards" && Array.isArray(e.ids)){
            const ids=[...new Set(e.ids)].slice(0,3);
            for(const id of ids){ count(id,"shown"); }
            if(ids.includes(e.pick)){ count(e.pick,"picks"); }
        }else if(e.k==="hit"){
            count(e.id,"hits");
        }else if(e.k==="topic" && check_topic(e.topic) && !by_id[e.topic.id] && today<TOPIC_DAY){
            const t=e.topic;
            const row={id:t.id,parent:is_known(t.parent) ? t.parent : "",text:t.text.trim(),tag:t.tag,mood:t.mood,
                rel:[...new Set(t.rel)].join(","),status:"待ち",created:now};
            const a={id:t.id,uid:uid,created:now};
            add_rows(db,"topics",[row]);
            add_rows(db,"authors",[a]);
            by_id[t.id]=row;
            authors.push(a);
            today++;
        }else if(e.k==="del" && is_known(e.id) && authors.some(a => a.id===e.id && a.uid===uid)){
            //本人だけ
            stop_topic(db,e.id);
        }else if(e.k==="nite" && Array.isArray(e.ids) && e.ids.length===2 && e.ids[0]!==e.ids[1] && e.ids.every(is_known)){
            pairs.push(e.ids.slice().sort().join("|"));
        }else if(e.k==="report" && is_known(e.id) && OFFICIAL.test(e.id)===false){
            reports.push(e.id);
        }
    }

    const stats=save_stats(db,plus);
    save_nite(db,uid,pairs,stats,now);
    save_reports(db,uid,reports,now);
}

function stop_topic(db, id)
{
    const t=read_table(db,"topics").find(x => x.id===id);
    if(t && t.status!=="停止"){
        t.status="停止";
        set_row(db,"topics",t);
        CacheService.getScriptCache().remove(CACHE_KEY);
    }
}

function save_stats(db, plus)
{
    const stats={};
    for(const s of read_table(db,"stats")){ stats[s.id]=s; }
    for(const id of Object.keys(plus)){
        const p=plus[id];
        const s=stats[id] || {id:id,shown:0,picks:0,hits:0};
        s.shown+=p.shown;
        s.picks+=p.picks;
        s.hits+=p.hits;
        stats[id]=s;
    }
    if(Object.keys(plus).length>0){
        write_table(db,"stats",Object.values(stats));
    }
    return stats;
}

function save_nite(db, uid, pairs, stats, now)
{
    if(pairs.length===0){ return; }
    const r=read_table(db,"nite");
    const merged=read_table(db,"merged");
    for(const pair of new Set(pairs)){
        if(r.some(x => x.pair===pair && x.uid===uid)){ continue; }
        const o={pair:pair,uid:uid,created:now};
        add_rows(db,"nite",[o]);
        r.push(o);
        if(r.filter(x => x.pair===pair).length<NITE_MAX){ continue; }

        const [a,b]=pair.split("|");
        //解除したやつは二度とやらない
        if(merged.some(m => (m.gone===a && m.keep===b) || (m.gone===b && m.keep===a))){ continue; }
        if(merged.some(m => m.status==="統合" && (m.gone===a || m.gone===b))){ continue; }
        const ten=id => stats[id] ? stats[id].picks+stats[id].hits*2 : 0;
        const keep=ten(a)>=ten(b) ? a : b;
        const m={gone:keep===a ? b : a,keep:keep,status:"統合",created:now};
        add_rows(db,"merged",[m]);
        merged.push(m);
        CacheService.getScriptCache().remove(CACHE_KEY);
    }
}

function save_reports(db, uid, ids, now)
{
    if(ids.length===0){ return; }
    const r=read_table(db,"reports");
    for(const id of new Set(ids)){
        if(r.some(x => x.id===id && x.uid===uid)){ continue; }
        const o={id:id,uid:uid,created:now};
        add_rows(db,"reports",[o]);
        r.push(o);
        if(r.filter(x => x.id===id).length>=REPORT_MAX){ stop_topic(db,id); }
    }
}//finished
